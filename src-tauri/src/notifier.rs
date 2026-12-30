use crate::models::{now_iso, AppConfig, NotificationRecord, ScoreItem};
use crate::platform;
use reqwest::Client;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

static NOTIFY_SEQ: AtomicU64 = AtomicU64::new(1);

fn next_record_id() -> String {
    let n = NOTIFY_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("ntf-{}-{n}", chrono::Utc::now().timestamp_millis())
}

fn make_record(channel: &str, title: &str, ok: bool, message: impl Into<String>) -> NotificationRecord {
    NotificationRecord {
        id: next_record_id(),
        time: now_iso(),
        channel: channel.to_string(),
        title: title.to_string(),
        ok,
        message: message.into(),
    }
}

fn html_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

pub fn compute_weighted_gpa(scores: &[ScoreItem]) -> Option<(f64, f64)> {
    let mut sum_w = 0.0;
    let mut sum_c = 0.0;
    for s in scores {
        if let (Some(c), Some(gp)) = (s.numeric_credit(), s.numeric_gp()) {
            sum_w += c * gp;
            sum_c += c;
        }
    }
    if sum_c > 0.0 {
        Some((sum_w / sum_c, sum_c))
    } else {
        None
    }
}

pub fn compute_weighted_score(scores: &[ScoreItem], required_only: bool) -> Option<(f64, f64)> {
    let mut sum_w = 0.0;
    let mut sum_c = 0.0;
    for s in scores {
        if required_only && !s.course_nature.contains("必修") {
            continue;
        }
        if let (Some(c), Some(sc)) = (s.numeric_credit(), s.numeric_score()) {
            sum_w += c * sc;
            sum_c += c;
        }
    }
    if sum_c > 0.0 {
        Some((sum_w / sum_c, sum_c))
    } else {
        None
    }
}

pub fn format_semester_summary_metrics(all_scores: &[ScoreItem]) -> String {
    let req_score = compute_weighted_score(all_scores, true);
    let all_score = compute_weighted_score(all_scores, false);
    let gpa = compute_weighted_gpa(all_scores);

    let score_part = if let Some((avg, _)) = req_score {
        Some(format!("必修均分 {avg:.2}"))
    } else {
        all_score.map(|(avg, _)| format!("全部均分 {avg:.2}"))
    };

    match (score_part, gpa) {
        (Some(sp), Some((g, credits))) => format!("{sp} · 加权绩点 {g:.3}（{credits:.1} 学分）"),
        (Some(sp), None) => sp,
        (None, Some((g, credits))) => format!("加权绩点 {g:.3}（{credits:.1} 学分）"),
        (None, None) => String::new(),
    }
}

pub fn build_pushplus_score_html(
    semester_name: &str,
    new_scores: &[ScoreItem],
    all_scores: &[ScoreItem],
) -> String {
    let new_keys: HashSet<String> = new_scores.iter().map(|s| s.identity_key()).collect();
    let metrics_summary = format_semester_summary_metrics(all_scores);
    let gpa_line = if !metrics_summary.is_empty() {
        format!(
            "<p style='color:#4b5563;font-size:13px;margin:4px 0 12px;'>{} · 已出 {} 门 · <strong style='color:#007aff;'>{}</strong></p>",
            html_escape(semester_name),
            all_scores.len(),
            html_escape(&metrics_summary)
        )
    } else {
        format!(
            "<p style='color:#4b5563;font-size:13px;margin:4px 0 12px;'>{} · 已出 {} 门</p>",
            html_escape(semester_name),
            all_scores.len()
        )
    };

    let rows: String = all_scores
        .iter()
        .map(|s| {
            let is_new = new_keys.contains(&s.identity_key());
            let row_style = if is_new {
                "background:#eef6ff;font-weight:600;"
            } else {
                ""
            };
            let badge = if is_new {
                "<span style='display:inline-block;margin-left:6px;padding:1px 6px;border-radius:99px;background:#007aff;color:#fff;font-size:11px;'>新</span>"
            } else {
                ""
            };
            format!(
                "<tr style='{row_style}'><td style='padding:8px 10px;border-bottom:1px solid #e5e7eb;'>{}{}</td><td style='padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:center;'>{}</td><td style='padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:center;'>{}</td><td style='padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:center;'>{}</td></tr>",
                html_escape(&s.course_name),
                badge,
                html_escape(&s.score),
                html_escape(&s.grade_point),
                html_escape(&s.credit)
            )
        })
        .collect();

    format!(
        "<div style='font-family:-apple-system,BlinkMacSystemFont,Segoe UI,PingFang SC,sans-serif;color:#1d1d1f;'>\
         <h2 style='margin:0 0 6px;font-size:18px;'>SCUT 新成绩更新</h2>\
         {gpa_line}\
         <table style='width:100%;border-collapse:collapse;font-size:13px;border:1px solid #e5e7eb;'>\
         <thead><tr style='background:#f5f5f7;color:#4b5563;'><th style='padding:8px 10px;text-align:left;'>课程</th><th style='padding:8px 10px;'>成绩</th><th style='padding:8px 10px;'>绩点</th><th style='padding:8px 10px;'>学分</th></tr></thead>\
         <tbody>{rows}</tbody></table></div>"
    )
}

pub fn build_plain_score_summary(
    semester_name: &str,
    new_scores: &[ScoreItem],
    all_scores: &[ScoreItem],
) -> String {
    let mut lines = Vec::new();
    lines.push(format!("学期：{semester_name}"));
    for s in new_scores {
        lines.push(format!(
            "• {}：{}（绩点 {} / {} 学分）",
            s.course_name, s.score, s.grade_point, s.credit
        ));
    }
    let summary_metrics = format_semester_summary_metrics(all_scores);
    if !summary_metrics.is_empty() {
        lines.push(format!("当前学期共 {} 门，{}", all_scores.len(), summary_metrics));
    }
    lines.join("\n")
}

pub fn normalize_bark_endpoint(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("未配置 Bark 地址或 Device Key".to_string());
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        url::Url::parse(trimmed).map_err(|_| "Bark URL 格式无效".to_string())?;
        Ok(trimmed.to_string())
    } else {
        Ok(format!("https://api.day.app/{trimmed}"))
    }
}

pub fn detect_webhook_platform(url: &str, configured: &str) -> &'static str {
    match configured {
        "wecom" => "wecom",
        "dingtalk" => "dingtalk",
        "feishu" => "feishu",
        "custom" => "custom",
        _ => {
            let lower = url.to_ascii_lowercase();
            if lower.contains("qyapi.weixin.qq.com") {
                "wecom"
            } else if lower.contains("oapi.dingtalk.com") {
                "dingtalk"
            } else if lower.contains("open.feishu.cn") || lower.contains("open.larksuite.com") {
                "feishu"
            } else {
                "custom"
            }
        }
    }
}

pub fn build_webhook_payload(
    platform_kind: &str,
    title: &str,
    body_text: &str,
    event: &str,
) -> Value {
    match platform_kind {
        "wecom" => json!({
            "msgtype": "markdown",
            "markdown": {
                "content": format!("**{title}**\n{body_text}")
            }
        }),
        "dingtalk" => json!({
            "msgtype": "markdown",
            "markdown": {
                "title": title,
                "text": format!("### {title}\n\n{body_text}")
            }
        }),
        "feishu" => json!({
            "msgtype": "text",
            "content": {
                "text": format!("{title}\n{body_text}")
            }
        }),
        _ => json!({
            "source": "SCUT 成绩助手",
            "event": event,
            "title": title,
            "content": body_text,
            "timestamp": now_iso()
        }),
    }
}

fn notify_client() -> Client {
    Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .unwrap_or_else(|_| Client::new())
}

pub fn send_desktop(title: &str, body: &str) -> NotificationRecord {
    match platform::show_desktop_notification(title, body) {
        Ok(()) => make_record("桌面通知", title, true, "已发送系统通知"),
        Err(e) => make_record("桌面通知", title, false, e),
    }
}

pub async fn send_pushplus(token: &str, title: &str, html_content: &str) -> NotificationRecord {
    let token = token.trim();
    if token.is_empty() {
        return make_record("PushPlus", title, false, "未配置 PushPlus token");
    }
    let client = notify_client();
    let params = [
        ("token", token),
        ("title", title),
        ("content", html_content),
        ("template", "html"),
        ("channel", "wechat"),
    ];
    match client
        .post("https://www.pushplus.plus/api/send")
        .form(&params)
        .send()
        .await
    {
        Ok(resp) => {
            let status = resp.status();
            if !status.is_success() {
                return make_record("PushPlus", title, false, format!("HTTP {}", status.as_u16()));
            }
            match resp.json::<Value>().await {
                Ok(v) => {
                    let code = v
                        .get("code")
                        .map(|c| match c {
                            Value::String(s) => s.clone(),
                            Value::Number(n) => n.to_string(),
                            _ => String::new(),
                        })
                        .unwrap_or_default();
                    let msg = v
                        .get("msg")
                        .and_then(|m| m.as_str())
                        .unwrap_or("未知响应")
                        .to_string();
                    let ok = code == "200";
                    let detail = if ok {
                        msg
                    } else {
                        format!("{msg}（code={code}）")
                    };
                    make_record("PushPlus", title, ok, detail)
                }
                Err(e) => make_record("PushPlus", title, false, format!("解析响应失败：{e}")),
            }
        }
        Err(e) => make_record("PushPlus", title, false, format!("请求失败：{e}")),
    }
}

pub async fn send_bark(config: &AppConfig, title: &str, body: &str) -> NotificationRecord {
    let endpoint = match normalize_bark_endpoint(&config.bark_url) {
        Ok(u) => u,
        Err(e) => return make_record("Bark", title, false, e),
    };
    let mut payload = json!({
        "title": title,
        "body": body,
        "group": if config.bark_group.trim().is_empty() { "SCUT成绩助手" } else { config.bark_group.trim() },
    });
    if !config.bark_sound.trim().is_empty() {
        payload["sound"] = json!(config.bark_sound.trim());
    }

    let client = notify_client();
    match client.post(&endpoint).json(&payload).send().await {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return make_record(
                    "Bark",
                    title,
                    false,
                    format!("HTTP {} {}", status.as_u16(), text),
                );
            }
            if let Ok(v) = serde_json::from_str::<Value>(&text) {
                let code = v.get("code").and_then(|c| c.as_i64()).unwrap_or(200);
                let msg = v
                    .get("message")
                    .and_then(|m| m.as_str())
                    .unwrap_or("发送成功");
                make_record("Bark", title, code == 200, msg)
            } else {
                make_record("Bark", title, true, "已推送到 Bark")
            }
        }
        Err(e) => make_record("Bark", title, false, format!("请求失败：{e}")),
    }
}

pub async fn send_webhook(
    config: &AppConfig,
    title: &str,
    body_text: &str,
    event: &str,
) -> NotificationRecord {
    let url = config.webhook_url.trim();
    if url.is_empty() {
        return make_record("Webhook", title, false, "未配置 Webhook 地址");
    }
    if url::Url::parse(url).is_err() {
        return make_record("Webhook", title, false, "Webhook URL 格式无效");
    }
    let kind = detect_webhook_platform(url, &config.webhook_platform);
    let payload = build_webhook_payload(kind, title, body_text, event);
    let channel_label = match kind {
        "wecom" => "企业微信",
        "dingtalk" => "钉钉机器人",
        "feishu" => "飞书机器人",
        _ => "Webhook",
    };

    let client = notify_client();
    match client.post(url).json(&payload).send().await {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return make_record(
                    channel_label,
                    title,
                    false,
                    format!("HTTP {} {}", status.as_u16(), text.chars().take(120).collect::<String>()),
                );
            }
            if let Ok(v) = serde_json::from_str::<Value>(&text) {
                let errcode = v
                    .get("errcode")
                    .or_else(|| v.get("code"))
                    .or_else(|| v.get("StatusCode"))
                    .and_then(|c| c.as_i64())
                    .unwrap_or(0);
                let ok = errcode == 0 || errcode == 200;
                let msg = v
                    .get("errmsg")
                    .or_else(|| v.get("msg"))
                    .or_else(|| v.get("StatusMessage"))
                    .and_then(|m| m.as_str())
                    .unwrap_or(if ok { "发送成功" } else { "接口返回错误" });
                make_record(channel_label, title, ok, msg)
            } else {
                make_record(channel_label, title, true, "发送成功")
            }
        }
        Err(e) => make_record(channel_label, title, false, format!("请求失败：{e}")),
    }
}

pub async fn dispatch_new_scores(
    config: &AppConfig,
    semester_name: &str,
    new_scores: &[ScoreItem],
    all_scores: &[ScoreItem],
) -> Vec<NotificationRecord> {
    let names = new_scores
        .iter()
        .map(|s| s.course_name.as_str())
        .collect::<Vec<_>>()
        .join("、");
    let title = format!("新成绩：{names}");
    let summary = build_plain_score_summary(semester_name, new_scores, all_scores);
    let mut results = Vec::new();

    if config.notify_desktop {
        let short_body = if new_scores.len() == 1 {
            format!(
                "{}：{}（绩点 {}）",
                new_scores[0].course_name, new_scores[0].score, new_scores[0].grade_point
            )
        } else {
            format!("{} 等 {} 门课程已出分", names, new_scores.len())
        };
        results.push(send_desktop("SCUT 成绩更新", &short_body));
    }

    if config.notify_pushplus {
        let html = build_pushplus_score_html(semester_name, new_scores, all_scores);
        results.push(send_pushplus(&config.pushplus_token, &title, &html).await);
    }

    if config.notify_bark {
        results.push(send_bark(config, &title, &summary).await);
    }

    if config.notify_webhook {
        results.push(send_webhook(config, &title, &summary, "new_scores").await);
    }

    results
}

pub async fn dispatch_auth_alert(
    config: &AppConfig,
    title: &str,
    message: &str,
) -> Vec<NotificationRecord> {
    let mut results = Vec::new();
    if config.notify_desktop {
        results.push(send_desktop(title, message));
    }
    if config.notify_pushplus && !config.pushplus_token.trim().is_empty() {
        let html = format!("<p>{}</p>", html_escape(message));
        results.push(send_pushplus(&config.pushplus_token, title, &html).await);
    }
    if config.notify_bark && !config.bark_url.trim().is_empty() {
        results.push(send_bark(config, title, message).await);
    }
    if config.notify_webhook && !config.webhook_url.trim().is_empty() {
        results.push(send_webhook(config, title, message, "auth_required").await);
    }
    results
}

pub async fn send_channel_test(config: &AppConfig, channel: &str) -> NotificationRecord {
    let title = "SCUT 成绩助手 · 测试通知";
    let body = "如果你看到这条消息，说明该通知渠道已配置成功。";
    match channel {
        "desktop" => send_desktop(title, body),
        "pushplus" => {
            send_pushplus(
                &config.pushplus_token,
                title,
                "<p>PushPlus 微信推送配置有效，有新成绩时将第一时间通知你。</p>",
            )
            .await
        }
        "bark" => send_bark(config, title, body).await,
        "webhook" => send_webhook(config, title, body, "test").await,
        other => make_record(other, title, false, format!("未知通知渠道：{other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_bark_urls_and_detects_webhook_platforms() {
        assert_eq!(
            normalize_bark_endpoint("MyDeviceKey123").unwrap(),
            "https://api.day.app/MyDeviceKey123"
        );
        assert_eq!(
            normalize_bark_endpoint("https://bark.myhost.com/key/").unwrap(),
            "https://bark.myhost.com/key"
        );
        assert!(normalize_bark_endpoint("  ").is_err());

        assert_eq!(
            detect_webhook_platform("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x", "auto"),
            "wecom"
        );
        assert_eq!(
            detect_webhook_platform("https://oapi.dingtalk.com/robot/send?access_token=x", "auto"),
            "dingtalk"
        );
        assert_eq!(
            detect_webhook_platform("https://open.feishu.cn/open-apis/bot/v2/hook/x", "auto"),
            "feishu"
        );
        assert_eq!(
            detect_webhook_platform("https://example.com/hook", "dingtalk"),
            "dingtalk"
        );
    }

    #[test]
    fn pushplus_html_highlights_new_scores_and_computes_gpa() {
        let s1 = ScoreItem {
            xnm: "2025".into(),
            xqm: "12".into(),
            course_name: "微积分II".into(),
            score: "95".into(),
            percentage_score: Some(95.0),
            grade_point: "4.0".into(),
            credit: "5.0".into(),
            course_code: String::new(),
            course_nature: "必修课".into(),
            course_category: String::new(),
            exam_nature: String::new(),
            department: String::new(),
            is_degree_course: String::new(),
            score_remark: String::new(),
            teacher: String::new(),
        };
        let s2 = ScoreItem {
            course_name: "机器学习".into(),
            score: "85".into(),
            percentage_score: Some(85.0),
            grade_point: "3.5".into(),
            credit: "3.0".into(),
            ..s1.clone()
        };
        let (gpa, credits) = compute_weighted_gpa(&[s1.clone(), s2.clone()]).unwrap();
        assert!((credits - 8.0).abs() < 1e-6);
        assert!((gpa - (20.0 + 10.5) / 8.0).abs() < 1e-6);

        let html = build_pushplus_score_html("2025-2026学年 下学期", &[s2.clone()], &[s1.clone(), s2.clone()]);
        assert!(html.contains("机器学习"));
        assert!(html.contains(">新<"));
        assert!(html.contains(&format!("{gpa:.3}")));
        assert!(html.contains("必修均分 91.25"));

        let plain = build_plain_score_summary("2025-2026学年 下学期", &[s2.clone()], &[s1, s2]);
        assert!(plain.contains("必修均分 91.25 · 加权绩点 3.812（8.0 学分）"));
    }
}
