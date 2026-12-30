pub mod api;
pub mod auth;
pub mod models;
pub mod notifier;
pub mod platform;
pub mod route;
pub mod scheduler;
pub mod storage;

use crate::models::{
    academic_year_options, now_iso, AppConfig, AppSnapshot, AuthMetadata, AuthStatus,
    ConnectionStatus, GradesCache, LogEntry, NotificationRecord, QueryOutcome, SchedulerStatus,
    SyncAllOutcome,
};
use crate::storage::{write_atomic_text_with_bom, AppPaths};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Theme, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tokio::sync::{Mutex, RwLock};

fn resolve_tauri_theme(theme: &str) -> Option<Theme> {
    match theme {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    }
}

#[derive(Clone)]
pub struct AppState {
    pub paths: AppPaths,
    pub config: Arc<RwLock<AppConfig>>,
    pub connection: Arc<RwLock<ConnectionStatus>>,
    pub auth_status: Arc<RwLock<AuthStatus>>,
    pub auth_metadata: Arc<RwLock<AuthMetadata>>,
    pub route_cookies: Arc<RwLock<HashMap<String, String>>>,
    pub route_changed_pending: Arc<AtomicBool>,
    pub grades_cache: Arc<RwLock<GradesCache>>,
    pub scheduler: Arc<RwLock<SchedulerStatus>>,
    pub notifications: Arc<RwLock<Vec<NotificationRecord>>>,
    pub logs: Arc<RwLock<Vec<LogEntry>>>,
    pub query_running: Arc<AtomicBool>,
    pub quitting: Arc<AtomicBool>,
    pub tray_hint_shown: Arc<AtomicBool>,
    pub login_mutex: Arc<Mutex<()>>,
    pub route_mutex: Arc<Mutex<()>>,
    pub tray_timer_item: Arc<Mutex<Option<MenuItem<tauri::Wry>>>>,
}

impl AppState {
    pub async fn push_log(&self, level: &str, message: impl Into<String>) {
        let entry = LogEntry {
            time: now_iso(),
            level: level.to_string(),
            message: message.into(),
        };
        self.paths.append_log_line(&entry);
        let mut guard = self.logs.write().await;
        guard.push(entry);
        if guard.len() > 300 {
            let excess = guard.len() - 300;
            guard.drain(0..excess);
        }
    }

    pub async fn push_notifications(&self, records: Vec<NotificationRecord>) {
        if records.is_empty() {
            return;
        }
        let mut guard = self.notifications.write().await;
        for r in records {
            guard.push(r);
        }
        if guard.len() > 100 {
            let excess = guard.len() - 100;
            guard.drain(0..excess);
        }
        let _ = self.paths.save_notifications(&guard);
    }

    pub async fn snapshot(&self) -> AppSnapshot {
        AppSnapshot {
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            storage: self.paths.storage_info(),
            config: self.config.read().await.clone(),
            academic_years: academic_year_options(),
            connection: self.connection.read().await.clone(),
            auth: self.auth_status.read().await.clone(),
            scheduler: self.scheduler.read().await.clone(),
            grades_cache: self.grades_cache.read().await.clone(),
            notifications: self.notifications.read().await.clone(),
            logs: self.logs.read().await.clone(),
        }
    }

    pub async fn emit_snapshot(&self, app: &AppHandle) {
        let snap = self.snapshot().await;
        let _ = app.emit("state-changed", snap);
    }
}

pub async fn update_tray_state(app: &AppHandle, state: &AppState) {
    let active = state.scheduler.read().await.active;
    if let Some(item) = state.tray_timer_item.lock().await.as_ref() {
        let _ = item.set_text(if active {
            "暂停定时查询"
        } else {
            "开始定时查询"
        });
    }
    if let Some(tray) = app.tray_by_id("main-tray") {
        let tip = if active {
            "SCUT 成绩助手 · 定时监控运行中"
        } else {
            "SCUT 成绩助手"
        };
        let _ = tray.set_tooltip(Some(tip));
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn quit_application(app: &AppHandle, state: &AppState) {
    state.quitting.store(true, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window(auth::AUTH_LOGIN_LABEL) {
        let _ = w.close();
    }
    if let Some(w) = app.get_webview_window(auth::AUTH_SILENT_LABEL) {
        let _ = w.close();
    }
    app.exit(0);
}

#[tauri::command]
async fn get_snapshot(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    Ok(state.snapshot().await)
}

#[tauri::command]
async fn save_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<AppSnapshot, String> {
    config.validate()?;
    let prev = state.config.read().await.clone();

    if prev.auto_start != config.auto_start {
        platform::set_auto_start(config.auto_start)?;
    }

    state.paths.save_config(&config)?;
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.set_theme(resolve_tauri_theme(&config.theme));
    }
    *state.config.write().await = config.clone();

    if prev.interval_minutes != config.interval_minutes {
        scheduler::reschedule_if_active(&app, &state).await;
    }

    if prev.route_preference != config.route_preference {
        let app_clone = app.clone();
        let state_clone = state.inner().clone();
        tauri::async_runtime::spawn(async move {
            let _ = auth::redetect_route(&app_clone, &state_clone).await;
        });
    }

    let snap = state.snapshot().await;
    let _ = app.emit("state-changed", snap.clone());
    Ok(snap)
}

#[tauri::command]
async fn redetect_network(app: AppHandle, state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let _ = auth::redetect_route(&app, &state).await;
    let _ = auth::silent_session_check(&app, &state).await;
    Ok(state.snapshot().await)
}

#[tauri::command]
async fn start_login(
    app: AppHandle,
    state: State<'_, AppState>,
    switch_account: bool,
) -> Result<AppSnapshot, String> {
    let (_route, _cookie, scores) = auth::open_login_window_and_wait(&app, &state, switch_account)
        .await
        .map_err(|e| e.to_string())?;
    let cfg = state.config.read().await.clone();
    scheduler::store_semester_scores(&app, &state, &cfg.xnm, &cfg.xqm, scores, true).await;
    Ok(state.snapshot().await)
}

#[tauri::command]
async fn logout(app: AppHandle, state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    auth::logout(&app, &state).await?;
    Ok(state.snapshot().await)
}

#[tauri::command]
async fn query_now(
    app: AppHandle,
    state: State<'_, AppState>,
    xnm: Option<String>,
    xqm: Option<String>,
) -> Result<QueryOutcome, String> {
    scheduler::query_semester(&app, &state, xnm, xqm, true, false).await
}

#[tauri::command]
async fn sync_all_semesters(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncAllOutcome, String> {
    scheduler::sync_all_semesters(&app, &state).await
}

#[tauri::command]
async fn toggle_scheduler(app: AppHandle, state: State<'_, AppState>) -> Result<bool, String> {
    scheduler::toggle_scheduler(&app, &state).await
}

#[tauri::command]
async fn test_notification(
    app: AppHandle,
    state: State<'_, AppState>,
    channel: String,
    draft_config: Option<AppConfig>,
) -> Result<NotificationRecord, String> {
    let cfg = match draft_config {
        Some(c) => c,
        None => state.config.read().await.clone(),
    };
    let record = notifier::send_channel_test(&cfg, &channel).await;
    state
        .push_log(
            if record.ok { "success" } else { "error" },
            format!("测试 {}：{}", record.channel, record.message),
        )
        .await;
    state.push_notifications(vec![record.clone()]).await;
    state.emit_snapshot(&app).await;
    Ok(record)
}

#[tauri::command]
async fn clear_logs(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.logs.write().await.clear();
    state.emit_snapshot(&app).await;
    Ok(())
}

#[tauri::command]
async fn clear_notifications(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.notifications.write().await.clear();
    let _ = state.paths.save_notifications(&[]);
    state.emit_snapshot(&app).await;
    Ok(())
}

#[tauri::command]
async fn save_export_file(target_path: String, content: String) -> Result<(), String> {
    write_atomic_text_with_bom(Path::new(&target_path), &content)
}

#[tauri::command]
async fn open_data_folder(state: State<'_, AppState>) -> Result<(), String> {
    fs::create_dir_all(&state.paths.base_dir).map_err(|e| format!("无法创建数据目录：{e}"))?;
    Command::new("explorer.exe")
        .arg(&state.paths.base_dir)
        .spawn()
        .map_err(|e| format!("打开数据目录失败：{e}"))?;
    Ok(())
}

#[tauri::command]
async fn open_external_help(url: String) -> Result<(), String> {
    let allowed = [
        "https://www.pushplus.plus/push1.html",
        "https://bark.day.app/",
        "https://github.com/Finb/Bark",
    ];
    if !allowed.iter().any(|u| *u == url) {
        return Err("不在允许打开的帮助链接白名单内".to_string());
    }
    Command::new("explorer.exe")
        .arg(&url)
        .spawn()
        .map_err(|e| format!("打开帮助网页失败：{e}"))?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let paths = AppPaths::resolve();
    let log_paths_for_panic = paths.clone();
    std::panic::set_hook(Box::new(move |info| {
        log_paths_for_panic.append_log_line(&LogEntry {
            time: now_iso(),
            level: "error".to_string(),
            message: format!("内部异常：{info}"),
        });
    }));
    let mut config = paths.load_config();
    // Sync auto_start with actual Windows Registry state
    config.auto_start = platform::is_auto_start_enabled();
    let _ = fs::create_dir_all(&paths.webview_data_dir);

    let initial_theme = resolve_tauri_theme(&config.theme);
    let initial_visible = !config.start_minimized;
    let initial_auth_meta = paths.load_auth_metadata();
    let initial_grades = paths.load_grades_cache();
    let initial_notifications = paths.load_notifications();

    let mut boot_logs = vec![LogEntry {
        time: now_iso(),
        level: "info".to_string(),
        message: "SCUT 成绩助手已启动".to_string(),
    }];
    if paths.migrated_from_legacy {
        boot_logs.push(LogEntry {
            time: now_iso(),
            level: "success".to_string(),
            message: "已自动兼容导入旧版 SCUTScoreChecker 配置与成绩历史".to_string(),
        });
    }

    let app_state = AppState {
        paths: paths.clone(),
        config: Arc::new(RwLock::new(config)),
        connection: Arc::new(RwLock::new(ConnectionStatus::default())),
        auth_status: Arc::new(RwLock::new(AuthStatus::unknown())),
        auth_metadata: Arc::new(RwLock::new(initial_auth_meta)),
        route_cookies: Arc::new(RwLock::new(HashMap::new())),
        route_changed_pending: Arc::new(AtomicBool::new(false)),
        grades_cache: Arc::new(RwLock::new(initial_grades)),
        scheduler: Arc::new(RwLock::new(SchedulerStatus::default())),
        notifications: Arc::new(RwLock::new(initial_notifications)),
        logs: Arc::new(RwLock::new(boot_logs)),
        query_running: Arc::new(AtomicBool::new(false)),
        quitting: Arc::new(AtomicBool::new(false)),
        tray_hint_shown: Arc::new(AtomicBool::new(false)),
        login_mutex: Arc::new(Mutex::new(())),
        route_mutex: Arc::new(Mutex::new(())),
        tray_timer_item: Arc::new(Mutex::new(None)),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(app_state.clone())
        .setup(move |app| {
            let main_win = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title("SCUT 成绩助手")
            .inner_size(1260.0, 810.0)
            .min_inner_size(960.0, 640.0)
            .center()
            .visible(initial_visible)
            .theme(initial_theme)
            .data_directory(paths.webview_data_dir.clone())
            .build()?;

            // Build Windows System Tray
            let open_i = MenuItem::with_id(app, "tray-open", "打开主窗口", true, None::<&str>)?;
            let query_i =
                MenuItem::with_id(app, "tray-query", "立即查询当前学期", true, None::<&str>)?;
            let timer_i =
                MenuItem::with_id(app, "tray-timer", "开始定时查询", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_i = MenuItem::with_id(app, "tray-quit", "退出 SCUT 成绩助手", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&open_i, &query_i, &timer_i, &sep, &quit_i])?;

            {
                let slot = app_state.tray_timer_item.clone();
                let timer_clone = timer_i.clone();
                tauri::async_runtime::block_on(async move {
                    *slot.lock().await = Some(timer_clone);
                });
            }

            let state_for_menu = app_state.clone();
            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&tray_menu)
                .tooltip("SCUT 成绩助手")
                .show_menu_on_left_click(false)
                .on_menu_event(move |app_handle, event| {
                    let st = state_for_menu.clone();
                    match event.id.as_ref() {
                        "tray-open" => show_main_window(app_handle),
                        "tray-query" => {
                            let h = app_handle.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = scheduler::query_semester(&h, &st, None, None, false, false)
                                    .await;
                            });
                        }
                        "tray-timer" => {
                            let h = app_handle.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = scheduler::toggle_scheduler(&h, &st).await;
                            });
                        }
                        "tray-quit" => quit_application(app_handle, &st),
                        _ => {}
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _tray = tray_builder.build(app)?;

            // Close-to-tray behavior
            let app_handle_close = app.handle().clone();
            let state_close = app_state.clone();
            main_win.on_window_event(move |event| match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if state_close.quitting.load(Ordering::SeqCst) {
                        return;
                    }
                    let should_hide = tauri::async_runtime::block_on(async {
                        state_close.config.read().await.close_to_tray
                    });
                    if should_hide {
                        api.prevent_close();
                        if let Some(w) = app_handle_close.get_webview_window("main") {
                            let _ = w.hide();
                        }
                        if !state_close.tray_hint_shown.swap(true, Ordering::SeqCst) {
                            let _ = platform::show_desktop_notification(
                                "SCUT 成绩助手",
                                "已最小化到系统托盘，点击托盘图标可随时恢复窗口。",
                            );
                        }
                    } else {
                        quit_application(&app_handle_close, &state_close);
                    }
                }
                WindowEvent::Destroyed => {
                    if let Some(w) = app_handle_close.get_webview_window(auth::AUTH_LOGIN_LABEL) {
                        let _ = w.close();
                    }
                    if let Some(w) = app_handle_close.get_webview_window(auth::AUTH_SILENT_LABEL) {
                        let _ = w.close();
                    }
                }
                _ => {}
            });

            // Start background scheduler loop + initial route/session check
            scheduler::spawn_background_ticker(app.handle().clone(), app_state.clone());

            let boot_app = app.handle().clone();
            let boot_state = app_state.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                let _ = auth::silent_session_check(&boot_app, &boot_state).await;
            });

            if initial_visible {
                let _ = main_win.set_focus();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_snapshot,
            save_config,
            redetect_network,
            start_login,
            logout,
            query_now,
            sync_all_semesters,
            toggle_scheduler,
            test_notification,
            clear_logs,
            clear_notifications,
            save_export_file,
            open_data_folder,
            open_external_help
        ])
        .run(tauri::generate_context!())
        .expect("启动 SCUT 成绩助手失败");
}
