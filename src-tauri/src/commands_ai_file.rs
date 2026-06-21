//! AI 文件助手命令
//!
//! 提供工作文件夹选择、AI 文件任务执行、修改预览与应用。
//! 当前为最小实现：使用模拟数据演示完整数据流，实际文件操作可后续替换为
//! Python 脚本或 Rust 库（openpyxl、python-docx 等）。

use std::path::PathBuf;

use tauri::{AppHandle, Emitter, State};

use crate::models::{
    AiFileOperation, AiFileProgressPayload, ApplyFileOperationsResult,
    PreviewFileChangesResult, SelectFolderResult,
};
use crate::state::AppState;

/// 扫描工作文件夹，返回路径及一级文件列表
#[tauri::command]
pub async fn select_working_folder(folder_path: String) -> Result<SelectFolderResult, String> {
    if folder_path.is_empty() {
        return Err("文件夹路径不能为空".to_string());
    }

    let mut files = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&folder_path) {
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str() {
                files.push(name.to_string());
            }
        }
    }
    files.sort();

    Ok(SelectFolderResult { folder_path, files })
}

/// 执行 AI 文件任务：流式返回阶段进度
#[tauri::command]
pub async fn execute_ai_file_task(
    app: AppHandle,
    _state: State<'_, AppState>,
    instruction: String,
    _task_id: Option<String>,
    folder_path: Option<String>,
    file_paths: Option<Vec<String>>,
) -> Result<(), String> {
    let folder = folder_path.unwrap_or_default();
    let files = file_paths.unwrap_or_default();

    // 阶段 1：解析指令
    emit_progress(
        &app,
        "parsing",
        &format!("解析指令：{}", truncate(&instruction, 40)),
        false,
    );
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;

    // 阶段 2：读取文件上下文
    emit_progress(&app, "reading", &format!("读取 {} 个文件/目录", files.len()), false);
    tokio::time::sleep(std::time::Duration::from_millis(600)).await;

    // 阶段 3：生成操作计划（模拟）
    emit_progress(&app, "planning", "生成标准化操作指令", false);
    tokio::time::sleep(std::time::Duration::from_millis(700)).await;

    // 阶段 4：执行修改（模拟）
    emit_progress(&app, "executing", "在本地执行文件操作", false);
    tokio::time::sleep(std::time::Duration::from_millis(800)).await;

    // 阶段 5：验证结果（模拟）
    emit_progress(&app, "verifying", "验证文件修改结果", false);
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;

    // 完成
    let result = if folder.is_empty() {
        "AI 文件任务执行完成（演示模式）".to_string()
    } else {
        format!("已在 {} 中完成操作", folder)
    };
    emit_progress(&app, "done", &result, true);
    Ok(())
}

/// 预览文件修改（模拟）
#[tauri::command]
pub async fn preview_file_changes(
    file_path: String,
    operations: Vec<AiFileOperation>,
) -> Result<PreviewFileChangesResult, String> {
    let preview = operations
        .iter()
        .map(|op| format!("[{}] {}", op.action, op.file))
        .collect::<Vec<_>>()
        .join("\n");
    Ok(PreviewFileChangesResult {
        preview: format!("待修改文件：{}\n操作计划：\n{}", file_path, preview),
        can_apply: true,
    })
}

/// 应用文件操作（模拟）
#[tauri::command]
pub async fn apply_file_operations(
    file_path: String,
    operations: Vec<AiFileOperation>,
    create_backup: Option<bool>,
) -> Result<ApplyFileOperationsResult, String> {
    let path = PathBuf::from(&file_path);
    let create_backup = create_backup.unwrap_or(true);

    let backup_path = if create_backup && path.exists() {
        let mut backup = file_path.clone();
        backup.push_str(".bak");
        std::fs::copy(&file_path, &backup)
            .map_err(|e| format!("创建备份失败: {}", e))?;
        Some(backup)
    } else {
        None
    };

    // 模拟写入：实际应用中需根据 operations 调用对应库
    let summary = format!("已应用 {} 个操作", operations.len());
    Ok(ApplyFileOperationsResult {
        success: true,
        backup_path,
        message: summary,
    })
}

fn emit_progress(app: &AppHandle, stage: &str, message: &str, done: bool) {
    let _ = app.emit(
        "ai-file-progress",
        AiFileProgressPayload {
            stage: stage.to_string(),
            message: message.to_string(),
            done,
            result: if done { Some(message.to_string()) } else { None },
        },
    );
}

fn truncate(s: &str, max_len: usize) -> String {
    if s.chars().count() <= max_len {
        s.to_string()
    } else {
        format!("{}...", s.chars().take(max_len).collect::<String>())
    }
}
