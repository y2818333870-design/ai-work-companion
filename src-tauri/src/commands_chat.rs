//! AI 对话相关 Tauri Command（SQLite 版本）
//!
//! 对齐前端 lib/tauri-commands.ts：
//! - chat_stream / stop_chat / get_conversations / save_conversations / delete_conversation
//! - approve_tool_call / reject_tool_call
//!
//! 流式实现：通过 tauri::AppHandle 的 emit 推送 chunk/done/tool_call/tool_result 事件。
//! 已接入真实 AI API（OpenAI / DeepSeek / 通义千问等 OpenAI 兼容接口），并支持 Function Calling。

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use chrono::Utc;
use parking_lot::Mutex;
use sqlx::Row;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::ai::{ChatEvent, create_provider};
use crate::commands_report;
use crate::commands_settings;
use crate::commands_task;
use crate::db;
use crate::models::{ChatChunkPayload, ChatDonePayload, ChatMessage, ChatRole, Conversation};
use crate::state::{AppState, ToolCallSession};
use crate::tools::{ToolCall, ToolResult};

/// 流式中止标志：conversation_id -> 是否中止
static ABORT_FLAGS: Mutex<Option<HashMap<String, AtomicBool>>> = Mutex::new(None);

fn set_abort_flag(conv_id: &str, flag: bool) {
    let mut guard = ABORT_FLAGS.lock();
    let map = guard.get_or_insert_with(HashMap::new);
    if let Some(existing) = map.get(conv_id) {
        existing.store(flag, Ordering::SeqCst);
    } else {
        map.insert(conv_id.to_string(), AtomicBool::new(flag));
    }
}

fn is_aborted(conv_id: &str) -> bool {
    let guard = ABORT_FLAGS.lock();
    guard
        .as_ref()
        .and_then(|m| m.get(conv_id))
        .map(|f| f.load(Ordering::SeqCst))
        .unwrap_or(false)
}

fn clear_abort_flag(conv_id: &str) {
    let mut guard = ABORT_FLAGS.lock();
    if let Some(map) = guard.as_mut() {
        map.remove(conv_id);
    }
}

/// 从数据库行构造 Conversation
pub(crate) fn row_to_conversation(row: &sqlx::sqlite::SqliteRow) -> Conversation {
    let messages_json: String = row.get("messages");
    let messages: Vec<ChatMessage> = serde_json::from_str(&messages_json).unwrap_or_default();

    Conversation {
        id: row.get("id"),
        title: row.get("title"),
        messages,
        context_task_id: row.get("context_task_id"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    }
}

/// 直接持久化消息列表（不含追加 assistant 回复）
async fn persist_messages(
    conversation_id: &str,
    context_task_id: &Option<String>,
    messages: &[ChatMessage],
) -> Result<(), String> {
    let pool = db::pool()?;

    let title = messages
        .iter()
        .find(|m| m.role == ChatRole::User)
        .map(|m| {
            let s = m.content.chars().take(24).collect::<String>();
            if m.content.chars().count() > 24 {
                format!("{}...", s)
            } else {
                s
            }
        })
        .unwrap_or_else(|| "新对话".to_string());

    let messages_json = serde_json::to_string(messages).map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        r#"INSERT INTO conversations (id, title, messages, context_task_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
               title=excluded.title,
               messages=excluded.messages,
               context_task_id=excluded.context_task_id,
               updated_at=excluded.updated_at,
               created_at=conversations.created_at"#,
    )
    .bind(conversation_id)
    .bind(&title)
    .bind(&messages_json)
    .bind(context_task_id)
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await
    .map_err(|e| format!("保存对话失败: {}", e))?;

    Ok(())
}

/// 将 assistant 回复持久化到数据库（UPSERT）
async fn persist_conversation(
    conversation_id: &str,
    context_task_id: &Option<String>,
    messages: &[ChatMessage],
    reply: &str,
) -> Result<(), String> {
    let mut all_messages = messages.to_vec();
    if !reply.is_empty() {
        all_messages.push(ChatMessage {
            id: Uuid::new_v4().to_string(),
            role: ChatRole::Assistant,
            content: reply.to_string(),
            created_at: Utc::now().to_rfc3339(),
            streaming: None,
            error: None,
            tool_call_id: None,
            tool_calls: None,
            name: None,
        });
    }
    persist_messages(conversation_id, context_task_id, &all_messages).await
}

/// 系统提示词
const SYSTEM_PROMPT: &str = "你是一个AI工作助手，拥有以下桌面操作能力：
可用工具：
- create_excel_file：在指定文件夹创建 Excel 文件
- create_folder：在指定路径创建文件夹
- edit_excel_cell：修改 Excel 单元格内容
- read_file_content：读取文件内容（文本、CSV、Excel）
- write_file_content：写入内容到文件（自动备份，父目录不存在时自动创建）
使用规则：
1. 当用户请求涉及文件操作时，主动使用对应工具
2. 创建文件/文件夹前确认用户指定的路径和名称
3. 修改文件前先读取原内容，确保修改正确
4. 每次操作后告知用户执行结果
5. 如果用户没有指定路径，先询问
6. 不要执行危险操作（如删除文件）";

/// 文件操作关键词，用于判断是否启用工具
const FILE_KEYWORDS: &[&str] = &["创建", "写入", "读取", "excel", "文件", "文件夹", "生成", "修改"];

/// 统一的流式对话执行器
async fn run_chat_stream(
    app: AppHandle,
    conversation_id: String,
    context_task_id: Option<String>,
    messages: Vec<ChatMessage>,
    enable_tools: bool,
    pending: Arc<Mutex<HashMap<String, ToolCallSession>>>,
) -> Result<(), String> {
    // 读取当前激活的模型配置
    let settings = commands_settings::load_settings_from_db().await?;
    let config = settings
        .active_model_id
        .as_deref()
        .and_then(|id| settings.api_configs.iter().find(|c| c.id == id))
        .cloned()
        .ok_or_else(|| "未配置 AI 模型，请先在设置中添加并选中一个模型".to_string())?;

    // 发起真实流式请求
    let provider = create_provider(config);
    let mut rx = provider.chat(messages.clone(), enable_tools).await?;

    let mut reply = String::new();
    let mut collected_tool_calls: Vec<ToolCall> = Vec::new();

    while let Some(result) = rx.recv().await {
        if is_aborted(&conversation_id) {
            persist_conversation(&conversation_id, &context_task_id, &messages, &reply).await?;
            app.emit(
                "chat-done",
                ChatDonePayload {
                    conversation_id: conversation_id.clone(),
                    error: Some("已停止生成".to_string()),
                },
            )
            .ok();
            clear_abort_flag(&conversation_id);
            return Ok(());
        }

        match result {
            Ok(ChatEvent::Text(chunk)) => {
                reply.push_str(&chunk);
                app.emit(
                    "chat-chunk",
                    ChatChunkPayload {
                        conversation_id: conversation_id.clone(),
                        delta: chunk,
                    },
                )
                .ok();
            }
            Ok(ChatEvent::ToolCall(tool_call)) => {
                collected_tool_calls.push(tool_call.clone());
                // 事件在会话持久化后再统一发送，避免前端弹窗出现时后端尚未就绪
            }
            Err(e) => {
                app.emit(
                    "chat-done",
                    ChatDonePayload {
                        conversation_id: conversation_id.clone(),
                        error: Some(e),
                    },
                )
                .ok();
                clear_abort_flag(&conversation_id);
                return Ok(());
            }
        }
    }

    // 若模型返回了 tool_calls，保存会话并等待前端确认
    if !collected_tool_calls.is_empty() {
        let mut final_messages = messages.clone();
        final_messages.push(ChatMessage {
            id: Uuid::new_v4().to_string(),
            role: ChatRole::Assistant,
            content: String::new(),
            created_at: Utc::now().to_rfc3339(),
            streaming: None,
            error: None,
            tool_call_id: None,
            tool_calls: Some(collected_tool_calls.clone()),
            name: None,
        });

        // 先持久化数据，再暴露待确认会话并通知前端
        persist_messages(&conversation_id, &context_task_id, &final_messages).await?;

        let session = ToolCallSession {
            conversation_id: conversation_id.clone(),
            context_task_id: context_task_id.clone(),
            messages: final_messages.clone(),
            tool_calls: collected_tool_calls.clone(),
            results: HashMap::new(),
        };
        pending.lock().insert(conversation_id.clone(), session);
        eprintln!("[tool-call] session inserted for conversation_id={}", conversation_id);

        // 会话已就绪后再推送 tool_call 事件，避免前端出现"没有待确认的工具调用"
        for tool_call in &collected_tool_calls {
            app.emit(&format!("chat_tool_call_{}", conversation_id), tool_call)
                .ok();
        }

        app.emit(
            "chat-done",
            ChatDonePayload {
                conversation_id: conversation_id.clone(),
                error: None,
            },
        )
        .ok();
        clear_abort_flag(&conversation_id);
        return Ok(());
    }

    // 正常完成，持久化完整回复
    persist_conversation(&conversation_id, &context_task_id, &messages, &reply).await?;

    app.emit(
        "chat-done",
        ChatDonePayload {
            conversation_id: conversation_id.clone(),
            error: None,
        },
    )
    .ok();
    clear_abort_flag(&conversation_id);

    Ok(())
}

/// 流式对话
///
/// 前端调用后会立即返回，回复内容通过 `chat-chunk` 事件逐步推送，
/// 完成后推送 `chat-done` 事件。若触发工具调用，会推送 `chat_tool_call_{id}`。
#[tauri::command]
pub async fn chat_stream(
    app: AppHandle,
    conversation_id: String,
    mut messages: Vec<ChatMessage>,
    context_task_id: Option<String>,
    file_paths: Option<Vec<String>>,
    active_file_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // 清除可能的中止标志
    clear_abort_flag(&conversation_id);

    // 构建 system prompt
    let mut system_prompt = SYSTEM_PROMPT.to_string();

    // 注入默认工作目录，方便 AI 在用户未指定路径时创建文件
    let default_work_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败: {}", e))?
        .to_string_lossy()
        .to_string();
    system_prompt.push_str(&format!(
        "\n\n默认工作目录：{}。创建文件时，如果用户未指定路径，请使用此目录。",
        default_work_dir
    ));

    // 若对话关联了任务，在 system prompt 后追加任务上下文
    if let Some(task_id) = &context_task_id {
        if let Ok(Some(task)) = commands_task::get_task_by_id(task_id).await {
            system_prompt.push_str(&format!(
                "\n\n你正在协助处理以下任务：\n标题：{}\n描述：{}",
                task.title,
                task.description.unwrap_or_default()
            ));
            let task_file_paths: Vec<String> = task
                .bound_files
                .into_iter()
                .map(|f| f.file_path)
                .collect();
            if !task_file_paths.is_empty() {
                if let Ok(results) =
                    commands_task::read_multiple_files(app.clone(), task_file_paths).await
                {
                    let file_ctx = results
                        .results
                        .iter()
                        .map(|r| format!("## 文件：{}\n{}\n", r.path, r.content))
                        .collect::<String>();
                    if !file_ctx.is_empty() {
                        system_prompt.push_str(&format!("\n【关联文件上下文】\n{}", file_ctx));
                    }
                }
            }
        }
    }

    messages.insert(
        0,
        ChatMessage {
            id: Uuid::new_v4().to_string(),
            role: ChatRole::System,
            content: system_prompt,
            created_at: Utc::now().to_rfc3339(),
            streaming: None,
            error: None,
            tool_call_id: None,
            tool_calls: None,
            name: None,
        },
    );

    // 修复/恢复不完整的历史消息：assistant tool_calls 后必须紧跟对应 tool 消息，
    // 否则 OpenAI 会返回 400。优先从 pending session 中恢复已执行结果；
    // 无法恢复时，移除 tool_calls 字段降级为普通文本消息，避免请求失败。
    let conversation_id_for_recovery = conversation_id.clone();
    if let Some((assistant_idx, missing_ids)) = messages
        .iter()
        .rposition(|m| m.role == ChatRole::Assistant && m.tool_calls.is_some())
        .and_then(|idx| {
            let tool_call_ids: Vec<String> = messages[idx]
                .tool_calls
                .as_ref()?
                .iter()
                .map(|tc| tc.id.clone())
                .collect();
            let result_ids: HashSet<String> = messages
                .iter()
                .filter_map(|m| m.tool_call_id.clone())
                .collect();
            let missing: Vec<String> = tool_call_ids
                .into_iter()
                .filter(|id| !result_ids.contains(id))
                .collect();
            if missing.is_empty() {
                None
            } else {
                Some((idx, missing))
            }
        })
    {
        let mut recovered = Vec::new();
        if let Some(session) = state
            .pending_tool_calls
            .lock()
            .remove(&conversation_id_for_recovery)
        {
            for id in &missing_ids {
                if let Some(res) = session.results.get(id) {
                    recovered.push((id.clone(), res.clone()));
                }
            }
        }

        if recovered.len() == missing_ids.len() {
            for (id, res) in recovered {
                messages.push(ChatMessage {
                    id: Uuid::new_v4().to_string(),
                    role: ChatRole::Tool,
                    content: res,
                    created_at: Utc::now().to_rfc3339(),
                    streaming: None,
                    error: None,
                    tool_call_id: Some(id),
                    tool_calls: None,
                    name: None,
                });
            }
        } else {
            eprintln!(
                "[chat_stream] 无法恢复 assistant tool_calls 的 tool 结果，移除 tool_calls 字段: missing={:?}",
                missing_ids
            );
            messages[assistant_idx].tool_calls = None;
        }
    }
    eprintln!(
        "[chat_stream] fixed messages roles={:?}",
        messages.iter().map(|m| (&m.role, m.tool_calls.is_some(), m.tool_call_id.clone())).collect::<Vec<_>>()
    );

    // 组装文件上下文：优先读取 active_file_path，否则读取 file_paths
    let paths_to_read: Vec<String> = active_file_path
        .map(|p| vec![p])
        .or_else(|| file_paths.clone())
        .unwrap_or_default();

    if !paths_to_read.is_empty() {
        let file_results =
            commands_task::read_multiple_files(app.clone(), paths_to_read.clone()).await?;
        let file_context = file_results
            .results
            .iter()
            .map(|r| format!("## 文件：{}\n{}\n", r.path, r.content))
            .collect::<String>();

        // 将文件上下文追加到最后一条 user 消息中
        if let Some(last_user) = messages.iter_mut().rev().find(|m| m.role == ChatRole::User) {
            last_user.content.push_str("\n\n【关联文件上下文】\n");
            last_user.content.push_str(&file_context);
        }
    }

    // 判定是否启用工具：关联任务或用户消息含文件操作关键词
    let has_file_keyword = messages.iter().any(|m| {
        m.role == ChatRole::User && {
            let content_lower = m.content.to_lowercase();
            FILE_KEYWORDS
                .iter()
                .any(|kw| content_lower.contains(&kw.to_lowercase()))
        }
    });
    let enable_tools = context_task_id.is_some() || has_file_keyword;

    let pending = state.pending_tool_calls.clone();
    run_chat_stream(
        app,
        conversation_id,
        context_task_id,
        messages,
        enable_tools,
        pending,
    )
    .await
}

/// 工具执行完成后继续 AI 对话
async fn continue_chat_after_tools(
    app: AppHandle,
    conversation_id: String,
    context_task_id: Option<String>,
    messages: Vec<ChatMessage>,
) -> Result<(), String> {
    let pending = app.state::<AppState>().pending_tool_calls.clone();
    run_chat_stream(
        app,
        conversation_id,
        context_task_id,
        messages,
        true,
        pending,
    )
    .await
}

/// 执行单个 tool_call 并返回结果 JSON 字符串
async fn execute_tool_call(app: &AppHandle, tool_call: &ToolCall) -> Result<String, String> {
    eprintln!(
        "[tool-call] executing name={} id={} args={}",
        tool_call.name,
        tool_call.id,
        serde_json::to_string(&tool_call.arguments).unwrap_or_default()
    );
    let args = &tool_call.arguments;

    match tool_call.name.as_str() {
        "create_excel_file" => {
            // 优先使用 folder_path + file_name；部分模型会误用 file_path，这里做兼容处理
            let (folder_path, file_name) = if let Some(fp) = args
                .get("folder_path")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                let file_name = args
                    .get("file_name")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .ok_or("缺少 file_name")?
                    .to_string();
                (fp.to_string(), file_name)
            } else if let Some(fp) = args
                .get("file_path")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                let path = std::path::Path::new(fp);
                let folder = path
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| fp.to_string());
                let name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .ok_or("无法从 file_path 解析文件名")?;
                (folder, name)
            } else {
                return Err("缺少 folder_path 或路径为空".to_string());
            };

            let headers = args
                .get("headers")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            let res = commands_report::create_excel_file(app.clone(), folder_path, file_name, headers)
                .await?;
            serde_json::to_string(&res).map_err(|e| e.to_string())
        }
        "edit_excel_cell" => {
            let file_path = args
                .get("file_path")
                .and_then(|v| v.as_str())
                .ok_or("缺少 file_path")?
                .to_string();
            let sheet = args
                .get("sheet")
                .and_then(|v| v.as_str())
                .unwrap_or("Sheet1")
                .to_string();
            let cell = args
                .get("cell")
                .and_then(|v| v.as_str())
                .ok_or("缺少 cell")?
                .to_string();
            let value = args
                .get("value")
                .and_then(|v| v.as_str())
                .ok_or("缺少 value")?
                .to_string();
            let res =
                commands_report::edit_excel_cell(app.clone(), file_path, sheet, cell, value).await?;
            serde_json::to_string(&res).map_err(|e| e.to_string())
        }
        "read_file_content" => {
            let file_path = args
                .get("file_path")
                .and_then(|v| v.as_str())
                .ok_or("缺少 file_path")?
                .to_string();
            let max_lines = args.get("max_lines").and_then(|v| v.as_u64()).map(|n| n as u32);
            let res = commands_task::read_file_content(app.clone(), file_path, max_lines).await?;
            serde_json::to_string(&res).map_err(|e| e.to_string())
        }
        "write_file_content" => {
            let file_path = args
                .get("file_path")
                .and_then(|v| v.as_str())
                .ok_or("缺少 file_path")?
                .to_string();
            let content = args
                .get("content")
                .and_then(|v| v.as_str())
                .ok_or("缺少 content")?
                .to_string();
            let create_backup = args.get("create_backup").and_then(|v| v.as_bool());
            let res =
                commands_task::write_file_content(app.clone(), file_path, content, create_backup)
                    .await?;
            serde_json::to_string(&res).map_err(|e| e.to_string())
        }
        "create_folder" => {
            let folder_path = args
                .get("folder_path")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .ok_or("缺少 folder_path 或路径为空")?
                .to_string();
            let res = commands_task::create_folder(app.clone(), folder_path).await?;
            serde_json::to_string(&res).map_err(|e| e.to_string())
        }
        _ => Err(format!("未知工具: {}", tool_call.name)),
    }
}

/// 工具调用审批结果（与前端类型对齐）
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolApprovalResult {
    pub success: bool,
    pub message: String,
}

/// 确认并执行指定的工具调用
#[tauri::command]
pub async fn approve_tool_call(
    tool_call_id: String,
    conversation_id: String,
    arguments: Option<serde_json::Value>,
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<ToolApprovalResult, String> {
    // 先取出会话并持有；只有工具执行成功后才真正移除，避免失败后对话框无法重试
    let mut session = {
        let mut pending = state.pending_tool_calls.lock();
        eprintln!(
            "[tool-call] approve requested conversation_id={}; keys={:?}",
            conversation_id,
            pending.keys().collect::<Vec<_>>()
        );
        pending.remove(&conversation_id)
    }
    .ok_or_else(|| "没有待确认的工具调用".to_string())?;

    let mut tool_call = session
        .tool_calls
        .iter()
        .find(|tc| tc.id == tool_call_id)
        .cloned()
        .ok_or_else(|| "工具调用不存在".to_string())?;

    // 如果前端补充/修正了参数，覆盖原参数
    if let Some(args) = arguments {
        tool_call.arguments = args;
    }

    let result = match execute_tool_call(&app_handle, &tool_call).await {
        Ok(r) => r,
        Err(e) => {
            // 执行失败，把会话放回去，让用户可以修改参数后重试
            state.pending_tool_calls.lock().insert(conversation_id, session);
            return Err(e);
        }
    };
    session.results.insert(tool_call_id.clone(), result.clone());

    let success = !result.trim().is_empty();
    app_handle
        .emit(
            &format!("chat_tool_result_{}", conversation_id),
            ToolResult {
                tool_call_id: tool_call_id.clone(),
                name: tool_call.name.clone(),
                content: result,
                success,
            },
        )
        .ok();

    // 若全部 tool_call 都已执行，追加 tool 结果并继续调用 AI
    if session.results.len() == session.tool_calls.len() {
        let mut messages = session.messages.clone();
        let context_task_id = session.context_task_id.clone();
        for tc in &session.tool_calls {
            if let Some(res) = session.results.get(&tc.id) {
                messages.push(ChatMessage {
                    id: Uuid::new_v4().to_string(),
                    role: ChatRole::Tool,
                    content: res.clone(),
                    created_at: Utc::now().to_rfc3339(),
                    streaming: None,
                    error: None,
                    tool_call_id: Some(tc.id.clone()),
                    tool_calls: None,
                    name: None,
                });
            }
        }

        // 异步继续 AI 对话，不阻塞前端响应；失败只打日志
        let app_clone = app_handle.clone();
        tokio::spawn(async move {
            if let Err(e) =
                continue_chat_after_tools(app_clone, conversation_id, context_task_id, messages)
                    .await
            {
                eprintln!("[tool-call] continue_chat_after_tools failed: {}", e);
            }
        });
        return Ok(ToolApprovalResult {
            success: true,
            message: "工具已执行，正在继续生成回复".to_string(),
        });
    }

    // 仍有未确认的工具调用，放回 pending 并推送下一个待确认工具调用
    let next_tool_call = session
        .tool_calls
        .iter()
        .find(|tc| !session.results.contains_key(&tc.id))
        .cloned();
    state
        .pending_tool_calls
        .lock()
        .insert(conversation_id.clone(), session);
    if let Some(tc) = next_tool_call {
        app_handle
            .emit(&format!("chat_tool_call_{}", conversation_id), &tc)
            .ok();
    }
    Ok(ToolApprovalResult {
        success: true,
        message: "工具已执行，等待其他工具调用确认".to_string(),
    })
}

/// 拒绝指定的工具调用
#[tauri::command]
pub async fn reject_tool_call(
    tool_call_id: String,
    conversation_id: String,
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<ToolApprovalResult, String> {
    let session = {
        let mut pending = state.pending_tool_calls.lock();
        eprintln!(
            "[tool-call] reject requested conversation_id={}; keys={:?}",
            conversation_id,
            pending.keys().collect::<Vec<_>>()
        );
        pending.remove(&conversation_id)
    }
    .ok_or_else(|| "没有待确认的工具调用".to_string())?;

    let tool_name = session
        .tool_calls
        .iter()
        .find(|tc| tc.id == tool_call_id)
        .map(|tc| tc.name.clone())
        .unwrap_or_else(|| "未知工具".to_string());

    app_handle
        .emit(
            &format!("chat_tool_result_{}", conversation_id),
            ToolResult {
                tool_call_id: tool_call_id.clone(),
                name: tool_name.clone(),
                content: format!("用户拒绝了工具调用：{}", tool_name),
                success: false,
            },
        )
        .ok();

    // 持久化一条 assistant 消息说明已拒绝
    let mut messages = session.messages.clone();
    messages.push(ChatMessage {
        id: Uuid::new_v4().to_string(),
        role: ChatRole::Assistant,
        content: format!("用户拒绝了{}操作。", tool_name),
        created_at: Utc::now().to_rfc3339(),
        streaming: None,
        error: None,
        tool_call_id: None,
        tool_calls: None,
        name: None,
    });
    persist_messages(&conversation_id, &session.context_task_id, &messages).await?;

    app_handle
        .emit(
            "chat-done",
            ChatDonePayload {
                conversation_id,
                error: None,
            },
        )
        .ok();
    Ok(ToolApprovalResult {
        success: true,
        message: "已取消工具调用".to_string(),
    })
}

/// 停止流式生成
#[tauri::command]
pub fn stop_chat(conversation_id: String) -> Result<(), String> {
    set_abort_flag(&conversation_id, true);
    Ok(())
}

/// 获取对话列表（支持分页）
#[tauri::command]
pub async fn get_conversations(
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<Conversation>, String> {
    let pool = db::pool()?;
    let limit = limit.unwrap_or(50).max(1);
    let offset = offset.unwrap_or(0).max(0);
    let rows = sqlx::query(
        "SELECT * FROM conversations ORDER BY updated_at DESC LIMIT ? OFFSET ?",
    )
    .bind(limit)
    .bind(offset)
    .fetch_all(&pool)
    .await
    .map_err(|e| format!("查询对话失败: {}", e))?;

    Ok(rows.iter().map(row_to_conversation).collect())
}

/// 保存对话列表（前端持久化用）
#[tauri::command]
pub async fn save_conversations(conversations: Vec<Conversation>) -> Result<(), String> {
    let pool = db::pool()?;

    for conv in conversations {
        let messages_json = serde_json::to_string(&conv.messages).map_err(|e| e.to_string())?;
        // UPSERT：存在则更新，不存在则插入
        sqlx::query(
            r#"INSERT INTO conversations (id, title, messages, context_task_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                   title=excluded.title,
                   messages=excluded.messages,
                   context_task_id=excluded.context_task_id,
                   updated_at=excluded.updated_at"#,
        )
        .bind(&conv.id)
        .bind(&conv.title)
        .bind(&messages_json)
        .bind(&conv.context_task_id)
        .bind(&conv.created_at)
        .bind(&conv.updated_at)
        .execute(&pool)
        .await
        .map_err(|e| format!("保存对话失败: {}", e))?;
    }

    Ok(())
}

/// 删除对话
#[tauri::command]
pub async fn delete_conversation(id: String) -> Result<(), String> {
    let pool = db::pool()?;
    sqlx::query("DELETE FROM conversations WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await
        .map_err(|e| format!("删除对话失败: {}", e))?;
    clear_abort_flag(&id);
    Ok(())
}
