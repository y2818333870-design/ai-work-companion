//! OpenAI 兼容 API 适配器
//!
//! 支持 OpenAI、DeepSeek、通义千问、私有 v1/chat/completions 部署。
//! 已支持 Function Calling / Tool Use，SSE 流中累积 tool_calls.arguments。

use std::collections::HashMap;
use std::time::Duration;

use async_trait::async_trait;
use eventsource_stream::Eventsource;
use futures_util::StreamExt;
use reqwest::Client;
use serde_json::json;
use tokio::sync::mpsc;

use crate::ai::{AiProvider, ChatEvent};
use crate::crypto;
use crate::models::{ChatMessage, ChatRole, ModelConfig};
use crate::tools::ToolCall;

/// OpenAI 兼容 Provider
pub struct OpenAiCompatibleProvider {
    config: ModelConfig,
}

impl OpenAiCompatibleProvider {
    pub fn new(config: ModelConfig) -> Self {
        Self { config }
    }

    /// 根据 provider 选择默认 base_url
    fn default_base_url(&self) -> String {
        match self.config.provider {
            crate::models::ModelProvider::Deepseek => "https://api.deepseek.com".to_string(),
            crate::models::ModelProvider::Openai => "https://api.openai.com/v1".to_string(),
            _ => "https://api.openai.com/v1".to_string(),
        }
    }

    fn base_url(&self) -> String {
        self.config
            .base_url
            .as_deref()
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| self.default_base_url())
    }
}

#[async_trait]
impl AiProvider for OpenAiCompatibleProvider {
    async fn chat(
        &self,
        messages: Vec<ChatMessage>,
        enable_tools: bool,
    ) -> Result<mpsc::Receiver<Result<ChatEvent, String>>, String> {
        let api_key = self.config.api_key.trim();
        if api_key.is_empty() {
            return Err("API Key 为空，请在设置中配置".to_string());
        }
        // 如果 key 仍是加密格式，说明解密环节出现异常，不能把它当明文发给 API
        if crypto::is_encrypted(api_key) {
            return Err(
                "API Key 似乎仍处于加密状态，请重新在设置中填写 API Key。".to_string(),
            );
        }
        if self.config.model.trim().is_empty() {
            return Err("模型名称为空".to_string());
        }

        let base = self.base_url();
        let url = format!("{}/chat/completions", base);

        let req_messages: Vec<_> = messages
            .iter()
            .map(|m| {
                let role = match m.role {
                    ChatRole::System => "system",
                    ChatRole::User => "user",
                    ChatRole::Assistant => "assistant",
                    ChatRole::Tool => "tool",
                };
                // assistant 的 tool_calls 消息 content 应为 null
                let content = if m.content.is_empty() && m.tool_calls.is_some() {
                    serde_json::Value::Null
                } else {
                    serde_json::Value::String(m.content.clone())
                };
                let mut obj = json!({
                    "role": role,
                    "content": content,
                });
                if let Some(tool_calls) = &m.tool_calls {
                    // 内部为展平格式，调用 OpenAI API 时需要转回嵌套 function 格式
                    let nested: Vec<serde_json::Value> = tool_calls
                        .iter()
                        .map(|tc| {
                            json!({
                                "id": tc.id,
                                "type": "function",
                                "function": {
                                    "name": tc.name,
                                    "arguments": tc.arguments.to_string(),
                                }
                            })
                        })
                        .collect();
                    obj["tool_calls"] = serde_json::Value::Array(nested);
                }
                if let Some(tool_call_id) = &m.tool_call_id {
                    obj["tool_call_id"] = serde_json::Value::String(tool_call_id.clone());
                }
                if let Some(name) = &m.name {
                    obj["name"] = serde_json::Value::String(name.clone());
                }
                obj
            })
            .collect();

        let mut body = json!({
            "model": self.config.model,
            "messages": req_messages,
            "stream": true,
        });
        eprintln!("[openai-request] messages={}", serde_json::to_string(&req_messages).unwrap_or_default());
        if enable_tools {
            body["tools"] = json!(crate::tools::get_tool_definitions());
            body["tool_choice"] = "auto".into();
        }

        let client = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(120))
            .build()
            .unwrap();
        let request = client
            .post(&url)
            .header("Authorization", format!("Bearer {}", api_key))
            .header("Content-Type", "application/json")
            .json(&body)
            .build()
            .map_err(|e| format!("构造请求失败: {}", e))?;

        let response = client
            .execute(request)
            .await
            .map_err(|e| format!("网络请求失败: {}", e))?;

        if !response.status().is_success() {
            let status = response.status();
            let text = response
                .text()
                .await
                .unwrap_or_else(|_| "无法读取错误响应".to_string());
            return Err(format!("API 请求失败 ({}): {}", status, text));
        }

        let (tx, rx) = mpsc::channel::<Result<ChatEvent, String>>(32);

        tokio::spawn(async move {
            let mut stream = response.bytes_stream().eventsource();
            // 按 tool_call index 累积增量参数（OpenAI 返回嵌套 function 格式）
            let mut tool_call_buffers: HashMap<usize, ToolCallBuffer> = HashMap::new();

            struct ToolCallBuffer {
                id: String,
                name: String,
                arguments: String,
            }

            while let Some(event) = stream.next().await {
                match event {
                    Ok(ev) => {
                        if ev.data == "[DONE]" {
                            break;
                        }
                        match serde_json::from_str::<serde_json::Value>(&ev.data) {
                            Ok(value) => {
                                let choice = value
                                    .get("choices")
                                    .and_then(|c| c.as_array())
                                    .and_then(|c| c.first());

                                if let Some(choice) = choice {
                                    let finish_reason = choice
                                        .get("finish_reason")
                                        .and_then(|f| f.as_str())
                                        .unwrap_or("");
                                    let delta = choice.get("delta");

                                    // 1. 普通文本增量
                                    if let Some(content) = delta
                                        .and_then(|d| d.get("content"))
                                        .and_then(|c| c.as_str())
                                    {
                                        if !content.is_empty() {
                                            if tx
                                                .send(Ok(ChatEvent::Text(content.to_string())))
                                                .await
                                                .is_err()
                                            {
                                                break;
                                            }
                                        }
                                    }

                                    // 2. tool_calls 增量
                                    if let Some(tool_calls_delta) = delta
                                        .and_then(|d| d.get("tool_calls"))
                                        .and_then(|t| t.as_array())
                                    {
                                        for tc_delta in tool_calls_delta {
                                            let index = tc_delta
                                                .get("index")
                                                .and_then(|i| i.as_u64())
                                                .unwrap_or(0) as usize;

                                            let entry = tool_call_buffers
                                                .entry(index)
                                                .or_insert_with(|| ToolCallBuffer {
                                                    id: String::new(),
                                                    name: String::new(),
                                                    arguments: String::new(),
                                                });

                                            if let Some(id) = tc_delta.get("id").and_then(|i| i.as_str()) {
                                                if !id.is_empty() {
                                                    entry.id = id.to_string();
                                                }
                                            }

                                            if let Some(func) = tc_delta.get("function") {
                                                if let Some(name) =
                                                    func.get("name").and_then(|n| n.as_str())
                                                {
                                                    if !name.is_empty() {
                                                        entry.name = name.to_string();
                                                    }
                                                }
                                                if let Some(args) = func
                                                    .get("arguments")
                                                    .and_then(|a| a.as_str())
                                                {
                                                    entry.arguments.push_str(args);
                                                }
                                            }
                                        }
                                    }

                                    // 3. 工具调用结束：发送完整 ToolCall
                                    if finish_reason == "tool_calls" {
                                        let mut indexed: Vec<_> = tool_call_buffers.iter().collect();
                                        indexed.sort_by_key(|(idx, _)| **idx);
                                        for (_, buffer) in indexed {
                                            let arguments = serde_json::from_str(&buffer.arguments)
                                                .unwrap_or_else(|_| {
                                                    serde_json::Value::String(buffer.arguments.clone())
                                                });
                                            let tool_call = ToolCall {
                                                id: buffer.id.clone(),
                                                name: buffer.name.clone(),
                                                arguments,
                                            };
                                            if tx
                                                .send(Ok(ChatEvent::ToolCall(tool_call)))
                                                .await
                                                .is_err()
                                            {
                                                break;
                                            }
                                        }
                                        break;
                                    }

                                    // 4. 正常结束
                                    if finish_reason == "stop" {
                                        break;
                                    }
                                }
                            }
                            Err(e) => {
                                let _ = tx.send(Err(format!("解析 SSE 数据失败: {}", e))).await;
                            }
                        }
                    }
                    Err(e) => {
                        let _ = tx.send(Err(format!("SSE 流读取失败: {}", e))).await;
                        break;
                    }
                }
            }
        });

        Ok(rx)
    }
}
