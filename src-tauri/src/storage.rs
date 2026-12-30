use crate::models::{
    semester_key, AppConfig, AuthMetadata, AuthMetadataRoutes, GradesCache, LogEntry,
    NotificationRecord, RouteAuthMetadata, ScoreItem, StorageInfo, StorageMode,
};
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub mode: StorageMode,
    pub base_dir: PathBuf,
    pub config_file: PathBuf,
    pub history_file: PathBuf,
    pub grades_cache_file: PathBuf,
    pub auth_state_file: PathBuf,
    pub notifications_file: PathBuf,
    pub log_file: PathBuf,
    pub webview_data_dir: PathBuf,
    pub migrated_from_legacy: bool,
}

fn has_portable_marker(dir: &Path) -> bool {
    dir.join("config.json").is_file()
        || dir.join("portable").exists()
        || dir.join("portable.flag").exists()
        || dir.join("portable.txt").exists()
        || dir.join("state").join("grade_history.json").is_file()
}

fn detect_dev_project_root(exe_dir: &Path) -> Option<PathBuf> {
    if !cfg!(debug_assertions) {
        return None;
    }
    let mut cur = Some(exe_dir);
    for _ in 0..5 {
        if let Some(dir) = cur {
            if dir.join("src-tauri").is_dir() && dir.join("package.json").is_file() {
                return Some(dir.to_path_buf());
            }
            cur = dir.parent();
        }
    }
    std::env::current_dir().ok().and_then(|cwd| {
        if cwd.join("src-tauri").is_dir() {
            Some(cwd)
        } else {
            None
        }
    })
}

fn write_atomic_json(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建目录：{e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, content).map_err(|e| format!("写入临时文件失败：{e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("替换目标文件失败：{e}"))?;
    Ok(())
}

impl AppPaths {
    pub fn resolve() -> Self {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
            .or_else(|| std::env::current_dir().ok())
            .unwrap_or_else(|| PathBuf::from("."));

        let portable_candidate = detect_dev_project_root(&exe_dir).unwrap_or(exe_dir);

        if has_portable_marker(&portable_candidate) {
            return Self {
                mode: StorageMode::Portable,
                config_file: portable_candidate.join("config.json"),
                history_file: portable_candidate.join("state").join("grade_history.json"),
                grades_cache_file: portable_candidate.join("state").join("grades-cache.json"),
                auth_state_file: portable_candidate.join("state").join("auth_state.json"),
                notifications_file: portable_candidate.join("state").join("notifications.json"),
                log_file: portable_candidate.join("state").join("app.log"),
                webview_data_dir: portable_candidate.join(".webview-data"),
                base_dir: portable_candidate,
                migrated_from_legacy: false,
            };
        }

        let app_data_root = dirs::data_local_dir()
            .unwrap_or_else(|| portable_candidate.clone())
            .join("SCUT-Score-Assistant");

        let mut paths = Self {
            mode: StorageMode::AppData,
            config_file: app_data_root.join("config.json"),
            history_file: app_data_root.join("state").join("grade_history.json"),
            grades_cache_file: app_data_root.join("state").join("grades-cache.json"),
            auth_state_file: app_data_root.join("state").join("auth_state.json"),
            notifications_file: app_data_root.join("state").join("notifications.json"),
            log_file: app_data_root.join("state").join("app.log"),
            webview_data_dir: app_data_root.join("webview-data"),
            base_dir: app_data_root,
            migrated_from_legacy: false,
        };

        if let Some(roaming) = dirs::config_dir() {
            let legacy_dir = roaming.join("SCUTScoreChecker");
            if legacy_dir.is_dir() {
                paths.migrated_from_legacy = paths.migrate_from_legacy_dir(&legacy_dir);
            }
        }

        paths
    }

    /// One-time non-destructive migration from legacy `%APPDATA%\SCUTScoreChecker`.
    pub fn migrate_from_legacy_dir(&self, legacy_dir: &Path) -> bool {
        let mut migrated = false;

        let legacy_config = legacy_dir.join("config.json");
        if !self.config_file.is_file() && legacy_config.is_file() {
            if let Ok(raw) = fs::read_to_string(&legacy_config) {
                let clean = raw.trim_start_matches('\u{feff}');
                if let Ok(cfg) = serde_json::from_str::<AppConfig>(clean) {
                    if self.save_config(&cfg).is_ok() {
                        migrated = true;
                    }
                }
            }
        }

        let legacy_history = legacy_dir.join("grade_history.json");
        if !self.history_file.is_file() && legacy_history.is_file() {
            if let Some(parent) = self.history_file.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if fs::copy(&legacy_history, &self.history_file).is_ok() {
                migrated = true;
            }
        }

        let legacy_auth = legacy_dir.join("auth_state.json");
        if !self.auth_state_file.is_file() && legacy_auth.is_file() {
            if let Ok(meta) = load_auth_metadata_from(&legacy_auth) {
                if self.save_auth_metadata(&meta).is_ok() {
                    migrated = true;
                }
            }
        }

        migrated
    }

    pub fn storage_info(&self) -> StorageInfo {
        StorageInfo {
            mode: self.mode.clone(),
            base_dir: self.base_dir.to_string_lossy().to_string(),
            config_file: self.config_file.to_string_lossy().to_string(),
            history_file: self.history_file.to_string_lossy().to_string(),
            grades_cache_file: self.grades_cache_file.to_string_lossy().to_string(),
            webview_data_dir: self.webview_data_dir.to_string_lossy().to_string(),
            log_file: self.log_file.to_string_lossy().to_string(),
            migrated_from_legacy: self.migrated_from_legacy,
        }
    }

    pub fn load_config(&self) -> AppConfig {
        if !self.config_file.is_file() {
            return AppConfig::default();
        }
        match fs::read_to_string(&self.config_file) {
            Ok(raw) => {
                let clean = raw.trim_start_matches('\u{feff}');
                serde_json::from_str::<AppConfig>(clean)
                    .ok()
                    .filter(|cfg| cfg.validate().is_ok())
                    .unwrap_or_default()
            }
            Err(_) => AppConfig::default(),
        }
    }

    pub fn save_config(&self, config: &AppConfig) -> Result<(), String> {
        config.validate()?;
        let body = serde_json::to_string_pretty(config)
            .map_err(|e| format!("序列化配置失败：{e}"))?;
        write_atomic_json(&self.config_file, &format!("{body}\n"))
    }

    pub fn load_auth_metadata(&self) -> AuthMetadata {
        load_auth_metadata_from(&self.auth_state_file).unwrap_or_default()
    }

    pub fn save_auth_metadata(&self, metadata: &AuthMetadata) -> Result<(), String> {
        let mut out = metadata.clone();
        out.version = 2;
        let body = serde_json::to_string_pretty(&out)
            .map_err(|e| format!("序列化会话元数据失败：{e}"))?;
        write_atomic_json(&self.auth_state_file, &format!("{body}\n"))
    }

    pub fn load_grades_cache(&self) -> GradesCache {
        if let Ok(raw) = fs::read_to_string(&self.grades_cache_file) {
            let clean = raw.trim_start_matches('\u{feff}');
            if let Ok(cache) = serde_json::from_str::<GradesCache>(clean) {
                return cache;
            }
        }
        GradesCache::default()
    }

    pub fn save_grades_cache(&self, cache: &GradesCache) -> Result<(), String> {
        let body = serde_json::to_string_pretty(cache)
            .map_err(|e| format!("序列化成绩缓存失败：{e}"))?;
        write_atomic_json(&self.grades_cache_file, &format!("{body}\n"))
    }

    pub fn clear_grades_cache(&self) {
        let _ = fs::remove_file(&self.grades_cache_file);
    }

    pub fn load_notifications(&self) -> Vec<NotificationRecord> {
        if let Ok(raw) = fs::read_to_string(&self.notifications_file) {
            let clean = raw.trim_start_matches('\u{feff}');
            if let Ok(list) = serde_json::from_str::<Vec<NotificationRecord>>(clean) {
                return list;
            }
        }
        Vec::new()
    }

    pub fn save_notifications(&self, records: &[NotificationRecord]) -> Result<(), String> {
        let trimmed = if records.len() > 100 {
            &records[records.len() - 100..]
        } else {
            records
        };
        let body = serde_json::to_string_pretty(trimmed)
            .map_err(|e| format!("序列化通知记录失败：{e}"))?;
        write_atomic_json(&self.notifications_file, &format!("{body}\n"))
    }

    pub fn append_log_line(&self, entry: &LogEntry) {
        if let Some(parent) = self.log_file.parent() {
            let _ = fs::create_dir_all(parent);
        }
        use std::io::Write;
        if let Ok(mut file) = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.log_file)
        {
            let _ = writeln!(
                file,
                "{} [{}] {}",
                entry.time,
                entry.level.to_uppercase(),
                entry.message
            );
        }
    }

    /// Compare incoming semester scores with `grade_history.json` (100% compatible with legacy C# format).
    /// First time a semester is seen: records baseline and returns empty (no initial spam).
    /// Subsequent queries: returns strictly newly added or changed `ScoreItem` entries.
    pub fn compare_and_update_history(
        &self,
        xnm: &str,
        xqm: &str,
        scores: &[ScoreItem],
    ) -> Vec<ScoreItem> {
        if scores.is_empty() {
            return Vec::new();
        }
        let mut data: HashMap<String, Vec<String>> = fs::read_to_string(&self.history_file)
            .ok()
            .and_then(|raw| serde_json::from_str(raw.trim_start_matches('\u{feff}')).ok())
            .unwrap_or_default();

        let key = semester_key(xnm, xqm);
        let current: BTreeSet<String> = scores.iter().map(|s| s.identity_key()).collect();

        let Some(prev_vec) = data.get(&key).filter(|v| !v.is_empty()).cloned() else {
            data.insert(key, current.into_iter().collect());
            if let Ok(body) = serde_json::to_string_pretty(&data) {
                let _ = write_atomic_json(&self.history_file, &format!("{body}\n"));
            }
            return Vec::new();
        };

        let previous: BTreeSet<String> = prev_vec.into_iter().collect();
        let added_keys: BTreeSet<String> = current.difference(&previous).cloned().collect();

        if current != previous {
            data.insert(key, current.into_iter().collect());
            if let Ok(body) = serde_json::to_string_pretty(&data) {
                let _ = write_atomic_json(&self.history_file, &format!("{body}\n"));
            }
        }

        scores
            .iter()
            .filter(|item| added_keys.contains(&item.identity_key()))
            .cloned()
            .collect()
    }
}

/// Supports both legacy v1 top-level `had_valid_session`/`expiry_notified` and v2 `routes` format.
pub fn load_auth_metadata_from(path: &Path) -> Result<AuthMetadata, String> {
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let clean = raw.trim_start_matches('\u{feff}');
    let val: serde_json::Value = serde_json::from_str(clean).map_err(|e| e.to_string())?;

    if val.get("routes").is_some() {
        return serde_json::from_value::<AuthMetadata>(val).map_err(|e| e.to_string());
    }

    // Legacy v1 migration
    let had_valid = val
        .get("had_valid_session")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let expiry_notified = val
        .get("expiry_notified")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    Ok(AuthMetadata {
        version: 2,
        last_mode: if had_valid || expiry_notified {
            "webvpn".to_string()
        } else {
            String::new()
        },
        routes: AuthMetadataRoutes {
            campus_direct: RouteAuthMetadata::default(),
            webvpn: RouteAuthMetadata {
                had_valid_session: had_valid,
                expiry_notified,
                login_required_notified: false,
            },
        },
    })
}

pub fn write_atomic_text_with_bom(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建目标目录：{e}"))?;
    }
    let tmp = path.with_extension("export.tmp");
    fs::write(&tmp, format!("\u{feff}{content}")).map_err(|e| format!("写入文件失败：{e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("保存文件失败：{e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_paths(dir: &Path) -> AppPaths {
        AppPaths {
            mode: StorageMode::Portable,
            base_dir: dir.to_path_buf(),
            config_file: dir.join("config.json"),
            history_file: dir.join("state").join("grade_history.json"),
            grades_cache_file: dir.join("state").join("grades-cache.json"),
            auth_state_file: dir.join("state").join("auth_state.json"),
            notifications_file: dir.join("state").join("notifications.json"),
            log_file: dir.join("state").join("app.log"),
            webview_data_dir: dir.join(".webview-data"),
            migrated_from_legacy: false,
        }
    }

    #[test]
    fn grade_history_baselines_first_run_and_detects_new_scores() {
        let dir = tempfile::tempdir().unwrap();
        let paths = temp_paths(dir.path());
        let first = vec![ScoreItem {
            xnm: "2025".into(),
            xqm: "12".into(),
            course_name: "微积分II".into(),
            score: "95".into(),
            percentage_score: Some(95.0),
            grade_point: "4.0".into(),
            credit: "5.0".into(),
            course_code: String::new(),
            course_nature: "必修".into(),
            course_category: String::new(),
            exam_nature: "正常考试".into(),
            department: String::new(),
            is_degree_course: String::new(),
            score_remark: String::new(),
            teacher: String::new(),
        }];

        // First query establishes baseline -> 0 added
        let added1 = paths.compare_and_update_history("2025", "12", &first);
        assert!(added1.is_empty());

        // Identical second query -> 0 added
        let added2 = paths.compare_and_update_history("2025", "12", &first);
        assert!(added2.is_empty());

        // Third query adds a new course -> returns only the new course
        let mut third = first.clone();
        third.push(ScoreItem {
            course_name: "机器学习".into(),
            score: "92".into(),
            percentage_score: Some(92.0),
            grade_point: "4.0".into(),
            credit: "3.0".into(),
            ..first[0].clone()
        });
        let added3 = paths.compare_and_update_history("2025", "12", &third);
        assert_eq!(added3.len(), 1);
        assert_eq!(added3[0].course_name, "机器学习");
    }

    #[test]
    fn migrates_legacy_v1_config_history_and_auth_metadata() {
        let legacy_dir = tempfile::tempdir().unwrap();
        let target_dir = tempfile::tempdir().unwrap();

        fs::write(
            legacy_dir.path().join("config.json"),
            r#"{"xnm":"2025","xqm":"12","interval_minutes":15,"notify_pushplus":true,"notify_desktop":false,"start_minimized":true,"pushplus_token":"abc123"}"#,
        )
        .unwrap();
        fs::write(
            legacy_dir.path().join("grade_history.json"),
            r#"{"2025-12":["2025|12|微积分II|95"]}"#,
        )
        .unwrap();
        fs::write(
            legacy_dir.path().join("auth_state.json"),
            r#"{"had_valid_session":true,"expiry_notified":false}"#,
        )
        .unwrap();

        let paths = temp_paths(target_dir.path());
        assert!(paths.migrate_from_legacy_dir(legacy_dir.path()));

        let cfg = paths.load_config();
        assert_eq!(cfg.xnm, "2025");
        assert_eq!(cfg.xqm, "12");
        assert_eq!(cfg.interval_minutes, 15);
        assert_eq!(cfg.pushplus_token, "abc123");
        assert!(cfg.start_minimized);
        assert!(!cfg.notify_desktop);

        let meta = paths.load_auth_metadata();
        assert_eq!(meta.last_mode, "webvpn");
        assert!(meta.routes.webvpn.had_valid_session);

        // Migrated history prevents duplicate push for 微积分II
        let scores = vec![ScoreItem {
            xnm: "2025".into(),
            xqm: "12".into(),
            course_name: "微积分II".into(),
            score: "95".into(),
            percentage_score: Some(95.0),
            grade_point: "4.0".into(),
            credit: "5.0".into(),
            course_code: String::new(),
            course_nature: String::new(),
            course_category: String::new(),
            exam_nature: String::new(),
            department: String::new(),
            is_degree_course: String::new(),
            score_remark: String::new(),
            teacher: String::new(),
        }];
        assert!(paths
            .compare_and_update_history("2025", "12", &scores)
            .is_empty());
    }
}
