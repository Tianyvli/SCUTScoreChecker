use crate::api::{build_http_client, fetch_scores_http, is_grade_page_url, looks_like_login, ApiError};
use crate::models::{
    now_iso, AuthStatus, ConnectionMode, RouteEndpoints, ScoreItem, WEBVPN,
};
use crate::notifier;
use crate::route::{detect_route, evaluate_require_login, mark_route_valid};
use crate::AppState;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const AUTH_LOGIN_LABEL: &str = "auth-login";
pub const AUTH_SILENT_LABEL: &str = "auth-silent";

#[derive(Debug)]
pub enum AuthFlowError {
    NetworkUnavailable(String),
    AuthRequired(String),
    Cancelled(String),
    Other(String),
}

impl std::fmt::Display for AuthFlowError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AuthFlowError::NetworkUnavailable(m) => write!(f, "{m}"),
            AuthFlowError::AuthRequired(m) => write!(f, "{m}"),
            AuthFlowError::Cancelled(m) => write!(f, "{m}"),
            AuthFlowError::Other(m) => write!(f, "{m}"),
        }
    }
}

pub fn extract_cookie_header(window: &WebviewWindow, route: &RouteEndpoints) -> String {
    let mut map: BTreeMap<String, String> = BTreeMap::new();
    let mut urls: Vec<&str> = Vec::new();
    if route.mode == ConnectionMode::WebVpn {
        urls.push(route.login_url);
    }
    urls.push(route.grade_page_url);
    urls.push(route.grade_query_url);

    for raw in urls {
        if let Ok(parsed) = Url::parse(raw) {
            if let Ok(cookies) = window.cookies_for_url(parsed) {
                for c in cookies {
                    if !c.value().is_empty() {
                        map.insert(c.name().to_string(), c.value().to_string());
                    }
                }
            }
        }
    }

    map.into_iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; ")
}

pub fn has_webvpn_key(window: &WebviewWindow) -> bool {
    let Ok(parsed) = Url::parse(WEBVPN.login_url) else {
        return false;
    };
    let Ok(cookies) = window.cookies_for_url(parsed) else {
        return false;
    };
    cookies
        .iter()
        .any(|c| c.name() == "_webvpn_key" && !c.value().is_empty())
}

pub async fn redetect_route(app: &AppHandle, state: &AppState) -> Option<RouteEndpoints> {
    let _guard = state.route_mutex.lock().await;
    let preference = state.config.read().await.route_preference.clone();

    {
        let mut conn = state.connection.write().await;
        conn.detecting = true;
        conn.message = "正在检测网络环境...".to_string();
    }
    state.emit_snapshot(app).await;

    let (conn_status, route_opt) = detect_route(&preference).await;
    *state.connection.write().await = conn_status.clone();

    if let Some(route) = &route_opt {
        let mut meta = state.auth_metadata.write().await;
        let changed = !meta.last_mode.is_empty() && meta.last_mode != route.key;
        state.route_changed_pending.store(changed, Ordering::SeqCst);
        meta.last_mode = route.key.to_string();
        let _ = state.paths.save_auth_metadata(&meta);
        state
            .push_log("info", format!("网络探测完成：{}", conn_status.message))
            .await;
    } else {
        state.route_changed_pending.store(false, Ordering::SeqCst);
        *state.auth_status.write().await = AuthStatus {
            logged_in: false,
            state: "error".to_string(),
            message: conn_status.message.clone(),
            route_mode: ConnectionMode::Unavailable,
            route_label: conn_status.label.clone(),
            checked_at: Some(now_iso()),
        };
        state
            .push_log("warn", format!("网络探测失败：{}", conn_status.message))
            .await;
    }

    state.emit_snapshot(app).await;
    route_opt
}

async fn mark_valid(app: &AppHandle, state: &AppState, route: &RouteEndpoints, cookie: String) {
    state
        .route_cookies
        .write()
        .await
        .insert(route.key.to_string(), cookie);
    {
        let mut meta = state.auth_metadata.write().await;
        mark_route_valid(meta.for_mode_mut(route.mode));
        meta.last_mode = route.key.to_string();
        let _ = state.paths.save_auth_metadata(&meta);
    }
    state.route_changed_pending.store(false, Ordering::SeqCst);
    *state.auth_status.write().await = AuthStatus {
        logged_in: true,
        state: "ready".to_string(),
        message: format!("{} · 已登录", route.label),
        route_mode: route.mode,
        route_label: route.label.to_string(),
        checked_at: Some(now_iso()),
    };
    state.emit_snapshot(app).await;
}

async fn mark_auth_required(
    app: &AppHandle,
    state: &AppState,
    route: &RouteEndpoints,
    send_alert: bool,
) -> String {
    state.route_cookies.write().await.remove(route.key);
    let route_changed = state.route_changed_pending.swap(false, Ordering::SeqCst);

    let decision = {
        let mut meta = state.auth_metadata.write().await;
        let d = evaluate_require_login(meta.for_mode_mut(route.mode), route, route_changed);
        let _ = state.paths.save_auth_metadata(&meta);
        d
    };

    *state.auth_status.write().await = AuthStatus {
        logged_in: false,
        state: decision.state.clone(),
        message: decision.message.clone(),
        route_mode: route.mode,
        route_label: route.label.to_string(),
        checked_at: Some(now_iso()),
    };
    state.push_log("warn", decision.message.clone()).await;

    if send_alert {
        if let Some(plan) = decision.notification {
            let cfg = state.config.read().await.clone();
            let records = notifier::dispatch_auth_alert(&cfg, &plan.title, &plan.message).await;
            state.push_notifications(records).await;
        }
    }

    state.emit_snapshot(app).await;
    decision.message
}

async fn try_silent_warmup(
    app: &AppHandle,
    state: &AppState,
    client: &reqwest::Client,
    route: &RouteEndpoints,
    xnm: &str,
    xqm: &str,
    show_count: u32,
) -> Result<(String, Vec<ScoreItem>), String> {
    if route.mode == ConnectionMode::WebVpn {
        if let Some(main_win) = app.get_webview_window("main") {
            if !has_webvpn_key(&main_win) {
                return Err("WebVPN 尚未登录".to_string());
            }
        }
    }

    let parsed = Url::parse(route.grade_page_url).map_err(|e| format!("无效教务地址：{e}"))?;
    if let Some(old) = app.get_webview_window(AUTH_SILENT_LABEL) {
        let _ = old.close();
        tokio::time::sleep(Duration::from_millis(120)).await;
    }

    let silent_win =
        WebviewWindowBuilder::new(app, AUTH_SILENT_LABEL, WebviewUrl::External(parsed))
            .title("静默会话续期")
            .inner_size(900.0, 640.0)
            .visible(false)
            .skip_taskbar(true)
            .data_directory(state.paths.webview_data_dir.clone())
            .build()
            .map_err(|e| format!("静默续期窗口创建失败：{e}"))?;

    let deadline = Instant::now() + Duration::from_secs(8);
    let started = Instant::now();
    let mut last_cookie = String::new();
    let mut result: Result<(String, Vec<ScoreItem>), String> = Err("需要手动登录".to_string());

    while Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(450)).await;
        let current = silent_win
            .url()
            .map(|u| u.to_string())
            .unwrap_or_default();

        if is_grade_page_url(&current, route) {
            let cookie = extract_cookie_header(&silent_win, route);
            if !cookie.is_empty() && cookie != last_cookie {
                last_cookie = cookie.clone();
                if let Ok(scores) =
                    fetch_scores_http(client, route, &cookie, xnm, xqm, show_count).await
                {
                    result = Ok((cookie, scores));
                    break;
                }
            }
        } else if started.elapsed() >= Duration::from_millis(2200) && looks_like_login(&current, "")
        {
            break;
        }
    }

    let _ = silent_win.close();
    result
}

pub async fn open_login_window_and_wait(
    app: &AppHandle,
    state: &AppState,
    clear_existing: bool,
) -> Result<(RouteEndpoints, String, Vec<ScoreItem>), AuthFlowError> {
    if !clear_existing {
        if let Some(existing) = app.get_webview_window(AUTH_LOGIN_LABEL) {
            let _ = existing.unminimize();
            let _ = existing.set_focus();
        }
    }

    let _login_guard = state.login_mutex.lock().await;

    let route = redetect_route(app, state)
        .await
        .ok_or_else(|| AuthFlowError::NetworkUnavailable("当前网络无法访问校园网或 WebVPN".to_string()))?;

    let config = state.config.read().await.clone();

    if clear_existing {
        state.route_cookies.write().await.clear();
        state.grades_cache.write().await.semesters.clear();
        state.paths.clear_grades_cache();
        {
            let mut meta = state.auth_metadata.write().await;
            *meta = Default::default();
            meta.last_mode = route.key.to_string();
            let _ = state.paths.save_auth_metadata(&meta);
        }
        if let Some(existing) = app.get_webview_window(AUTH_LOGIN_LABEL) {
            let _ = existing.close();
            tokio::time::sleep(Duration::from_millis(160)).await;
        }
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.clear_all_browsing_data();
            tokio::time::sleep(Duration::from_millis(220)).await;
        }
        state.push_log("info", "已清除原有账号会话，正在打开切换账号登录窗").await;
    }

    let client = build_http_client().map_err(AuthFlowError::Other)?;
    let parsed_login = Url::parse(route.login_url)
        .map_err(|e| AuthFlowError::Other(format!("无效登录地址：{e}")))?;
    let parsed_grade = Url::parse(route.grade_page_url)
        .map_err(|e| AuthFlowError::Other(format!("无效成绩页地址：{e}")))?;

    let closed_flag = Arc::new(AtomicBool::new(false));
    let auth_win = if let Some(existing) = app.get_webview_window(AUTH_LOGIN_LABEL) {
        let flag = closed_flag.clone();
        existing.on_window_event(move |event| {
            if matches!(event, WindowEvent::Destroyed | WindowEvent::CloseRequested { .. }) {
                flag.store(true, Ordering::SeqCst);
            }
        });
        let _ = existing.navigate(parsed_login.clone());
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        existing
    } else {
        let title = format!("登录 — SCUT 教务系统（{}）", route.label);
        let win = WebviewWindowBuilder::new(app, AUTH_LOGIN_LABEL, WebviewUrl::External(parsed_login))
            .title(title)
            .inner_size(1060.0, 740.0)
            .center()
            .data_directory(state.paths.webview_data_dir.clone())
            .build()
            .map_err(|e| AuthFlowError::Other(format!("打开内置登录窗失败：{e}")))?;

        let flag = closed_flag.clone();
        win.on_window_event(move |event| {
            if matches!(event, WindowEvent::Destroyed | WindowEvent::CloseRequested { .. }) {
                flag.store(true, Ordering::SeqCst);
            }
        });
        win
    };

    *state.auth_status.write().await = AuthStatus {
        logged_in: false,
        state: "logging_in".to_string(),
        message: format!("{} · 请在官方登录窗完成认证，成功后自动关闭", route.label),
        route_mode: route.mode,
        route_label: route.label.to_string(),
        checked_at: Some(now_iso()),
    };
    state
        .push_log("info", format!("已打开 {} 内置登录窗口", route.label))
        .await;
    state.emit_snapshot(app).await;

    let mut last_probed_cookie = String::new();
    let mut last_probe_time = Instant::now() - Duration::from_secs(10);
    let mut last_vpn_nav: Option<Instant> = None;

    loop {
        tokio::time::sleep(Duration::from_millis(600)).await;

        if closed_flag.load(Ordering::SeqCst) || app.get_webview_window(AUTH_LOGIN_LABEL).is_none() {
            *state.auth_status.write().await = AuthStatus {
                logged_in: false,
                state: "logged_out".to_string(),
                message: format!("{} · 已取消登录", route.label),
                route_mode: route.mode,
                route_label: route.label.to_string(),
                checked_at: Some(now_iso()),
            };
            state.push_log("info", "用户关闭了登录窗口").await;
            state.emit_snapshot(app).await;
            return Err(AuthFlowError::Cancelled("登录窗口已关闭，未完成登录".to_string()));
        }

        let current_url = auth_win
            .url()
            .map(|u| u.to_string())
            .unwrap_or_default();

        // For WebVPN: once `_webvpn_key` is issued and user left login screen, auto-hop to grade page
        if route.mode == ConnectionMode::WebVpn
            && !is_grade_page_url(&current_url, &route)
            && has_webvpn_key(&auth_win)
            && !looks_like_login(&current_url, "")
        {
            let should_nav = last_vpn_nav
                .map(|t| t.elapsed() >= Duration::from_secs(5))
                .unwrap_or(true);
            if should_nav {
                last_vpn_nav = Some(Instant::now());
                let _ = auth_win.navigate(parsed_grade.clone());
                continue;
            }
        }

        if is_grade_page_url(&current_url, &route) {
            let cookie = extract_cookie_header(&auth_win, &route);
            let should_probe = !cookie.is_empty()
                && (cookie != last_probed_cookie
                    || last_probe_time.elapsed() >= Duration::from_millis(1800));
            if should_probe {
                last_probed_cookie = cookie.clone();
                last_probe_time = Instant::now();
                if let Ok(scores) = fetch_scores_http(
                    &client,
                    &route,
                    &cookie,
                    &config.xnm,
                    &config.xqm,
                    200,
                )
                .await
                {
                    let _ = auth_win.close();
                    if let Some(main_win) = app.get_webview_window("main") {
                        let _ = main_win.unminimize();
                        let _ = main_win.set_focus();
                    }
                    mark_valid(app, state, &route, cookie.clone()).await;
                    state
                        .push_log("success", format!("{} 登录验证通过，已自动关闭登录窗", route.label))
                        .await;
                    state.emit_snapshot(app).await;
                    return Ok((route, cookie, scores));
                }
            }
        }
    }
}

/// Ensures we have a valid route + cookie and fetches scores.
/// - Fast path: cached or WebView2 cookies via direct Rust HTTP.
/// - Fallback 1: hidden silent SSO/WebVPN warmup window.
/// - Fallback 2: if `interactive == true`, opens official login window and resumes automatically.
pub async fn ensure_session_and_fetch(
    app: &AppHandle,
    state: &AppState,
    xnm: &str,
    xqm: &str,
    show_count: u32,
    interactive: bool,
    send_auth_alert_on_fail: bool,
) -> Result<(RouteEndpoints, String, Vec<ScoreItem>), AuthFlowError> {
    let route = redetect_route(app, state)
        .await
        .ok_or_else(|| AuthFlowError::NetworkUnavailable("当前网络无法访问校园网或 WebVPN".to_string()))?;

    {
        let mut auth = state.auth_status.write().await;
        auth.state = "checking".to_string();
        auth.route_mode = route.mode;
        auth.route_label = route.label.to_string();
        auth.message = format!("{} · 正在校验会话与拉取成绩", route.label);
    }
    state.emit_snapshot(app).await;

    let client = build_http_client().map_err(AuthFlowError::Other)?;

    // 1. Try cached in-memory cookie or cookies from main WebView2
    let mut candidates: Vec<String> = Vec::new();
    if let Some(cached) = state.route_cookies.read().await.get(route.key).cloned() {
        if !cached.is_empty() {
            candidates.push(cached);
        }
    }
    if let Some(main_win) = app.get_webview_window("main") {
        let extracted = extract_cookie_header(&main_win, &route);
        if !extracted.is_empty() && !candidates.contains(&extracted) {
            candidates.push(extracted);
        }
    }

    for cookie in candidates {
        match fetch_scores_http(&client, &route, &cookie, xnm, xqm, show_count).await {
            Ok(scores) => {
                mark_valid(app, state, &route, cookie.clone()).await;
                return Ok((route, cookie, scores));
            }
            Err(ApiError::Network(err)) => {
                *state.auth_status.write().await = AuthStatus {
                    logged_in: state.auth_status.read().await.logged_in,
                    state: "error".to_string(),
                    message: err.clone(),
                    route_mode: route.mode,
                    route_label: route.label.to_string(),
                    checked_at: Some(now_iso()),
                };
                state.emit_snapshot(app).await;
                return Err(AuthFlowError::NetworkUnavailable(err));
            }
            Err(ApiError::Parse(err)) => {
                return Err(AuthFlowError::Other(err));
            }
            Err(ApiError::AuthRequired(_)) => {
                // Fall through to next candidate or silent warmup
            }
        }
    }

    // 2. Try hidden WebView2 silent SSO / WebVPN grade-page warmup
    if let Ok((cookie, scores)) =
        try_silent_warmup(app, state, &client, &route, xnm, xqm, show_count).await
    {
        mark_valid(app, state, &route, cookie.clone()).await;
        state
            .push_log("info", format!("{} 已通过静默续期恢复会话", route.label))
            .await;
        state.emit_snapshot(app).await;
        return Ok((route, cookie, scores));
    }

    // 3. Interactive auto-login & auto-resume for manual user actions
    if interactive {
        let (logged_route, cookie, probe_scores) =
            open_login_window_and_wait(app, state, false).await?;
        let cfg = state.config.read().await.clone();
        if xnm == cfg.xnm && xqm == cfg.xqm && show_count <= 200 {
            return Ok((logged_route, cookie, probe_scores));
        }
        // Re-fetch specifically requested semester or all semesters (`xnm == ""`)
        let scores = fetch_scores_http(&client, &logged_route, &cookie, xnm, xqm, show_count)
            .await
            .map_err(|e| AuthFlowError::Other(e.to_string()))?;
        return Ok((logged_route, cookie, scores));
    }

    let msg = mark_auth_required(app, state, &route, send_auth_alert_on_fail).await;
    Err(AuthFlowError::AuthRequired(msg))
}

pub async fn silent_session_check(app: &AppHandle, state: &AppState) -> AuthStatus {
    let cfg = state.config.read().await.clone();
    match ensure_session_and_fetch(app, state, &cfg.xnm, &cfg.xqm, 200, false, false).await {
        Ok((_route, _cookie, scores)) => {
            // Silently populate current semester cache if we got valid scores on startup check
            crate::scheduler::store_semester_scores(app, state, &cfg.xnm, &cfg.xqm, scores, false)
                .await;
        }
        Err(_) => {}
    }
    state.auth_status.read().await.clone()
}

pub async fn logout(app: &AppHandle, state: &AppState) -> Result<AuthStatus, String> {
    state.route_cookies.write().await.clear();
    state.grades_cache.write().await.semesters.clear();
    state.paths.clear_grades_cache();
    {
        let mut sched = state.scheduler.write().await;
        sched.active = false;
        sched.next_check_at = None;
        sched.new_score_keys.clear();
    }
    {
        let mut meta = state.auth_metadata.write().await;
        *meta = Default::default();
        let _ = state.paths.save_auth_metadata(&meta);
    }

    if let Some(w) = app.get_webview_window(AUTH_LOGIN_LABEL) {
        let _ = w.close();
    }
    if let Some(w) = app.get_webview_window(AUTH_SILENT_LABEL) {
        let _ = w.close();
    }
    if let Some(main_win) = app.get_webview_window("main") {
        main_win
            .clear_all_browsing_data()
            .map_err(|e| format!("清除浏览器会话失败：{e}"))?;
    }

    let conn = state.connection.read().await.clone();
    let status = AuthStatus {
        logged_in: false,
        state: "logged_out".to_string(),
        message: format!("{} · 已退出登录", conn.label),
        route_mode: conn.mode,
        route_label: conn.label,
        checked_at: Some(now_iso()),
    };
    *state.auth_status.write().await = status.clone();
    state.push_log("info", "已退出当前账号并清空本地会话与缓存").await;
    crate::update_tray_state(app, state).await;
    state.emit_snapshot(app).await;
    Ok(status)
}
