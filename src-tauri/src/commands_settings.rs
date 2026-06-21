//! 设置相关 Tauri Command（SQLite 版本 + API 密钥加密）
//!
//! 对齐前端 lib/tauri-commands.ts：
//! - get_settings / save_settings / save_api_config / delete_api_config
//! - set_active_model / test_connection / get_notifications / save_notifications
//!
//! API 密钥使用 AES-256-GCM 加密后存储，读取时自动解密。

use sqlx::Row;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;

use crate::crypto;
use crate::db;
use crate::models::{AppSettings, ConnectionTestResult, ModelConfig, NotificationPreferences};
use crate::state::AppState;

/// 从数据库读取设置行，构造 AppSettings（自动解密 API 密钥）
pub(crate) async fn load_settings_from_db() -> Result<AppSettings, String> {
    let pool = db::pool()?;
    let row = sqlx::query("SELECT * FROM settings WHERE id = 'default'")
        .fetch_optional(&pool)
        .await
        .map_err(|e| format!("查询设置失败: {}", e))?;

    match row {
        Some(row) => {
            let api_configs_json: String = row.get("api_configs");
            let mut configs: Vec<ModelConfig> =
                serde_json::from_str(&api_configs_json).unwrap_or_default();

            // 解密每个配置的 API Key；失败时不能静默跳过，否则会向 API 发送密文导致 401
            for config in configs.iter_mut() {
                if crypto::is_encrypted(&config.api_key) {
                    match crypto::decrypt(&config.api_key) {
                        Ok(decrypted) => config.api_key = decrypted,
                        Err(e) => {
                            return Err(format!(
                                "模型「{}」的 API Key 解密失败（{}）。可能是系统环境变化导致加密密钥改变，请重新在设置中填写 API Key。",
                                config.label, e
                            ));
                        }
                    }
                }
            }

            let notifications_json: String = row.get("notifications");
            let notifications: NotificationPreferences =
                serde_json::from_str(&notifications_json).unwrap_or_default();

            Ok(AppSettings {
                api_configs: configs,
                active_model_id: row.get("active_model_id"),
                notifications,
                theme: row.get("theme"),
            })
        }
        None => Ok(AppSettings::default()),
    }
}

/// 将 AppSettings 写入数据库（加密 API 密钥）
async fn save_settings_to_db(settings: &AppSettings) -> Result<(), String> {
    let pool = db::pool()?;

    // 加密每个配置的 API Key
    let encrypted_configs: Vec<ModelConfig> = settings
        .api_configs
        .iter()
        .map(|c| {
            let mut cloned = c.clone();
            if !crypto::is_encrypted(&cloned.api_key) && !cloned.api_key.is_empty() {
                if let Ok(encrypted) = crypto::encrypt(&cloned.api_key) {
                    cloned.api_key = encrypted;
                }
            }
            cloned
        })
        .collect();

    let api_configs_json = serde_json::to_string(&encrypted_configs).map_err(|e| e.to_string())?;
    let notifications_json = serde_json::to_string(&settings.notifications).map_err(|e| e.to_string())?;

    // UPSERT
    sqlx::query(
        r#"INSERT INTO settings (id, api_configs, active_model_id, notifications, theme)
           VALUES ('default', ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
               api_configs=excluded.api_configs,
               active_model_id=excluded.active_model_id,
               notifications=excluded.notifications,
               theme=excluded.theme"#,
    )
    .bind(&api_configs_json)
    .bind(&settings.active_model_id)
    .bind(&notifications_json)
    .bind(&settings.theme)
    .execute(&pool)
    .await
    .map_err(|e| format!("保存设置失败: {}", e))?;

    Ok(())
}

/// 获取应用设置
#[tauri::command]
pub async fn get_settings() -> Result<AppSettings, String> {
    load_settings_from_db().await
}

/// 保存完整设置
#[tauri::command]
pub async fn save_settings(settings: AppSettings, state: State<'_, AppState>) -> Result<(), String> {
    save_settings_to_db(&settings).await?;
    state.emit_settings_changed();
    Ok(())
}

/// 保存单个 API 配置（新增或更新）
#[tauri::command]
pub async fn save_api_config(config: ModelConfig, state: State<'_, AppState>) -> Result<AppSettings, String> {
    let mut settings = load_settings_from_db().await?;
    if let Some(existing) = settings.api_configs.iter_mut().find(|c| c.id == config.id) {
        *existing = config;
    } else {
        settings.api_configs.push(config);
    }
    save_settings_to_db(&settings).await?;
    state.emit_settings_changed();
    Ok(settings)
}

/// 删除 API 配置
#[tauri::command]
pub async fn delete_api_config(id: String, state: State<'_, AppState>) -> Result<AppSettings, String> {
    let mut settings = load_settings_from_db().await?;
    settings.api_configs.retain(|c| c.id != id);
    if settings.active_model_id.as_deref() == Some(id.as_str()) {
        settings.active_model_id = None;
    }
    save_settings_to_db(&settings).await?;
    state.emit_settings_changed();
    Ok(settings)
}

/// 设置当前启用的模型
#[tauri::command]
pub async fn set_active_model(id: String, state: State<'_, AppState>) -> Result<AppSettings, String> {
    let mut settings = load_settings_from_db().await?;
    settings.active_model_id = Some(id);
    save_settings_to_db(&settings).await?;
    state.emit_settings_changed();
    Ok(settings)
}

/// 测试 API 连接
///
/// 向 /models 发起真实请求验证 API Key 和 Base URL 是否可用。
#[tauri::command]
pub async fn test_connection(config: ModelConfig) -> Result<ConnectionTestResult, String> {
    let api_key = config.api_key.trim();
    if api_key.is_empty() {
        return Ok(ConnectionTestResult {
            success: false,
            message: "API Key 不能为空".to_string(),
        });
    }
    if crypto::is_encrypted(api_key) {
        return Ok(ConnectionTestResult {
            success: false,
            message: "API Key 似乎仍处于加密状态，请重新在设置中填写。".to_string(),
        });
    }
    if config.model.trim().is_empty() {
        return Ok(ConnectionTestResult {
            success: false,
            message: "模型名称不能为空".to_string(),
        });
    }

    let base = config
        .base_url
        .as_deref()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| match config.provider {
            crate::models::ModelProvider::Deepseek => "https://api.deepseek.com".to_string(),
            crate::models::ModelProvider::Openai => "https://api.openai.com/v1".to_string(),
            _ => "https://api.openai.com/v1".to_string(),
        });
    let url = format!("{}/models", base);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {}", e))?;

    match client.get(&url).bearer_auth(api_key).send().await {
        Ok(resp) if resp.status().is_success() => Ok(ConnectionTestResult {
            success: true,
            message: format!("连接成功（{} / {}）", config.label, config.model),
        }),
        Ok(resp) => {
            let text = resp.text().await.unwrap_or_else(|_| "无法读取错误响应".to_string());
            Ok(ConnectionTestResult {
                success: false,
                message: format!("连接失败: {}", text),
            })
        }
        Err(e) => Ok(ConnectionTestResult {
            success: false,
            message: format!("请求异常: {}", e),
        }),
    }
}

/// 获取通知偏好
#[tauri::command]
pub async fn get_notifications() -> Result<NotificationPreferences, String> {
    let settings = load_settings_from_db().await?;
    Ok(settings.notifications)
}

/// 保存通知偏好
#[tauri::command]
pub async fn save_notifications(
    notifications: NotificationPreferences,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut settings = load_settings_from_db().await?;
    settings.notifications = notifications;
    save_settings_to_db(&settings).await?;
    state.emit_settings_changed();
    Ok(())
}

/// 启用开机自启动
#[tauri::command]
pub fn enable_autostart(app: AppHandle) -> Result<(), String> {
    app.autolaunch().enable().map_err(|e| e.to_string())
}

/// 禁用开机自启动
#[tauri::command]
pub fn disable_autostart(app: AppHandle) -> Result<(), String> {
    app.autolaunch().disable().map_err(|e| e.to_string())
}

/// 查询开机自启动是否已启用
#[tauri::command]
pub fn is_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}
