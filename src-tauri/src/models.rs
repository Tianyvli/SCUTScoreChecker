use chrono::{Datelike, FixedOffset, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub fn now_shanghai() -> chrono::DateTime<FixedOffset> {
    let tz = FixedOffset::east_opt(8 * 3600).unwrap();
    Utc::now().with_timezone(&tz)
}

pub fn now_iso() -> String {
    now_shanghai().to_rfc3339()
}

pub fn current_academic_year() -> i32 {
    let now = now_shanghai();
    if now.month() >= 9 {
        now.year()
    } else {
        now.year() - 1
    }
}

pub fn default_semester_xqm() -> String {
    let now = now_shanghai();
    if (2..=8).contains(&now.month()) {
        "12".to_string()
    } else {
        "3".to_string()
    }
}

pub fn semester_label(xnm: &str, xqm: &str) -> String {
    let year_part = if let Ok(y) = xnm.parse::<i32>() {
        format!("{y}-{}学年", y + 1)
    } else if !xnm.is_empty() {
        format!("{xnm}学年")
    } else {
        "全部学年".to_string()
    };
    let term_part = match xqm {
        "3" => "上学期",
        "12" => "下学期",
        "16" => "短学期",
        "" => "全学年",
        other => other,
    };
    format!("{year_part} {term_part}")
}

pub fn semester_short_label(xnm: &str, xqm: &str) -> String {
    let term = match xqm {
        "3" => "上",
        "12" => "下",
        "16" => "短",
        _ => xqm,
    };
    if let Ok(y) = xnm.parse::<i32>() {
        format!("{y}-{} {term}", y + 1)
    } else {
        format!("{xnm} {term}")
    }
}

pub fn semester_key(xnm: &str, xqm: &str) -> String {
    format!("{}-{}", xnm.trim(), xqm.trim())
}

pub fn normalize_xqm(raw: &str) -> String {
    match raw.trim() {
        "1" | "3" | "上" | "上学期" | "第一学期" => "3".to_string(),
        "2" | "12" | "下" | "下学期" | "第二学期" => "12".to_string(),
        "3_short" | "16" | "短" | "短学期" | "第三学期" => "16".to_string(),
        other => other.to_string(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AcademicYearOption {
    pub value: String,
    pub label: String,
}

pub fn academic_year_options() -> Vec<AcademicYearOption> {
    let current = current_academic_year();
    ((current - 5)..=(current + 1))
        .rev()
        .map(|y| AcademicYearOption {
            value: y.to_string(),
            label: format!("{y}-{}学年", y + 1),
        })
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum StorageMode {
    Portable,
    AppData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageInfo {
    pub mode: StorageMode,
    pub base_dir: String,
    pub config_file: String,
    pub history_file: String,
    pub grades_cache_file: String,
    pub webview_data_dir: String,
    pub log_file: String,
    pub migrated_from_legacy: bool,
}

fn default_xnm() -> String {
    current_academic_year().to_string()
}

fn default_xqm() -> String {
    default_semester_xqm()
}

fn default_interval_minutes() -> u32 {
    10
}

fn default_true() -> bool {
    true
}

fn default_theme() -> String {
    "system".to_string()
}

fn default_route_preference() -> String {
    "auto".to_string()
}

fn default_webhook_platform() -> String {
    "auto".to_string()
}

fn default_bark_group() -> String {
    "SCUT成绩助手".to_string()
}

fn default_metric_mode() -> String {
    "required_score".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default = "default_xnm", alias = "xnm")]
    pub xnm: String,
    #[serde(default = "default_xqm", alias = "xqm")]
    pub xqm: String,
    #[serde(default = "default_interval_minutes", alias = "interval_minutes")]
    pub interval_minutes: u32,
    #[serde(default = "default_route_preference", alias = "route_preference")]
    pub route_preference: String, // "auto" | "campus_direct" | "webvpn"
    #[serde(default = "default_true", alias = "notify_desktop")]
    pub notify_desktop: bool,
    #[serde(default = "default_true", alias = "notify_pushplus")]
    pub notify_pushplus: bool,
    #[serde(default, alias = "pushplus_token")]
    pub pushplus_token: String,
    #[serde(default, alias = "notify_bark")]
    pub notify_bark: bool,
    #[serde(default, alias = "bark_url")]
    pub bark_url: String,
    #[serde(default = "default_bark_group", alias = "bark_group")]
    pub bark_group: String,
    #[serde(default, alias = "bark_sound")]
    pub bark_sound: String,
    #[serde(default, alias = "notify_webhook")]
    pub notify_webhook: bool,
    #[serde(default, alias = "webhook_url")]
    pub webhook_url: String,
    #[serde(default = "default_webhook_platform", alias = "webhook_platform")]
    pub webhook_platform: String, // "auto" | "wecom" | "dingtalk" | "feishu" | "custom"
    #[serde(default = "default_true", alias = "close_to_tray")]
    pub close_to_tray: bool,
    #[serde(default, alias = "start_minimized")]
    pub start_minimized: bool,
    #[serde(default, alias = "auto_start")]
    pub auto_start: bool,
    #[serde(default = "default_theme")]
    pub theme: String, // "system" | "light" | "dark"
    #[serde(default, alias = "sidebar_collapsed")]
    pub sidebar_collapsed: bool,
    #[serde(default = "default_metric_mode", alias = "metric_mode")]
    pub metric_mode: String, // "required_score" | "all_score" | "required_gpa" | "all_gpa"
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            xnm: default_xnm(),
            xqm: default_xqm(),
            interval_minutes: default_interval_minutes(),
            route_preference: default_route_preference(),
            notify_desktop: true,
            notify_pushplus: true,
            pushplus_token: String::new(),
            notify_bark: false,
            bark_url: String::new(),
            bark_group: default_bark_group(),
            bark_sound: String::new(),
            notify_webhook: false,
            webhook_url: String::new(),
            webhook_platform: default_webhook_platform(),
            close_to_tray: true,
            start_minimized: false,
            auto_start: false,
            theme: default_theme(),
            sidebar_collapsed: false,
            metric_mode: default_metric_mode(),
        }
    }
}

impl AppConfig {
    pub fn semester_key(&self) -> String {
        semester_key(&self.xnm, &self.xqm)
    }

    pub fn semester_name(&self) -> String {
        semester_label(&self.xnm, &self.xqm)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.xnm.len() != 4 || self.xnm.parse::<i32>().is_err() {
            return Err("学年配置无效（应为 4 位年份，如 2025）".to_string());
        }
        if !matches!(self.xqm.as_str(), "3" | "12" | "16") {
            return Err("学期只能是上学期、下学期或短学期".to_string());
        }
        if !(5..=1440).contains(&self.interval_minutes) {
            return Err("查询间隔必须在 5 到 1440 分钟之间".to_string());
        }
        if !matches!(
            self.route_preference.as_str(),
            "auto" | "campus_direct" | "webvpn"
        ) {
            return Err("网络路由模式无效".to_string());
        }
        if !matches!(
            self.webhook_platform.as_str(),
            "auto" | "wecom" | "dingtalk" | "feishu" | "custom"
        ) {
            return Err("Webhook 平台类型无效".to_string());
        }
        if !matches!(
            self.metric_mode.as_str(),
            "required_score" | "all_score" | "required_gpa" | "all_gpa"
        ) {
            return Err("核心指标模式无效".to_string());
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ConnectionMode {
    Unknown,
    CampusDirect,
    WebVpn,
    Unavailable,
}

#[derive(Debug, Clone)]
pub struct RouteEndpoints {
    pub mode: ConnectionMode,
    pub key: &'static str,
    pub label: &'static str,
    pub login_button_label: &'static str,
    pub login_url: &'static str,
    pub grade_page_url: &'static str,
    pub grade_query_url: &'static str,
    pub grade_origin: &'static str,
}

pub const CAMPUS_DIRECT: RouteEndpoints = RouteEndpoints {
    mode: ConnectionMode::CampusDirect,
    key: "campus_direct",
    label: "校园网直连",
    login_button_label: "校园网登录",
    login_url: "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005&layout=default",
    grade_page_url: "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005&layout=default",
    grade_query_url: "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005",
    grade_origin: "http://jw2018.jw.scut.edu.cn",
};

pub const WEBVPN: RouteEndpoints = RouteEndpoints {
    mode: ConnectionMode::WebVpn,
    key: "webvpn",
    label: "WebVPN",
    login_button_label: "WebVPN 登录",
    login_url: "https://webvpn.scut.edu.cn/",
    grade_page_url: "https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005&layout=default",
    grade_query_url: "https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005",
    grade_origin: "https://xsjw2018-jw.webvpn.scut.edu.cn",
};

impl RouteEndpoints {
    pub fn for_mode(mode: ConnectionMode) -> Option<RouteEndpoints> {
        match mode {
            ConnectionMode::CampusDirect => Some(CAMPUS_DIRECT.clone()),
            ConnectionMode::WebVpn => Some(WEBVPN.clone()),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionStatus {
    pub mode: ConnectionMode,
    pub label: String,
    pub login_button_label: String,
    pub detecting: bool,
    pub detected_at: Option<String>,
    pub message: String,
}

impl Default for ConnectionStatus {
    fn default() -> Self {
        Self {
            mode: ConnectionMode::Unknown,
            label: "待检测".to_string(),
            login_button_label: "检测后登录".to_string(),
            detecting: false,
            detected_at: None,
            message: "正在初始化网络探测".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    pub logged_in: bool,
    pub state: String, // "unknown" | "checking" | "logging_in" | "ready" | "logged_out" | "expired" | "error"
    pub message: String,
    pub route_mode: ConnectionMode,
    pub route_label: String,
    pub checked_at: Option<String>,
}

impl AuthStatus {
    pub fn unknown() -> Self {
        Self {
            logged_in: false,
            state: "unknown".to_string(),
            message: "等待检测网络与会话".to_string(),
            route_mode: ConnectionMode::Unknown,
            route_label: "待检测".to_string(),
            checked_at: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RouteAuthMetadata {
    #[serde(default)]
    pub had_valid_session: bool,
    #[serde(default)]
    pub expiry_notified: bool,
    #[serde(default)]
    pub login_required_notified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AuthMetadata {
    #[serde(default)]
    pub version: u32,
    #[serde(default)]
    pub last_mode: String,
    #[serde(default)]
    pub routes: AuthMetadataRoutes,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AuthMetadataRoutes {
    #[serde(default)]
    pub campus_direct: RouteAuthMetadata,
    #[serde(default)]
    pub webvpn: RouteAuthMetadata,
}

impl AuthMetadata {
    pub fn for_mode_mut(&mut self, mode: ConnectionMode) -> &mut RouteAuthMetadata {
        match mode {
            ConnectionMode::CampusDirect => &mut self.routes.campus_direct,
            _ => &mut self.routes.webvpn,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScoreItem {
    pub xnm: String,
    pub xqm: String,
    pub course_name: String,
    pub score: String,
    #[serde(default)]
    pub percentage_score: Option<f64>,
    pub grade_point: String,
    pub credit: String,
    #[serde(default)]
    pub course_code: String,
    #[serde(default)]
    pub course_nature: String,
    #[serde(default)]
    pub course_category: String,
    #[serde(default)]
    pub exam_nature: String,
    #[serde(default)]
    pub department: String,
    #[serde(default)]
    pub is_degree_course: String,
    #[serde(default)]
    pub score_remark: String,
    #[serde(default)]
    pub teacher: String,
}

impl ScoreItem {
    /// 100% backward-compatible with legacy C# `ScoreItem.IdentityKey` (`xnm|xqm|courseName|score`)
    pub fn identity_key(&self) -> String {
        format!(
            "{}|{}|{}|{}",
            self.xnm.trim(),
            self.xqm.trim(),
            self.course_name.trim(),
            self.score.trim()
        )
    }

    pub fn semester_key(&self) -> String {
        semester_key(&self.xnm, &self.xqm)
    }

    pub fn numeric_credit(&self) -> Option<f64> {
        self.credit.trim().parse::<f64>().ok().filter(|v| *v > 0.0)
    }

    pub fn numeric_gp(&self) -> Option<f64> {
        self.grade_point.trim().parse::<f64>().ok()
    }

    pub fn numeric_score(&self) -> Option<f64> {
        if let Some(p) = self.percentage_score {
            if p.is_finite() {
                return Some(p);
            }
        }
        if let Ok(v) = self.score.trim().parse::<f64>() {
            return Some(v);
        }
        match self.score.trim() {
            "优秀" | "优" => Some(95.0),
            "良好" | "良" => Some(85.0),
            "中等" | "中" => Some(75.0),
            "及格" | "合格" | "通过" => Some(65.0),
            "不及格" | "不合格" | "不通过" => Some(0.0),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SemesterCacheEntry {
    pub xnm: String,
    pub xqm: String,
    pub semester_name: String,
    pub updated_at: String,
    pub scores: Vec<ScoreItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GradesCache {
    pub semesters: BTreeMap<String, SemesterCacheEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationRecord {
    pub id: String,
    pub time: String,
    pub channel: String,
    pub title: String,
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub time: String,
    pub level: String, // "info" | "success" | "warn" | "error"
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerStatus {
    pub active: bool,
    pub querying: bool,
    pub last_checked_at: Option<String>,
    pub next_check_at: Option<String>,
    pub new_score_keys: Vec<String>,
}

impl Default for SchedulerStatus {
    fn default() -> Self {
        Self {
            active: false,
            querying: false,
            last_checked_at: None,
            next_check_at: None,
            new_score_keys: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryOutcome {
    pub semester_key: String,
    pub semester_name: String,
    pub total_count: usize,
    pub added_count: usize,
    pub added_courses: Vec<String>,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncAllOutcome {
    pub semester_count: usize,
    pub total_courses: usize,
    pub synced_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub app_version: String,
    pub storage: StorageInfo,
    pub config: AppConfig,
    pub academic_years: Vec<AcademicYearOption>,
    pub connection: ConnectionStatus,
    pub auth: AuthStatus,
    pub scheduler: SchedulerStatus,
    pub grades_cache: GradesCache,
    pub notifications: Vec<NotificationRecord>,
    pub logs: Vec<LogEntry>,
}
