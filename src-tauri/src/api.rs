use crate::models::{normalize_xqm, RouteEndpoints, ScoreItem};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, CONTENT_TYPE, COOKIE, REFERER, USER_AGENT};
use reqwest::{redirect::Policy, Client};
use serde_json::Value;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Debug)]
pub enum ApiError {
    AuthRequired(String),
    Network(String),
    Parse(String),
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ApiError::AuthRequired(m) => write!(f, "{m}"),
            ApiError::Network(m) => write!(f, "{m}"),
            ApiError::Parse(m) => write!(f, "{m}"),
        }
    }
}

pub fn build_http_client() -> Result<Client, String> {
    Client::builder()
        .redirect(Policy::limited(5))
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败：{e}"))
}

pub fn looks_like_login(url: &str, text: &str) -> bool {
    let snippet: String = text.chars().take(2000).collect();
    let combined = format!("{url} {snippet}").to_lowercase();
    combined.contains("cas/login")
        || combined.contains("login_slogin")
        || combined.contains("users/sign_in")
        || combined.contains("扫码登录")
        || combined.contains("统一身份认证")
        || combined.contains("会话已失效")
        || combined.contains("请重新登录")
        || (combined.contains("login") && !combined.contains("cjcx"))
}

pub fn is_grade_page_url(url: &str, route: &RouteEndpoints) -> bool {
    let Ok(parsed) = url::Url::parse(url) else {
        return false;
    };
    let Ok(expected) = url::Url::parse(route.grade_origin) else {
        return false;
    };
    parsed.scheme().eq_ignore_ascii_case(expected.scheme())
        && parsed
            .host_str()
            .zip(expected.host_str())
            .map(|(a, b)| a.eq_ignore_ascii_case(b))
            .unwrap_or(false)
        && parsed.port_or_known_default() == expected.port_or_known_default()
        && url.to_ascii_lowercase().contains("cjcx_cxdgxscj")
}

pub fn build_query_form(xnm: &str, xqm: &str, show_count: u32) -> Vec<(String, String)> {
    let nd = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis().to_string())
        .unwrap_or_else(|_| "0".to_string());
    vec![
        ("xnm".into(), xnm.to_string()),
        ("xqm".into(), xqm.to_string()),
        ("_search".into(), "false".into()),
        ("nd".into(), nd),
        ("queryModel.showCount".into(), show_count.to_string()),
        ("queryModel.currentPage".into(), "1".into()),
        ("queryModel.sortName".into(), String::new()),
        ("queryModel.sortOrder".into(), "asc".into()),
        ("time".into(), "0".into()),
    ]
}

fn value_as_string(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        _ => String::new(),
    }
}

fn extract_xnm_from_item(item: &serde_json::Map<String, Value>, fallback_xnm: &str) -> String {
    let raw = value_as_string(item.get("xnm"));
    if raw.len() == 4 && raw.chars().all(|c| c.is_ascii_digit()) {
        return raw;
    }
    let xnmmc = value_as_string(item.get("xnmmc"));
    let prefix: String = xnmmc.chars().take(4).collect();
    if prefix.len() == 4 && prefix.chars().all(|c| c.is_ascii_digit()) {
        return prefix;
    }
    fallback_xnm.to_string()
}

fn extract_xqm_from_item(item: &serde_json::Map<String, Value>, fallback_xqm: &str) -> String {
    let raw_xqm = value_as_string(item.get("xqm"));
    if matches!(raw_xqm.as_str(), "3" | "12" | "16") {
        return raw_xqm;
    }
    let raw_xqmmc = value_as_string(item.get("xqmmc"));
    if !raw_xqmmc.is_empty() {
        let normalized = normalize_xqm(&raw_xqmmc);
        if matches!(normalized.as_str(), "3" | "12" | "16") {
            return normalized;
        }
    }
    if !raw_xqm.is_empty() {
        let normalized = normalize_xqm(&raw_xqm);
        if matches!(normalized.as_str(), "3" | "12" | "16") {
            return normalized;
        }
    }
    fallback_xqm.to_string()
}

pub fn parse_grade_json(
    raw: &str,
    fallback_xnm: &str,
    fallback_xqm: &str,
) -> Result<Vec<ScoreItem>, String> {
    let root: Value = serde_json::from_str(raw).map_err(|_| "成绩接口返回格式无效".to_string())?;
    let obj = root
        .as_object()
        .ok_or_else(|| "成绩接口返回根对象无效".to_string())?;

    let Some(items_val) = obj.get("items") else {
        return Ok(Vec::new());
    };
    if items_val.is_null() {
        return Ok(Vec::new());
    }
    let items = items_val
        .as_array()
        .ok_or_else(|| "成绩 items 字段不是列表".to_string())?;

    let mut out = Vec::with_capacity(items.len());
    for entry in items {
        let Some(map) = entry.as_object() else {
            continue;
        };
        let course_name = value_as_string(map.get("kcmc"));
        let score = value_as_string(map.get("cj"));
        if course_name.is_empty() && score.is_empty() {
            continue;
        }
        let bfzcj = value_as_string(map.get("bfzcj"))
            .parse::<f64>()
            .ok()
            .or_else(|| score.parse::<f64>().ok());

        let xnm = extract_xnm_from_item(map, fallback_xnm);
        let xqm = extract_xqm_from_item(map, fallback_xqm);

        let course_code = {
            let kch = value_as_string(map.get("kch"));
            if !kch.is_empty() {
                kch
            } else {
                value_as_string(map.get("kch_id"))
            }
        };

        out.push(ScoreItem {
            xnm,
            xqm,
            course_name,
            score,
            percentage_score: bfzcj,
            grade_point: value_as_string(map.get("jd")),
            credit: value_as_string(map.get("xf")),
            course_code,
            course_nature: value_as_string(map.get("kcxzmc")),
            course_category: value_as_string(map.get("kclbmc")),
            exam_nature: value_as_string(map.get("ksxz")),
            department: value_as_string(map.get("kkbmmc")),
            is_degree_course: value_as_string(map.get("sfxwkc")),
            score_remark: value_as_string(map.get("cjbz")),
            teacher: value_as_string(map.get("jsxm")),
        });
    }

    Ok(out)
}

pub async fn fetch_scores_http(
    client: &Client,
    route: &RouteEndpoints,
    cookie_header: &str,
    xnm: &str,
    xqm: &str,
    show_count: u32,
) -> Result<Vec<ScoreItem>, ApiError> {
    if cookie_header.trim().is_empty() {
        return Err(ApiError::AuthRequired("当前缺少有效登录 Cookie".to_string()));
    }

    let mut headers = HeaderMap::new();
    headers.insert(
        COOKIE,
        HeaderValue::from_str(cookie_header)
            .map_err(|_| ApiError::AuthRequired("Cookie 编码无效".to_string()))?,
    );
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/json, text/javascript, */*; q=0.01"),
    );
    headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/x-www-form-urlencoded;charset=UTF-8"),
    );
    if let Ok(referer) = HeaderValue::from_str(route.grade_page_url) {
        headers.insert(REFERER, referer);
    }
    headers.insert(
        USER_AGENT,
        HeaderValue::from_static("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0"),
    );

    let form = build_query_form(xnm, xqm, show_count);
    let resp = client
        .post(route.grade_query_url)
        .headers(headers)
        .form(&form)
        .send()
        .await
        .map_err(|e| ApiError::Network(format!("{} · 请求教务接口失败：{e}", route.label)))?;

    let status = resp.status();
    let final_url = resp.url().to_string();
    let content_type = resp
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let text = resp
        .text()
        .await
        .map_err(|e| ApiError::Network(format!("{} · 读取响应内容失败：{e}", route.label)))?;

    let code = status.as_u16();
    if matches!(code, 401 | 403 | 901)
        || text.trim().is_empty()
        || looks_like_login(&final_url, &text)
    {
        return Err(ApiError::AuthRequired(format!(
            "{} · 登录态已失效或未认证",
            route.label
        )));
    }

    match parse_grade_json(&text, xnm, xqm) {
        Ok(items) => Ok(items),
        Err(err) => {
            if content_type.to_ascii_lowercase().contains("text/html")
                || text.trim_start().starts_with('<')
                || text.trim().eq_ignore_ascii_case("null")
            {
                Err(ApiError::AuthRequired(format!(
                    "{} · 返回了登录页或会话已失效",
                    route.label
                )))
            } else {
                Err(ApiError::Parse(format!("{} · {err}", route.label)))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{CAMPUS_DIRECT, WEBVPN};

    #[test]
    fn parses_extended_and_minimal_zfsoft_json() {
        let json = r#"{
            "items": [
                {
                    "xnm": "2025",
                    "xqmmc": "2",
                    "kcmc": "机器学习",
                    "cj": "93",
                    "bfzcj": "93",
                    "jd": "4.0",
                    "xf": "3.0",
                    "kch": "AUTO301",
                    "kcxzmc": "专业必修课",
                    "kclbmc": "专业课",
                    "ksxz": "正常考试",
                    "kkbmmc": "自动化科学与工程学院",
                    "sfxwkc": "是",
                    "jsxm": "张教授"
                },
                {
                    "kcmc": "人工智能课程设计",
                    "cj": "良好",
                    "jd": "3.70",
                    "xf": "1.0"
                }
            ]
        }"#;

        let scores = parse_grade_json(json, "2025", "12").unwrap();
        assert_eq!(scores.len(), 2);
        assert_eq!(scores[0].course_name, "机器学习");
        assert_eq!(scores[0].xnm, "2025");
        assert_eq!(scores[0].xqm, "12");
        assert_eq!(scores[0].course_nature, "专业必修课");
        assert_eq!(scores[0].percentage_score, Some(93.0));
        assert_eq!(scores[0].identity_key(), "2025|12|机器学习|93");

        assert_eq!(scores[1].course_name, "人工智能课程设计");
        assert_eq!(scores[1].xnm, "2025");
        assert_eq!(scores[1].xqm, "12");
        assert_eq!(scores[1].numeric_score(), Some(85.0));
    }

    #[test]
    fn detects_grade_page_and_login_redirect_correctly() {
        assert!(is_grade_page_url(
            "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005",
            &CAMPUS_DIRECT
        ));
        assert!(is_grade_page_url(
            "https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005",
            &WEBVPN
        ));
        assert!(!is_grade_page_url("https://webvpn.scut.edu.cn/", &WEBVPN));

        assert!(looks_like_login("https://sso.scut.edu.cn/cas/login", ""));
        assert!(looks_like_login("https://webvpn.scut.edu.cn/users/sign_in", ""));
        assert!(!looks_like_login(
            "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxXsgrcj.html",
            r#"{"items":[]}"#
        ));
    }

    #[test]
    fn handles_large_chinese_utf8_payloads_and_non_ascii_xnmmc_without_panicking() {
        // Construct > 5000 bytes of multi-byte Chinese JSON where byte 4000 falls mid-char
        let mut big = String::from(r#"{"items":["#);
        for i in 0..80 {
            if i > 0 {
                big.push(',');
            }
            big.push_str(&format!(
                r#"{{"xnmmc":"全部学年","kcmc":"华南理工大学自动化科学与工程学院机器学习课程第{i}讲","cj":"95","jd":"4.0","xf":"3.0"}}"#
            ));
        }
        big.push_str("]}");
        assert!(big.len() > 4000);
        assert!(!big.is_char_boundary(4000) || big.len() > 4500);

        // Must never panic on UTF-8 boundary
        assert!(!looks_like_login(
            "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxXsgrcj.html",
            &big
        ));
        let parsed = parse_grade_json(&big, "2025", "12").unwrap();
        assert_eq!(parsed.len(), 80);
        assert_eq!(parsed[0].xnm, "2025");
    }
}
