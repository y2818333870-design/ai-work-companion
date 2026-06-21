//! 应用全局状态
//!
//! 持有 AppHandle 用于事件推送，并提供数据变更通知工具方法。
//! 同时管理待确认的工具调用会话（AI Function Calling）。

use std::collections::HashMap;
use std::sync::Arc;

use parking_lot::Mutex;
use tauri::{AppHandle, Emitter};

use crate::models::ChatMessage;
use crate::tools::ToolCall;

/// 一次待确认的工具调用会话
#[derive(Clone)]
pub struct ToolCallSession {
    #[allow(dead_code)]
    pub conversation_id: String,
    pub context_task_id: Option<String>,
    /// 截至 assistant tool_calls 消息的历史消息
    pub messages: Vec<ChatMessage>,
    /// 模型返回的所有 tool_calls
    pub tool_calls: Vec<ToolCall>,
    /// tool_call_id -> 执行结果 JSON 字符串
    pub results: HashMap<String, String>,
}

/// 全局应用状态
pub struct AppState {
    pub app: AppHandle,
    pub pending_tool_calls: Arc<Mutex<HashMap<String, ToolCallSession>>>,
}

impl AppState {
    pub fn new(app: AppHandle) -> Self {
        Self {
            app,
            pending_tool_calls: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// 通知前端任务数据已变更
    pub fn emit_tasks_changed(&self) {
        let _ = self.app.emit("tasks-changed", ());
    }

    /// 通知前端设置已变更
    pub fn emit_settings_changed(&self) {
        let _ = self.app.emit("settings-changed", ());
    }
}
