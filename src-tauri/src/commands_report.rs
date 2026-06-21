//! 每日规划与周报月报命令
//!
//! 当前为最小实现：generate_daily_plan 与 generate_ai_comment 使用模拟数据，
//! get_report_stats 从 SQLite 真实统计，文件操作命令生成 CSV/文本文件以便在
//! 未引入 umya-spreadsheet 时也能演示完整数据流。

use std::path::{Path, PathBuf};

use chrono::NaiveDate;
use serde_json::json;
use sqlx::Row;
use tauri::{AppHandle, Emitter, Manager};

use crate::db;
use crate::models::{
    AiCommentResult, DailyPlanResult, DailyPlanTask, DailyTrendItem, Priority, PriorityItem,
    PriorityStats, ReportStats,
};

/// 移除 Windows canonicalize 返回的 \\?\ 前缀，使路径与 app_data_dir/home_dir 可比
pub fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        // \\?\UNC\server\share -> \\server\share
        PathBuf::from(format!("\\\\{}", rest))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path
    }
}

/// 校验目标路径必须位于用户可控范围内（应用数据目录、用户主目录或 Public 目录）
pub fn validate_path_in_user_space(app: &AppHandle, target_path: &str) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败: {}", e))?;
    let home_dir = app
        .path()
        .home_dir()
        .map_err(|e| format!("获取用户主目录失败: {}", e))?;
    let public_dir = home_dir
        .parent()
        .map(|p| p.join("Public"))
        .filter(|p| p.exists());

    let target = Path::new(target_path);
    let abs = if target.exists() {
        strip_verbatim_prefix(std::fs::canonicalize(target).map_err(|e| format!("无效路径: {}", e))?)
    } else if target.is_absolute() {
        // 路径不存在但为绝对路径时，允许后续 create_dir_all 创建
        target.to_path_buf()
    } else {
        std::env::current_dir()
            .map_err(|e| format!("获取当前目录失败: {}", e))?
            .join(target)
    };

    eprintln!(
        "[path-validate] abs={:?} app_data={:?} home={:?} public={:?}",
        abs, app_data_dir, home_dir, public_dir
    );
    eprintln!(
        "[path-validate] starts_with app_data={} home={} public={}",
        abs.starts_with(&app_data_dir),
        abs.starts_with(&home_dir),
        public_dir.as_ref().map(|p| abs.starts_with(p)).unwrap_or(false)
    );

    let in_app_data = abs.starts_with(&app_data_dir);
    let in_home = abs.starts_with(&home_dir);
    let in_public = public_dir
        .as_ref()
        .map(|p| abs.starts_with(p))
        .unwrap_or(false);

    if !in_app_data && !in_home && !in_public {
        return Err(
            "只能在应用数据目录、用户主目录或 Public 目录内创建/修改文件".to_string(),
        );
    }
    Ok(abs)
}

/// 根据目标生成每日规划任务（当前为模拟）
#[tauri::command]
pub async fn generate_daily_plan(
    goal: String,
    _existing_tasks: Option<Vec<String>>,
) -> Result<DailyPlanResult, String> {
    let goal_lower = goal.to_lowercase();
    let tasks = if goal_lower.contains("客户") {
        vec![
            DailyPlanTask {
                title: "整理客户名单".to_string(),
                priority: Priority::High,
                estimated_minutes: 30,
            },
            DailyPlanTask {
                title: "联系重点客户".to_string(),
                priority: Priority::High,
                estimated_minutes: 60,
            },
            DailyPlanTask {
                title: "记录跟进结果".to_string(),
                priority: Priority::Medium,
                estimated_minutes: 30,
            },
        ]
    } else {
        vec![
            DailyPlanTask {
                title: "梳理今日目标".to_string(),
                priority: Priority::High,
                estimated_minutes: 15,
            },
            DailyPlanTask {
                title: format!("完成：{}", goal),
                priority: Priority::High,
                estimated_minutes: 90,
            },
            DailyPlanTask {
                title: "回顾并调整优先级".to_string(),
                priority: Priority::Low,
                estimated_minutes: 15,
            },
        ]
    };
    Ok(DailyPlanResult { tasks })
}

/// 查询指定时间范围的任务统计数据
#[tauri::command]
pub async fn get_report_stats(start_date: String, end_date: String) -> Result<ReportStats, String> {
    let pool = db::pool()?;

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM tasks WHERE date >= ? AND date <= ?",
    )
    .bind(&start_date)
    .bind(&end_date)
    .fetch_one(&pool)
    .await
    .map_err(|e| format!("统计总任务失败: {}", e))?;

    let completed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM tasks WHERE date >= ? AND date <= ? AND status = 'completed'",
    )
    .bind(&start_date)
    .bind(&end_date)
    .fetch_one(&pool)
    .await
    .map_err(|e| format!("统计已完成任务失败: {}", e))?;

    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let overdue: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM tasks WHERE date >= ? AND date <= ? AND status != 'completed' AND due_date IS NOT NULL AND due_date < ?",
    )
    .bind(&start_date)
    .bind(&end_date)
    .bind(&today)
    .fetch_one(&pool)
    .await
    .map_err(|e| format!("统计逾期任务失败: {}", e))?;

    let by_priority = query_priority_stats(&pool, &start_date, &end_date).await?;
    let daily_trend = query_daily_trend(&pool, &start_date, &end_date).await?;

    let completion_rate = if total > 0 {
        (completed as f64 / total as f64) * 100.0
    } else {
        0.0
    };

    Ok(ReportStats {
        total,
        completed,
        completion_rate,
        overdue,
        by_priority,
        daily_trend,
    })
}

async fn query_priority_stats(
    pool: &sqlx::SqlitePool,
    start: &str,
    end: &str,
) -> Result<PriorityStats, String> {
    let mut high_total = 0i64;
    let mut high_completed = 0i64;
    let mut medium_total = 0i64;
    let mut medium_completed = 0i64;
    let mut low_total = 0i64;
    let mut low_completed = 0i64;

    let rows = sqlx::query(
        "SELECT priority, status, COUNT(*) as cnt FROM tasks WHERE date >= ? AND date <= ? GROUP BY priority, status",
    )
    .bind(start)
    .bind(end)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("统计优先级失败: {}", e))?;

    for row in rows {
        let priority: String = row.get("priority");
        let status: String = row.get("status");
        let cnt: i64 = row.get("cnt");
        let is_completed = status == "completed";

        match priority.as_str() {
            "high" => {
                high_total += cnt;
                if is_completed {
                    high_completed += cnt;
                }
            }
            "low" => {
                low_total += cnt;
                if is_completed {
                    low_completed += cnt;
                }
            }
            _ => {
                medium_total += cnt;
                if is_completed {
                    medium_completed += cnt;
                }
            }
        }
    }

    Ok(PriorityStats {
        high: PriorityItem {
            total: high_total,
            completed: high_completed,
        },
        medium: PriorityItem {
            total: medium_total,
            completed: medium_completed,
        },
        low: PriorityItem {
            total: low_total,
            completed: low_completed,
        },
    })
}

async fn query_daily_trend(
    pool: &sqlx::SqlitePool,
    start: &str,
    end: &str,
) -> Result<Vec<DailyTrendItem>, String> {
    let start_naive = parse_date(start)?;
    let end_naive = parse_date(end)?;

    let completed_rows = sqlx::query(
        "SELECT date, COUNT(*) as cnt FROM tasks WHERE date >= ? AND date <= ? AND status = 'completed' GROUP BY date",
    )
    .bind(start)
    .bind(end)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("统计每日完成失败: {}", e))?;

    let created_rows = sqlx::query(
        "SELECT date, COUNT(*) as cnt FROM tasks WHERE date >= ? AND date <= ? GROUP BY date",
    )
    .bind(start)
    .bind(end)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("统计每日创建失败: {}", e))?;

    let mut completed_map: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    for row in completed_rows {
        let date: String = row.get("date");
        let cnt: i64 = row.get("cnt");
        completed_map.insert(date, cnt);
    }

    let mut created_map: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    for row in created_rows {
        let date: String = row.get("date");
        let cnt: i64 = row.get("cnt");
        created_map.insert(date, cnt);
    }

    let mut items = Vec::new();
    let mut current = start_naive;
    while current <= end_naive {
        let date = current.format("%Y-%m-%d").to_string();
        items.push(DailyTrendItem {
            date: date.clone(),
            completed: *completed_map.get(&date).unwrap_or(&0),
            created: *created_map.get(&date).unwrap_or(&0),
        });
        current = current.succ_opt().unwrap_or(current);
    }

    Ok(items)
}

fn parse_date(s: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|e| format!("日期解析失败: {}", e))
}

/// 根据统计数据生成 AI 点评（当前为模板化模拟）
#[tauri::command]
pub async fn generate_ai_comment(stats: ReportStats) -> Result<AiCommentResult, String> {
    let comment = if stats.total == 0 {
        "本周暂无任务记录，建议从制定一个小目标开始。".to_string()
    } else if stats.completion_rate >= 80.0 {
        format!(
            "本周完成率 {:.0}%，表现优秀！高优先级任务推进顺利，建议继续保持节奏。",
            stats.completion_rate
        )
    } else if stats.completion_rate >= 50.0 {
        format!(
            "本周完成率 {:.0}%，进度良好。建议优先处理 {} 个逾期任务，并适当降低任务密度。",
            stats.completion_rate, stats.overdue
        )
    } else {
        format!(
            "本周完成率 {:.0}%，任务堆积较多。建议重新评估优先级，优先完成高优先级任务。",
            stats.completion_rate
        )
    };
    Ok(AiCommentResult { comment })
}

/// 执行文件操作（事件流，当前为模拟）
#[tauri::command]
pub async fn execute_file_operation(
    app: AppHandle,
    instruction: String,
    folder_path: Option<String>,
    file_path: Option<String>,
) -> Result<(), String> {
    emit_stage(&app, "parsing", &format!("解析指令：{}", truncate(&instruction, 40)), false);
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;

    emit_stage(&app, "reading", "读取文件上下文", false);
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;

    emit_stage(&app, "planning", "生成标准化操作指令", false);
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;

    emit_stage(&app, "executing", "执行本地文件操作", false);
    tokio::time::sleep(std::time::Duration::from_millis(600)).await;

    let result = if let Some(fp) = file_path {
        format!("已完成对 {} 的操作", fp)
    } else if let Some(fp) = folder_path {
        format!("已在 {} 中完成操作", fp)
    } else {
        "文件操作执行完成（演示模式）".to_string()
    };
    emit_stage(&app, "done", &result, true);
    Ok(())
}

/// 创建 Excel 文件（当前生成 CSV 以最小依赖演示）
#[tauri::command]
pub async fn create_excel_file(
    app: AppHandle,
    folder_path: String,
    file_name: String,
    headers: Vec<String>,
) -> Result<serde_json::Value, String> {
    validate_path_in_user_space(&app, &folder_path)?;

    let mut path = PathBuf::from(&folder_path);
    std::fs::create_dir_all(&path).map_err(|e| format!("创建文件夹失败: {}", e))?;
    let csv_name = file_name.replace(".xlsx", ".csv").replace(".xls", ".csv");
    path.push(&csv_name);

    let header_line = headers.join(",");
    std::fs::write(&path, format!("{}\n", header_line))
        .map_err(|e| format!("创建文件失败: {}", e))?;

    Ok(json!({
        "success": true,
        "filePath": path.to_string_lossy().to_string(),
    }))
}

/// 编辑 Excel 单元格（当前基于 CSV 行替换演示）
#[tauri::command]
pub async fn edit_excel_cell(
    app: AppHandle,
    file_path: String,
    _sheet: String,
    _cell: String,
    value: String,
) -> Result<serde_json::Value, String> {
    validate_path_in_user_space(&app, &file_path)?;

    let path = PathBuf::from(&file_path);
    let content = if path.exists() {
        std::fs::read_to_string(&path).unwrap_or_default()
    } else {
        String::new()
    };

    let mut lines: Vec<String> = content.lines().map(|s| s.to_string()).collect();
    if lines.is_empty() {
        lines.push("value".to_string());
    }
    lines.push(value);
    std::fs::write(&path, lines.join("\n"))
        .map_err(|e| format!("写入文件失败: {}", e))?;

    Ok(json!({ "success": true }))
}

fn emit_stage(app: &AppHandle, stage: &str, message: &str, done: bool) {
    let _ = app.emit(
        "file-operation-progress",
        json!({
            "stage": stage,
            "message": message,
            "done": done,
        }),
    );
}

fn truncate(s: &str, max_len: usize) -> String {
    if s.chars().count() <= max_len {
        s.to_string()
    } else {
        format!("{}...", s.chars().take(max_len).collect::<String>())
    }
}
