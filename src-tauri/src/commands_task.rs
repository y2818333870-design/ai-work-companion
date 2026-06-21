//! 任务相关 Tauri Command（SQLite 版本）
//!
//! 对齐前端 lib/tauri-commands.ts 中注册的命令签名。
//! 所有数据持久化到 SQLite，tags/bound_files 以 JSON 字符串存储。

use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_notification::NotificationExt;
use uuid::Uuid;

use crate::commands_chat::row_to_conversation;
use crate::commands_report::validate_path_in_user_space;
use crate::db;
use crate::models::{BoundFile, CreateTaskInput, FileMetadata, FileIntentResult, Priority, ReadFileItem, ReadFileResult, ReadMultipleFilesResult, Task, TaskStatus, WriteFileResult, default_task_source};
use crate::state::AppState;

/// 优先级权重（用于排序：high > medium > low）
fn priority_weight(p: Priority) -> i32 {
    match p {
        Priority::High => 3,
        Priority::Medium => 2,
        Priority::Low => 1,
    }
}

/// 校验文件路径访问权限：仅允许访问应用数据目录或用户已绑定到任务的文件
async fn validate_file_access(app: &AppHandle, file_path: &str) -> Result<(), String> {
    let path = Path::new(file_path);
    let abs = std::fs::canonicalize(path).map_err(|e| format!("无效路径: {}", e))?;

    // 允许访问应用数据目录下的文件
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败: {}", e))?;
    if abs.starts_with(&app_data_dir) {
        return Ok(());
    }

    // 允许访问用户通过对话框绑定到任务的文件
    let pool = db::pool()?;
    let rows = sqlx::query("SELECT bound_files FROM tasks")
        .fetch_all(&pool)
        .await
        .map_err(|e| format!("读取任务绑定文件失败: {}", e))?;

    for row in rows {
        let files_json: String = row.get("bound_files");
        let files: Vec<BoundFile> = serde_json::from_str(&files_json).unwrap_or_default();
        for f in files {
            if let Ok(bound) = std::fs::canonicalize(&f.file_path) {
                if abs == bound {
                    return Ok(());
                }
            }
        }
    }

    Err("不允许访问此路径".to_string())
}

/// 从数据库行构造 Task
fn row_to_task(row: &sqlx::sqlite::SqliteRow) -> Task {
    let status_str: String = row.get("status");
    let priority_str: String = row.get("priority");
    let tags_json: String = row.get("tags");
    let files_json: String = row.get("bound_files");
    let source: Option<String> = row.get("source");

    Task {
        id: row.get("id"),
        title: row.get("title"),
        description: row.get("description"),
        status: match status_str.as_str() {
            "completed" => TaskStatus::Completed,
            "deferred" => TaskStatus::Deferred,
            _ => TaskStatus::Pending,
        },
        priority: match priority_str.as_str() {
            "high" => Priority::High,
            "low" => Priority::Low,
            _ => Priority::Medium,
        },
        project_id: row.get("project_id"),
        tags: serde_json::from_str(&tags_json).unwrap_or_default(),
        bound_files: serde_json::from_str(&files_json).unwrap_or_default(),
        created_at: row.get("created_at"),
        completed_at: row.get("completed_at"),
        due_date: row.get("due_date"),
        deferred_count: row.get("deferred_count"),
        date: row.get("date"),
        planned_date: row.get("planned_date"),
        source: source.unwrap_or_else(default_task_source),
        estimated_minutes: row.get("estimated_minutes"),
    }
}

/// 获取指定日期的任务（含已完成）
#[tauri::command]
pub async fn get_tasks(date: String) -> Result<Vec<Task>, String> {
    let pool = db::pool()?;
    let rows = sqlx::query("SELECT * FROM tasks WHERE date = ? ORDER BY created_at DESC")
        .bind(&date)
        .fetch_all(&pool)
        .await
        .map_err(|e| format!("查询任务失败: {}", e))?;

    let tasks: Vec<Task> = rows.iter().map(row_to_task).collect();
    Ok(tasks)
}

/// 按 ID 获取单个任务
pub async fn get_task_by_id(id: &str) -> Result<Option<Task>, String> {
    let pool = db::pool()?;
    let row = sqlx::query("SELECT * FROM tasks WHERE id = ?")
        .bind(id)
        .fetch_optional(&pool)
        .await
        .map_err(|e| format!("查询任务失败: {}", e))?;
    Ok(row.as_ref().map(row_to_task))
}

/// 创建任务
#[tauri::command]
pub async fn create_task(input: CreateTaskInput, state: State<'_, AppState>) -> Result<Task, String> {
    let pool = db::pool()?;
    let now = Utc::now().to_rfc3339();
    let date = input.date.clone().unwrap_or_else(|| {
        chrono::Local::now().format("%Y-%m-%d").to_string()
    });
    let task = Task {
        id: Uuid::new_v4().to_string(),
        title: input.title,
        description: input.description,
        status: TaskStatus::Pending,
        priority: input.priority.unwrap_or(Priority::Medium),
        project_id: input.project_id.clone(),
        tags: input.tags.unwrap_or_default(),
        bound_files: vec![],
        created_at: now.clone(),
        completed_at: None,
        due_date: input.due_date,
        deferred_count: 0,
        date,
        planned_date: input.planned_date,
        source: input.source,
        estimated_minutes: input.estimated_minutes,
    };

    let tags_json = serde_json::to_string(&task.tags).map_err(|e| e.to_string())?;
    let files_json = serde_json::to_string(&task.bound_files).map_err(|e| e.to_string())?;
    let status_str = match task.status {
        TaskStatus::Pending => "pending",
        TaskStatus::Completed => "completed",
        TaskStatus::Deferred => "deferred",
    };
    let priority_str = match task.priority {
        Priority::High => "high",
        Priority::Medium => "medium",
        Priority::Low => "low",
    };

    sqlx::query(
        r#"INSERT INTO tasks (id, title, description, status, priority, project_id, tags, bound_files, created_at, completed_at, due_date, deferred_count, date, planned_date, source, estimated_minutes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"#,
    )
    .bind(&task.id)
    .bind(&task.title)
    .bind(&task.description)
    .bind(status_str)
    .bind(priority_str)
    .bind(&task.project_id)
    .bind(&tags_json)
    .bind(&files_json)
    .bind(&task.created_at)
    .bind(&task.completed_at)
    .bind(&task.due_date)
    .bind(task.deferred_count)
    .bind(&task.date)
    .bind(&task.planned_date)
    .bind(&task.source)
    .bind(task.estimated_minutes)
    .execute(&pool)
    .await
    .map_err(|e| format!("插入任务失败: {}", e))?;

    state.emit_tasks_changed();
    Ok(task)
}

/// 更新任务
#[tauri::command]
pub async fn update_task(id: String, updates: serde_json::Value, state: State<'_, AppState>) -> Result<Task, String> {
    let pool = db::pool()?;

    // 先读取现有任务
    let row = sqlx::query("SELECT * FROM tasks WHERE id = ?")
        .bind(&id)
        .fetch_optional(&pool)
        .await
        .map_err(|e| format!("查询任务失败: {}", e))?
        .ok_or_else(|| format!("任务不存在: {}", id))?;

    let mut task = row_to_task(&row);

    // 逐字段合并
    if let Some(title) = updates.get("title").and_then(|v| v.as_str()) {
        task.title = title.to_string();
    }
    if let Some(desc) = updates.get("description") {
        task.description = if desc.is_null() {
            None
        } else {
            desc.as_str().map(|s| s.to_string())
        };
    }
    if let Some(priority) = updates.get("priority").and_then(|v| v.as_str()) {
        task.priority = match priority {
            "high" => Priority::High,
            "medium" => Priority::Medium,
            "low" => Priority::Low,
            _ => task.priority,
        };
    }
    if let Some(due) = updates.get("dueDate") {
        task.due_date = if due.is_null() {
            None
        } else {
            due.as_str().map(|s| s.to_string())
        };
    }
    if let Some(tags) = updates.get("tags").and_then(|v| v.as_array()) {
        task.tags = tags
            .iter()
            .filter_map(|v| v.as_str().map(|s| s.to_string()))
            .collect();
    }
    if let Some(status) = updates.get("status").and_then(|v| v.as_str()) {
        task.status = match status {
            "pending" => TaskStatus::Pending,
            "completed" => TaskStatus::Completed,
            "deferred" => TaskStatus::Deferred,
            _ => task.status,
        };
    }
    if let Some(project_id) = updates.get("projectId") {
        task.project_id = if project_id.is_null() {
            None
        } else {
            project_id.as_str().map(|s| s.to_string())
        };
    }
    if let Some(planned_date) = updates.get("plannedDate") {
        task.planned_date = if planned_date.is_null() {
            None
        } else {
            planned_date.as_str().map(|s| s.to_string())
        };
    }
    if let Some(source) = updates.get("source").and_then(|v| v.as_str()) {
        task.source = source.to_string();
    }
    if let Some(est) = updates.get("estimatedMinutes").and_then(|v| v.as_i64()) {
        task.estimated_minutes = est as i32;
    }

    // 写回数据库
    let tags_json = serde_json::to_string(&task.tags).map_err(|e| e.to_string())?;
    let files_json = serde_json::to_string(&task.bound_files).map_err(|e| e.to_string())?;
    let status_str = match task.status {
        TaskStatus::Pending => "pending",
        TaskStatus::Completed => "completed",
        TaskStatus::Deferred => "deferred",
    };
    let priority_str = match task.priority {
        Priority::High => "high",
        Priority::Medium => "medium",
        Priority::Low => "low",
    };

    sqlx::query(
        r#"UPDATE tasks SET title=?, description=?, status=?, priority=?, project_id=?, tags=?, bound_files=?, completed_at=?, due_date=?, deferred_count=?, planned_date=?, source=?, estimated_minutes=? WHERE id=?"#,
    )
    .bind(&task.title)
    .bind(&task.description)
    .bind(status_str)
    .bind(priority_str)
    .bind(&task.project_id)
    .bind(&tags_json)
    .bind(&files_json)
    .bind(&task.completed_at)
    .bind(&task.due_date)
    .bind(task.deferred_count)
    .bind(&task.planned_date)
    .bind(&task.source)
    .bind(task.estimated_minutes)
    .bind(&id)
    .execute(&pool)
    .await
    .map_err(|e| format!("更新任务失败: {}", e))?;

    state.emit_tasks_changed();
    Ok(task)
}

/// 完成任务
#[tauri::command]
pub async fn complete_task(id: String, state: State<'_, AppState>) -> Result<Task, String> {
    let pool = db::pool()?;
    let now = Utc::now().to_rfc3339();

    sqlx::query("UPDATE tasks SET status='completed', completed_at=? WHERE id=?")
        .bind(&now)
        .bind(&id)
        .execute(&pool)
        .await
        .map_err(|e| format!("完成任务失败: {}", e))?;

    // 读取更新后的任务
    let row = sqlx::query("SELECT * FROM tasks WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await
        .map_err(|e| format!("查询任务失败: {}", e))?;

    let task = row_to_task(&row);
    state.emit_tasks_changed();
    Ok(task)
}

/// 删除任务
#[tauri::command]
pub async fn delete_task(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let pool = db::pool()?;
    sqlx::query("DELETE FROM tasks WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await
        .map_err(|e| format!("删除任务失败: {}", e))?;
    state.emit_tasks_changed();
    Ok(())
}

/// 顺延指定日期的所有未完成任务到明日
#[tauri::command]
pub async fn defer_tasks(date: String, state: State<'_, AppState>) -> Result<Vec<Task>, String> {
    let pool = db::pool()?;
    let tomorrow = {
        let d = chrono::NaiveDate::parse_from_str(&date, "%Y-%m-%d")
            .map_err(|e| e.to_string())?;
        d.succ_opt()
            .ok_or_else(|| "日期计算失败".to_string())?
            .format("%Y-%m-%d")
            .to_string()
    };

    // 查询待顺延任务：包含 pending 和已顺延过的 deferred
    let rows = sqlx::query("SELECT * FROM tasks WHERE date = ? AND status IN ('pending', 'deferred')")
        .bind(&date)
        .fetch_all(&pool)
        .await
        .map_err(|e| format!("查询待顺延任务失败: {}", e))?;

    let mut deferred = Vec::new();
    for row in rows.iter() {
        let task_id: String = row.get("id");
        // 顺延后状态重置为 pending（保证可再次顺延），同时 deferred_count+1
        // 若 due_date 已过期，则同步顺延到明天
        sqlx::query(
            "UPDATE tasks SET date=?, status='pending', deferred_count=deferred_count+1, \
             due_date=CASE WHEN due_date IS NOT NULL AND date(due_date) < date(?) THEN ? ELSE due_date END \
             WHERE id=?",
        )
        .bind(&tomorrow)
        .bind(&tomorrow)
        .bind(&tomorrow)
        .bind(&task_id)
        .execute(&pool)
        .await
        .map_err(|e| format!("顺延任务失败: {}", e))?;
        // 更新后重新读取，返回最新状态
        let updated = sqlx::query("SELECT * FROM tasks WHERE id = ?")
            .bind(&task_id)
            .fetch_one(&pool)
            .await
            .map_err(|e| format!("查询顺延后任务失败: {}", e))?;
        deferred.push(row_to_task(&updated));
    }

    state.emit_tasks_changed();
    Ok(deferred)
}

/// 检查逾期任务并通过系统通知提醒用户
#[tauri::command]
pub async fn check_overdue_tasks(app: AppHandle) -> Result<i64, String> {
    let pool = db::pool()?;
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();

    let rows = sqlx::query(
        "SELECT id, title FROM tasks WHERE status != 'completed' AND due_date IS NOT NULL AND date(due_date) < date(?)",
    )
    .bind(&today)
    .fetch_all(&pool)
    .await
    .map_err(|e| format!("查询逾期任务失败: {}", e))?;

    let count = rows.len() as i64;
    if count > 0 {
        let body = if count == 1 {
            let title: String = rows[0].get("title");
            format!("任务「{}」已逾期，请及时处理", title)
        } else {
            format!("你有 {} 个任务已逾期", count)
        };

        app.notification()
            .builder()
            .title("逾期任务提醒")
            .body(body)
            .show()
            .map_err(|e| format!("发送通知失败: {}", e))?;
    }

    Ok(count)
}

/// 获取所有任务（用于数据看板/历史记录）
#[tauri::command]
pub async fn get_all_tasks() -> Result<Vec<Task>, String> {
    let pool = db::pool()?;
    let rows = sqlx::query("SELECT * FROM tasks ORDER BY created_at DESC")
        .fetch_all(&pool)
        .await
        .map_err(|e| format!("查询所有任务失败: {}", e))?;

    Ok(rows.iter().map(row_to_task).collect())
}

/* ----------------------- 文件绑定 ----------------------- */

/// 绑定文件/文件夹
#[tauri::command]
pub async fn bind_file(
    task_id: String,
    file_path: String,
    is_folder: Option<bool>,
    state: State<'_, AppState>,
) -> Result<BoundFile, String> {
    let pool = db::pool()?;
    let path = Path::new(&file_path);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();
    let is_folder = is_folder.unwrap_or(false);
    let file_type = if is_folder {
        "folder".to_string()
    } else {
        path.extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase()
    };

    // 读取文件大小（文件夹为 0）
    let file_size = if is_folder {
        0u64
    } else {
        std::fs::metadata(&file_path)
            .map(|m| m.len())
            .unwrap_or(0)
    };

    let bound = BoundFile {
        id: Uuid::new_v4().to_string(),
        file_path: file_path.clone(),
        file_name,
        file_type,
        is_folder,
        file_size,
        synced_at: Utc::now().to_rfc3339(),
    };

    // 读取现有 bound_files
    let row = sqlx::query("SELECT bound_files FROM tasks WHERE id = ?")
        .bind(&task_id)
        .fetch_one(&pool)
        .await
        .map_err(|e| format!("查询任务失败: {}", e))?;

    let files_json: String = row.get("bound_files");
    let mut files: Vec<BoundFile> = serde_json::from_str(&files_json).unwrap_or_default();
    files.push(bound.clone());
    let new_files_json = serde_json::to_string(&files).map_err(|e| e.to_string())?;

    sqlx::query("UPDATE tasks SET bound_files=? WHERE id=?")
        .bind(&new_files_json)
        .bind(&task_id)
        .execute(&pool)
        .await
        .map_err(|e| format!("更新绑定文件失败: {}", e))?;

    state.emit_tasks_changed();
    Ok(bound)
}

/// 绑定文件夹（便捷命令）
#[tauri::command]
pub async fn bind_folder(
    task_id: String,
    folder_path: String,
    state: State<'_, AppState>,
) -> Result<BoundFile, String> {
    bind_file(task_id, folder_path, Some(true), state).await
}

/// 解绑文件
#[tauri::command]
pub async fn unbind_file(task_id: String, file_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let pool = db::pool()?;

    let row = sqlx::query("SELECT bound_files FROM tasks WHERE id = ?")
        .bind(&task_id)
        .fetch_one(&pool)
        .await
        .map_err(|e| format!("查询任务失败: {}", e))?;

    let files_json: String = row.get("bound_files");
    let mut files: Vec<BoundFile> = serde_json::from_str(&files_json).unwrap_or_default();
    files.retain(|f| f.id != file_id);
    let new_files_json = serde_json::to_string(&files).map_err(|e| e.to_string())?;

    sqlx::query("UPDATE tasks SET bound_files=? WHERE id=?")
        .bind(&new_files_json)
        .bind(&task_id)
        .execute(&pool)
        .await
        .map_err(|e| format!("更新绑定文件失败: {}", e))?;

    state.emit_tasks_changed();
    Ok(())
}

/// 获取任务绑定的文件列表
#[tauri::command]
pub async fn get_bound_files(task_id: String) -> Result<Vec<BoundFile>, String> {
    let pool = db::pool()?;
    let row = sqlx::query("SELECT bound_files FROM tasks WHERE id = ?")
        .bind(&task_id)
        .fetch_one(&pool)
        .await
        .map_err(|e| format!("查询任务失败: {}", e))?;

    let files_json: String = row.get("bound_files");
    let files: Vec<BoundFile> = serde_json::from_str(&files_json).unwrap_or_default();
    Ok(files)
}

/// 已知二进制文件扩展名（快速路径）
const BINARY_EXTENSIONS: &[&str] = &[
    "xlsx", "xls", "docx", "doc", "pptx", "ppt", "pdf", "zip", "rar", "7z",
    "gz", "tar", "bz2", "exe", "dll", "so", "dylib", "bin", "dat", "db",
    "sqlite", "sqlite3", "jpg", "jpeg", "png", "gif", "webp", "bmp", "ico",
    "mp3", "mp4", "avi", "mov", "wmv", "flv", "wav", "ogg", "flac", "aac",
    "ttf", "otf", "woff", "woff2", "eot",
];

/// 检测字节流是否为二进制（发现 NUL 字节即视为二进制）
fn is_binary_bytes(bytes: &[u8]) -> bool {
    bytes.iter().any(|&b| b == 0)
}

/// 读取文件内容（文本，限制 1MB，支持按行截断；二进制文件返回空内容 + is_binary=true）
#[tauri::command]
pub async fn read_file_content(
    app: AppHandle,
    file_path: String,
    max_lines: Option<u32>,
) -> Result<ReadFileResult, String> {
    validate_file_access(&app, &file_path).await?;

    use std::io::Read;

    let path = Path::new(&file_path);
    let file_type = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let mut file = std::fs::File::open(&file_path)
        .map_err(|e| format!("打开文件失败: {}", e))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("读取文件信息失败: {}", e))?;
    if meta.len() > 1_048_576 {
        return Err("文件超过 1MB 限制".to_string());
    }

    // 快速路径：已知二进制扩展名
    if BINARY_EXTENSIONS.contains(&file_type.as_str()) {
        return Ok(ReadFileResult {
            content: String::new(),
            is_binary: true,
            metadata: build_file_metadata(path, &meta),
        });
    }

    // 读取原始字节并检测
    let mut bytes: Vec<u8> = Vec::with_capacity(meta.len() as usize);
    file.read_to_end(&mut bytes)
        .map_err(|e| format!("读取文件失败: {}", e))?;

    if is_binary_bytes(&bytes) {
        return Ok(ReadFileResult {
            content: String::new(),
            is_binary: true,
            metadata: build_file_metadata(path, &meta),
        });
    }

    // 按 UTF-8 解析文本
    let mut content = String::from_utf8(bytes)
        .map_err(|e| format!("读取文件失败: {}", e))?;

    // 按行截断
    let max = max_lines.unwrap_or(u32::MAX) as usize;
    if max > 0 {
        let lines: Vec<&str> = content.lines().collect();
        if lines.len() > max {
            content = lines.into_iter().take(max).collect::<Vec<_>>().join("\n");
            content.push_str("\n\n[已截断，仅显示前 ");
            content.push_str(&max.to_string());
            content.push_str(" 行]");
        }
    }

    Ok(ReadFileResult {
        content,
        is_binary: false,
        metadata: build_file_metadata(path, &meta),
    })
}

/// 构造文件元数据
fn build_file_metadata(path: &Path, meta: &std::fs::Metadata) -> FileMetadata {
    let modified_at = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| {
            chrono::DateTime::from_timestamp(d.as_secs() as i64, 0)
                .map(|dt| dt.to_rfc3339())
                .unwrap_or_default()
        })
        .unwrap_or_default();

    FileMetadata {
        file_name: path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string(),
        file_type: path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase(),
        file_size: meta.len(),
        modified_at,
    }
}

/// 批量读取文件内容
#[tauri::command]
pub async fn read_multiple_files(
    app: AppHandle,
    file_paths: Vec<String>,
) -> Result<ReadMultipleFilesResult, String> {
    let mut results = Vec::new();
    for path in file_paths {
        match read_file_content(app.clone(), path.clone(), Some(u32::MAX)).await {
            Ok(res) => {
                results.push(ReadFileItem {
                    path,
                    content: res.content,
                    is_binary: res.is_binary,
                    metadata: res.metadata,
                });
            }
            Err(e) => {
                results.push(ReadFileItem {
                    path: path.clone(),
                    content: format!("读取失败: {}", e),
                    is_binary: false,
                    metadata: FileMetadata {
                        file_name: path.clone(),
                        file_type: String::new(),
                        file_size: 0,
                        modified_at: String::new(),
                    },
                });
            }
        }
    }
    Ok(ReadMultipleFilesResult { results })
}

/// 写入文件内容（默认创建 .bak 备份）
#[tauri::command]
pub async fn write_file_content(
    app: AppHandle,
    file_path: String,
    content: String,
    create_backup: Option<bool>,
) -> Result<WriteFileResult, String> {
    let abs = validate_path_in_user_space(&app, &file_path)?;

    let path = Path::new(&abs);
    let create_backup = create_backup.unwrap_or(true);

    // 自动创建父目录
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("创建父目录失败: {}", e))?;
    }

    // 可选：创建备份
    let backup_path = if create_backup && path.exists() {
        let mut backup = abs.to_string_lossy().to_string();
        backup.push_str(".bak");
        std::fs::copy(&abs, &backup)
            .map_err(|e| format!("创建备份失败: {}", e))?;
        Some(backup)
    } else {
        None
    };

    std::fs::write(&abs, content)
        .map_err(|e| format!("写入文件失败: {}", e))?;

    Ok(WriteFileResult {
        success: true,
        backup_path,
    })
}

/// 创建文件夹（递归创建父目录）
#[tauri::command]
pub async fn create_folder(
    app: AppHandle,
    folder_path: String,
) -> Result<WriteFileResult, String> {
    let abs = validate_path_in_user_space(&app, &folder_path)?;
    std::fs::create_dir_all(&abs)
        .map_err(|e| format!("创建文件夹失败: {}", e))?;
    Ok(WriteFileResult {
        success: true,
        backup_path: None,
    })
}

/// 分析文件处理意图（简化实现，不调用模型）
#[tauri::command]
pub async fn analyze_file_intent(
    file_path: String,
    instruction: String,
) -> Result<FileIntentResult, String> {
    let action = if instruction.contains("总结") || instruction.contains("摘要") {
        "summarize"
    } else if instruction.contains("修正") || instruction.contains("修改") || instruction.contains("改") {
        "edit"
    } else if instruction.contains("生成") || instruction.contains("创建") {
        "generate"
    } else {
        "qa"
    };

    Ok(FileIntentResult {
        action: action.to_string(),
        target_file: Some(file_path),
        explanation: format!("根据指令判断为 {} 类型操作", action),
    })
}

/// 按优先级排序工具（前端工具函数的 Rust 版本，供内部使用）
#[allow(dead_code)]
fn sort_by_priority(mut tasks: Vec<Task>) -> Vec<Task> {
    tasks.sort_by(|a, b| priority_weight(b.priority).cmp(&priority_weight(a.priority)));
    tasks
}

/* ----------------------- 数据导出/导入 ----------------------- */

use crate::models::Conversation;

/// 应用数据快照（用于导出/导入）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppDataSnapshot {
    pub version: String,
    pub exported_at: String,
    pub tasks: Vec<Task>,
    pub conversations: Vec<Conversation>,
    pub projects: Vec<Project>,
}

/// 导出所有数据为 JSON 字符串
#[tauri::command]
pub async fn export_data() -> Result<String, String> {
    let pool = db::pool()?;

    let task_rows = sqlx::query("SELECT * FROM tasks ORDER BY created_at DESC")
        .fetch_all(&pool)
        .await
        .map_err(|e| format!("导出任务失败: {}", e))?;
    let tasks: Vec<Task> = task_rows.iter().map(row_to_task).collect();

    let conv_rows = sqlx::query("SELECT * FROM conversations ORDER BY updated_at DESC")
        .fetch_all(&pool)
        .await
        .map_err(|e| format!("导出对话失败: {}", e))?;
    let conversations: Vec<Conversation> = conv_rows.iter().map(row_to_conversation).collect();

    let project_rows = sqlx::query("SELECT * FROM projects ORDER BY name")
        .fetch_all(&pool)
        .await
        .map_err(|e| format!("导出项目失败: {}", e))?;
    let projects: Vec<Project> = project_rows
        .iter()
        .map(|r| Project {
            id: r.get("id"),
            name: r.get("name"),
            color: r.get("color"),
        })
        .collect();

    let snapshot = AppDataSnapshot {
        version: env!("CARGO_PKG_VERSION").to_string(),
        exported_at: Utc::now().to_rfc3339(),
        tasks,
        conversations,
        projects,
    };

    serde_json::to_string_pretty(&snapshot).map_err(|e| format!("序列化导出数据失败: {}", e))
}

/// 从 JSON 快照导入数据（清空后写入）
#[tauri::command]
pub async fn import_data(
    snapshot_json: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let snapshot: AppDataSnapshot =
        serde_json::from_str(&snapshot_json).map_err(|e| format!("解析导入数据失败: {}", e))?;

    let pool = db::pool()?;

    // 清空现有数据
    sqlx::query("DELETE FROM tasks")
        .execute(&pool)
        .await
        .map_err(|e| format!("清空任务表失败: {}", e))?;
    sqlx::query("DELETE FROM conversations")
        .execute(&pool)
        .await
        .map_err(|e| format!("清空对话表失败: {}", e))?;
    sqlx::query("DELETE FROM projects")
        .execute(&pool)
        .await
        .map_err(|e| format!("清空项目表失败: {}", e))?;

    // 写入项目
    for project in snapshot.projects {
        sqlx::query("INSERT INTO projects (id, name, color) VALUES (?, ?, ?)")
            .bind(&project.id)
            .bind(&project.name)
            .bind(&project.color)
            .execute(&pool)
            .await
            .map_err(|e| format!("导入项目失败: {}", e))?;
    }

    // 写入任务
    for task in snapshot.tasks {
        let tags_json = serde_json::to_string(&task.tags).map_err(|e| e.to_string())?;
        let files_json = serde_json::to_string(&task.bound_files).map_err(|e| e.to_string())?;
        let status_str = match task.status {
            TaskStatus::Pending => "pending",
            TaskStatus::Completed => "completed",
            TaskStatus::Deferred => "deferred",
        };
        let priority_str = match task.priority {
            Priority::High => "high",
            Priority::Medium => "medium",
            Priority::Low => "low",
        };
        sqlx::query(
            r#"INSERT INTO tasks (id, title, description, status, priority, project_id, tags, bound_files, created_at, completed_at, due_date, deferred_count, date, planned_date, source, estimated_minutes)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"#,
        )
        .bind(&task.id)
        .bind(&task.title)
        .bind(&task.description)
        .bind(status_str)
        .bind(priority_str)
        .bind(&task.project_id)
        .bind(&tags_json)
        .bind(&files_json)
        .bind(&task.created_at)
        .bind(&task.completed_at)
        .bind(&task.due_date)
        .bind(task.deferred_count)
        .bind(&task.date)
        .bind(&task.planned_date)
        .bind(&task.source)
        .bind(task.estimated_minutes)
        .execute(&pool)
        .await
        .map_err(|e| format!("导入任务失败: {}", e))?;
    }

    // 写入对话
    for conv in snapshot.conversations {
        let messages_json = serde_json::to_string(&conv.messages).map_err(|e| e.to_string())?;
        sqlx::query(
            r#"INSERT INTO conversations (id, title, messages, context_task_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)"#,
        )
        .bind(&conv.id)
        .bind(&conv.title)
        .bind(&messages_json)
        .bind(&conv.context_task_id)
        .bind(&conv.created_at)
        .bind(&conv.updated_at)
        .execute(&pool)
        .await
        .map_err(|e| format!("导入对话失败: {}", e))?;
    }

    state.emit_tasks_changed();
    Ok(())
}

/* ----------------------- Project ----------------------- */

use crate::models::Project;

/// 创建项目
#[tauri::command]
pub async fn create_project(
    name: String,
    color: Option<String>,
    state: State<'_, AppState>,
) -> Result<Project, String> {
    let pool = db::pool()?;
    let project = Project {
        id: Uuid::new_v4().to_string(),
        name: name.trim().to_string(),
        color,
    };
    sqlx::query("INSERT INTO projects (id, name, color) VALUES (?, ?, ?)")
        .bind(&project.id)
        .bind(&project.name)
        .bind(&project.color)
        .execute(&pool)
        .await
        .map_err(|e| format!("创建项目失败: {}", e))?;
    state.emit_tasks_changed();
    Ok(project)
}

/// 更新项目
#[tauri::command]
pub async fn update_project(
    id: String,
    name: String,
    color: Option<String>,
    state: State<'_, AppState>,
) -> Result<Project, String> {
    let pool = db::pool()?;
    let project = Project {
        id: id.clone(),
        name: name.trim().to_string(),
        color,
    };
    sqlx::query("UPDATE projects SET name=?, color=? WHERE id=?")
        .bind(&project.name)
        .bind(&project.color)
        .bind(&id)
        .execute(&pool)
        .await
        .map_err(|e| format!("更新项目失败: {}", e))?;
    state.emit_tasks_changed();
    Ok(project)
}

/// 删除项目（同时清空关联任务的 project_id）
#[tauri::command]
pub async fn delete_project(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let pool = db::pool()?;
    sqlx::query("UPDATE tasks SET project_id=NULL WHERE project_id=?")
        .bind(&id)
        .execute(&pool)
        .await
        .map_err(|e| format!("清空项目关联任务失败: {}", e))?;
    sqlx::query("DELETE FROM projects WHERE id=?")
        .bind(&id)
        .execute(&pool)
        .await
        .map_err(|e| format!("删除项目失败: {}", e))?;
    state.emit_tasks_changed();
    Ok(())
}

/// 获取所有项目
#[tauri::command]
pub async fn get_projects() -> Result<Vec<Project>, String> {
    let pool = db::pool()?;
    let rows = sqlx::query("SELECT * FROM projects ORDER BY name")
        .fetch_all(&pool)
        .await
        .map_err(|e| format!("查询项目失败: {}", e))?;
    let projects: Vec<Project> = rows
        .iter()
        .map(|r| Project {
            id: r.get("id"),
            name: r.get("name"),
            color: r.get("color"),
        })
        .collect();
    Ok(projects)
}
