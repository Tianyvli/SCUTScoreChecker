use crate::models::{
    now_iso, ConnectionMode, ConnectionStatus, RouteAuthMetadata, RouteEndpoints, CAMPUS_DIRECT,
    WEBVPN,
};
use reqwest::{redirect::Policy, Client, StatusCode};
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct AuthNotificationPlan {
    pub title: String,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct AuthPolicyDecision {
    pub state: String, // "expired" | "logged_out"
    pub message: String,
    pub notification: Option<AuthNotificationPlan>,
}

/// Preserves exact anti-spam notification semantics from legacy `AuthenticationStatePolicy.cs`.
pub fn evaluate_require_login(
    route_state: &mut RouteAuthMetadata,
    route: &RouteEndpoints,
    route_changed: bool,
) -> AuthPolicyDecision {
    let decision = if route_state.had_valid_session {
        let notification = if !route_state.expiry_notified {
            route_state.expiry_notified = true;
            Some(AuthNotificationPlan {
                title: "SCUT 登录态已失效".to_string(),
                message: format!("{}定时查询已暂停，请重新登录。", route.label),
            })
        } else {
            None
        };
        AuthPolicyDecision {
            state: "expired".to_string(),
            message: format!("{} · 登录态已失效，请重新登录", route.label),
            notification,
        }
    } else if route_changed {
        let notification = if !route_state.login_required_notified {
            route_state.login_required_notified = true;
            Some(AuthNotificationPlan {
                title: "SCUT 网络环境已切换".to_string(),
                message: format!("已切换到{}，定时查询已暂停，请打开应用登录。", route.label),
            })
        } else {
            None
        };
        AuthPolicyDecision {
            state: "logged_out".to_string(),
            message: format!("网络已切换到{}，请登录", route.label),
            notification,
        }
    } else {
        AuthPolicyDecision {
            state: "logged_out".to_string(),
            message: format!("{} · 未登录", route.label),
            notification: None,
        }
    };

    route_state.had_valid_session = false;
    decision
}

pub fn mark_route_valid(route_state: &mut RouteAuthMetadata) {
    route_state.had_valid_session = true;
    route_state.expiry_notified = false;
    route_state.login_required_notified = false;
}

pub fn is_campus_headers(status: StatusCode, server: &str, powered_by: &str) -> bool {
    if !matches!(
        status,
        StatusCode::OK | StatusCode::FOUND | StatusCode::FORBIDDEN
    ) {
        return false;
    }
    server.to_ascii_lowercase().contains("zfsoft")
        || powered_by.to_ascii_lowercase().contains("servlet")
}

async fn probe_endpoint(client: &Client, endpoints: &RouteEndpoints) -> bool {
    let req = client
        .head(endpoints.login_url)
        .timeout(Duration::from_secs(3));
    match req.send().await {
        Ok(resp) => {
            if endpoints.mode == ConnectionMode::WebVpn {
                return true;
            }
            let server = resp
                .headers()
                .get("server")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("");
            let powered_by = resp
                .headers()
                .get("x-powered-by")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("");
            is_campus_headers(resp.status(), server, powered_by)
        }
        Err(_) => false,
    }
}

pub async fn detect_route(preference: &str) -> (ConnectionStatus, Option<RouteEndpoints>) {
    let client = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(4))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0")
        .build();

    let Ok(client) = client else {
        return (
            ConnectionStatus {
                mode: ConnectionMode::Unavailable,
                label: "网络不可用".to_string(),
                login_button_label: "重新检测".to_string(),
                detecting: false,
                detected_at: Some(now_iso()),
                message: "无法初始化网络探测客户端".to_string(),
            },
            None,
        );
    };

    let checked_at = Some(now_iso());

    match preference {
        "campus_direct" => {
            if probe_endpoint(&client, &CAMPUS_DIRECT).await {
                (
                    ConnectionStatus {
                        mode: ConnectionMode::CampusDirect,
                        label: CAMPUS_DIRECT.label.to_string(),
                        login_button_label: CAMPUS_DIRECT.login_button_label.to_string(),
                        detecting: false,
                        detected_at: checked_at,
                        message: "已锁定校园网直连，教务入口可达".to_string(),
                    },
                    Some(CAMPUS_DIRECT.clone()),
                )
            } else {
                (
                    ConnectionStatus {
                        mode: ConnectionMode::Unavailable,
                        label: "校园网不可达".to_string(),
                        login_button_label: "重新检测".to_string(),
                        detecting: false,
                        detected_at: checked_at,
                        message: "已锁定校园网直连，但当前无法访问 jw2018.jw.scut.edu.cn".to_string(),
                    },
                    None,
                )
            }
        }
        "webvpn" => {
            if probe_endpoint(&client, &WEBVPN).await {
                (
                    ConnectionStatus {
                        mode: ConnectionMode::WebVpn,
                        label: WEBVPN.label.to_string(),
                        login_button_label: WEBVPN.login_button_label.to_string(),
                        detecting: false,
                        detected_at: checked_at,
                        message: "已锁定 WebVPN，校外入口可达".to_string(),
                    },
                    Some(WEBVPN.clone()),
                )
            } else {
                (
                    ConnectionStatus {
                        mode: ConnectionMode::Unavailable,
                        label: "WebVPN 不可达".to_string(),
                        login_button_label: "重新检测".to_string(),
                        detecting: false,
                        detected_at: checked_at,
                        message: "已锁定 WebVPN，但当前无法访问 webvpn.scut.edu.cn".to_string(),
                    },
                    None,
                )
            }
        }
        _ => {
            let (campus_ok, webvpn_ok) = tokio::join!(
                probe_endpoint(&client, &CAMPUS_DIRECT),
                probe_endpoint(&client, &WEBVPN)
            );
            if campus_ok {
                (
                    ConnectionStatus {
                        mode: ConnectionMode::CampusDirect,
                        label: CAMPUS_DIRECT.label.to_string(),
                        login_button_label: CAMPUS_DIRECT.login_button_label.to_string(),
                        detecting: false,
                        detected_at: checked_at,
                        message: "已检测到校园网，自动优先使用教务直连".to_string(),
                    },
                    Some(CAMPUS_DIRECT.clone()),
                )
            } else if webvpn_ok {
                (
                    ConnectionStatus {
                        mode: ConnectionMode::WebVpn,
                        label: WEBVPN.label.to_string(),
                        login_button_label: WEBVPN.login_button_label.to_string(),
                        detecting: false,
                        detected_at: checked_at,
                        message: "当前为校外网络，自动使用 WebVPN".to_string(),
                    },
                    Some(WEBVPN.clone()),
                )
            } else {
                (
                    ConnectionStatus {
                        mode: ConnectionMode::Unavailable,
                        label: "网络不可用".to_string(),
                        login_button_label: "重新检测".to_string(),
                        detecting: false,
                        detected_at: checked_at,
                        message: "当前网络无法访问校园网教务或 WebVPN".to_string(),
                    },
                    None,
                )
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn campus_header_check_matches_legacy_rules() {
        assert!(is_campus_headers(StatusCode::FOUND, "ZFSOFT-Server", ""));
        assert!(is_campus_headers(
            StatusCode::OK,
            "Apache",
            "Servlet/3.1"
        ));
        assert!(!is_campus_headers(StatusCode::OK, "nginx", "PHP/8.1"));
        assert!(!is_campus_headers(
            StatusCode::BAD_GATEWAY,
            "ZFSOFT",
            "Servlet"
        ));
    }

    #[test]
    fn auth_policy_notifies_once_on_expiry_and_route_switch() {
        let mut campus = RouteAuthMetadata::default();
        mark_route_valid(&mut campus);
        assert!(campus.had_valid_session);

        // First expiry triggers notification
        let d1 = evaluate_require_login(&mut campus, &CAMPUS_DIRECT, false);
        assert_eq!(d1.state, "expired");
        assert!(d1.notification.is_some());

        // Second check without re-login does not spam notification
        let d2 = evaluate_require_login(&mut campus, &CAMPUS_DIRECT, false);
        assert_eq!(d2.state, "logged_out");
        assert!(d2.notification.is_none());

        // Switching to never-logged-in WebVPN notifies once
        let mut vpn = RouteAuthMetadata::default();
        let d3 = evaluate_require_login(&mut vpn, &WEBVPN, true);
        assert_eq!(d3.state, "logged_out");
        assert!(d3.notification.is_some());
        let d4 = evaluate_require_login(&mut vpn, &WEBVPN, true);
        assert!(d4.notification.is_none());
    }
}
