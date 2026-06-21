//! AI工作伴侣 - Tauri 后端入口（库形式）
//!
//! Tauri 2.0 推荐使用 lib + bin 结构，便于移动端复用。

mod ai;
mod commands_ai_file;
mod commands_chat;
mod commands_report;
mod commands_settings;
mod commands_task;
mod crypto;
mod db;
mod models;
mod state;
mod tools;

use state::AppState;
use tauri::Manager;
use tauri_plugin_autostart::ManagerExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None::<Vec<&str>>,
        ))
        .setup(|app| {
            // 初始化全局状态
            let state = AppState::new(app.handle().clone());
            app.manage(state);

            let app_handle = app.handle().clone();
            // 异步初始化数据库与自启动状态
            tauri::async_runtime::block_on(async move {
                if let Err(e) = db::init_db().await {
                    eprintln!("数据库初始化失败: {}", e);
                }
                // 根据设置初始化开机自启动
                if let Ok(settings) = commands_settings::load_settings_from_db().await {
                    if settings.notifications.auto_start {
                        let _ = app_handle.autolaunch().enable();
                    } else {
                        let _ = app_handle.autolaunch().disable();
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // 任务
            commands_task::get_tasks,
            commands_task::get_all_tasks,
            commands_task::create_task,
            commands_task::update_task,
            commands_task::complete_task,
            commands_task::delete_task,
            commands_task::defer_tasks,
            commands_task::check_overdue_tasks,
            // 文件
            commands_task::bind_file,
            commands_task::bind_folder,
            commands_task::unbind_file,
            commands_task::get_bound_files,
            commands_task::read_file_content,
            commands_task::read_multiple_files,
            commands_task::write_file_content,
            commands_task::create_folder,
            commands_task::analyze_file_intent,
            // AI 文件助手
            commands_ai_file::select_working_folder,
            commands_ai_file::execute_ai_file_task,
            commands_ai_file::preview_file_changes,
            commands_ai_file::apply_file_operations,
            // 每日规划与周报月报
            commands_report::generate_daily_plan,
            commands_report::get_report_stats,
            commands_report::generate_ai_comment,
            commands_report::execute_file_operation,
            commands_report::create_excel_file,
            commands_report::edit_excel_cell,
            // 项目
            commands_task::create_project,
            commands_task::update_project,
            commands_task::delete_project,
            commands_task::get_projects,
            // 数据导出/导入
            commands_task::export_data,
            commands_task::import_data,
            // AI 对话
            commands_chat::chat_stream,
            commands_chat::stop_chat,
            commands_chat::approve_tool_call,
            commands_chat::reject_tool_call,
            commands_chat::get_conversations,
            commands_chat::save_conversations,
            commands_chat::delete_conversation,
            // 设置
            commands_settings::get_settings,
            commands_settings::save_settings,
            commands_settings::save_api_config,
            commands_settings::delete_api_config,
            commands_settings::set_active_model,
            commands_settings::test_connection,
            commands_settings::get_notifications,
            commands_settings::save_notifications,
            commands_settings::enable_autostart,
            commands_settings::disable_autostart,
            commands_settings::is_autostart_enabled,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
