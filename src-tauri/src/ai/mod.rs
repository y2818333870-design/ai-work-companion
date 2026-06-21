//! AI Provider 抽象层
//!
//! 当前实现 OpenAI 兼容接口，可用于 OpenAI / DeepSeek / 通义千问 / 私有部署。
//! Anthropic 可后续扩展独立适配器。

pub mod openai;

pub use openai::OpenAiCompatibleProvider;

use async_trait::async_trait;
use serde::Serialize;
use tokio::sync::mpsc;

use crate::models::{ChatMessage, ModelConfig};
use crate::tools::ToolCall;

/// 流式对话事件
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "type", content = "data")]
pub enum ChatEvent {
    Text(String),
    ToolCall(ToolCall),
}

/// AI 提供商能力抽象
#[async_trait]
pub trait AiProvider: Send + Sync {
    /// 发起流式对话，返回逐段文本或工具调用的接收器
    async fn chat(
        &self,
        messages: Vec<ChatMessage>,
        enable_tools: bool,
    ) -> Result<mpsc::Receiver<Result<ChatEvent, String>>, String>;
}

/// 根据配置创建对应 Provider
pub fn create_provider(config: ModelConfig) -> Box<dyn AiProvider> {
    match config.provider {
        crate::models::ModelProvider::Anthropic => {
            // Claude 官方未完全兼容 OpenAI 格式，但多数代理已做兼容；
            // 如后续需要原生 Claude API，可在此切换独立适配器。
            Box::new(OpenAiCompatibleProvider::new(config))
        }
        _ => Box::new(OpenAiCompatibleProvider::new(config)),
    }
}
