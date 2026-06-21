//! SQLite 数据库初始化与连接管理
//!
//! 数据库文件位置：{app_data_dir}/ai-work-companion.db
//! 使用 sqlx 异步 SQLite，应用启动时自动建表。

use std::path::PathBuf;

use sqlx::{sqlite::SqlitePoolOptions, SqlitePool};

/// 校验 SQL 标识符：仅允许字母、数字和下划线，且不以数字开头
fn is_valid_identifier(s: &str) -> bool {
    if s.is_empty() {
        return false;
    }
    let mut chars = s.chars();
    let first = chars.next().unwrap();
    if !first.is_ascii_alphabetic() && first != '_' {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// 校验列定义字符串，禁止分号以避免 SQL 注入
fn is_valid_column_def(s: &str) -> bool {
    !s.contains(';')
}

/// 全局数据库连接池（应用生命周期内单例）
static DB_POOL: parking_lot::Mutex<Option<SqlitePool>> = parking_lot::const_mutex(None);

/// 获取数据库目录
fn db_dir() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("ai-work-companion");
    std::fs::create_dir_all(&dir).ok();
    dir
}

/// 获取数据库文件路径
pub fn db_path() -> PathBuf {
    db_dir().join("ai-work-companion.db")
}

/// 初始化数据库连接池并建表
pub async fn init_db() -> Result<SqlitePool, String> {
    let db_url = format!("sqlite://{}?mode=rwc", db_path().display());
    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .map_err(|e| format!("连接数据库失败: {}", e))?;

    // 建表迁移
    migrate(&pool).await?;

    // 存入全局
    {
        let mut guard = DB_POOL.lock();
        *guard = Some(pool.clone());
    }

    Ok(pool)
}

/// 获取全局连接池（Command 中使用）
pub fn pool() -> Result<SqlitePool, String> {
    let guard = DB_POOL.lock();
    guard
        .clone()
        .ok_or_else(|| "数据库未初始化".to_string())
}

/// 建表迁移脚本
async fn migrate(pool: &SqlitePool) -> Result<(), String> {
    // tasks 表
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            priority TEXT NOT NULL DEFAULT 'medium',
            project_id TEXT,
            tags TEXT NOT NULL DEFAULT '[]',
            bound_files TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL,
            completed_at TEXT,
            due_date TEXT,
            deferred_count INTEGER NOT NULL DEFAULT 0,
            date TEXT NOT NULL
        )
        "#,
    )
    .execute(pool)
    .await
    .map_err(|e| format!("建表 tasks 失败: {}", e))?;

    // conversations 表
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT '新对话',
            messages TEXT NOT NULL DEFAULT '[]',
            context_task_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        "#,
    )
    .execute(pool)
    .await
    .map_err(|e| format!("建表 conversations 失败: {}", e))?;

    // settings 表（单行设计，id 固定为 'default'）
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS settings (
            id TEXT PRIMARY KEY DEFAULT 'default',
            api_configs TEXT NOT NULL DEFAULT '[]',
            active_model_id TEXT,
            notifications TEXT NOT NULL DEFAULT '{"popup":true,"sound":false,"autoStart":false}',
            theme TEXT NOT NULL DEFAULT 'system',
            enc_key TEXT
        )
        "#,
    )
    .execute(pool)
    .await
    .map_err(|e| format!("建表 settings 失败: {}", e))?;

    // 索引：按日期查询任务
    sqlx::query("CREATE INDEX IF NOT EXISTS idx_tasks_date ON tasks(date)")
        .execute(pool)
        .await
        .map_err(|e| format!("创建索引失败: {}", e))?;

    // projects 表
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            color TEXT
        )
        "#,
    )
    .execute(pool)
    .await
    .map_err(|e| format!("建表 projects 失败: {}", e))?;

    // 索引：按状态查询任务
    sqlx::query("CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)")
        .execute(pool)
        .await
        .map_err(|e| format!("创建索引失败: {}", e))?;

    // 索引：按项目查询任务
    sqlx::query("CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id)")
        .execute(pool)
        .await
        .map_err(|e| format!("创建索引失败: {}", e))?;

    // 迁移：新增规划与统计字段
    add_column_if_missing(pool, "tasks", "planned_date", "TEXT").await?;
    add_column_if_missing(pool, "tasks", "source", "TEXT NOT NULL DEFAULT 'manual'").await?;
    add_column_if_missing(pool, "tasks", "estimated_minutes", "INTEGER NOT NULL DEFAULT 0").await?;

    Ok(())
}

async fn add_column_if_missing(
    pool: &SqlitePool,
    table: &str,
    column: &str,
    def: &str,
) -> Result<(), String> {
    if !is_valid_identifier(table) {
        return Err(format!("非法表名: {}", table));
    }
    if !is_valid_identifier(column) {
        return Err(format!("非法列名: {}", column));
    }
    if !is_valid_column_def(def) {
        return Err(format!("非法列定义: {}", def));
    }

    let rows = sqlx::query(
        "SELECT name FROM pragma_table_info(?) WHERE name = ?",
    )
    .bind(table)
    .bind(column)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("查询 {} 表结构失败: {}", table, e))?;

    if !rows.is_empty() {
        return Ok(());
    }

    let sql = format!("ALTER TABLE {} ADD COLUMN {} {}", table, column, def);
    sqlx::query(&sql)
        .execute(pool)
        .await
        .map_err(|e| format!("为 {} 添加列 {} 失败: {}", table, column, e))?;
    Ok(())
}
