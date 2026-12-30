use crate::auth::{ensure_session_and_fetch, AuthFlowError};
use crate::models::{
    now_iso, now_shanghai, semester_key, semester_label, QueryOutcome, ScoreItem,
    SemesterCacheEntry, SyncAllOutcome,
};
use crate::notifier;
use crate::AppState;
use chrono::Duration as ChronoDuration;
use std::collections::BTreeMap;
use std::sync::atomic::Ordering;
use tauri::AppHandle;

pub async fn store_semester_scores(
    app: &AppHandle,
    state: &AppState,
    xnm: &str,
    xqm: &str,
    scores: Vec<ScoreItem>,
    notify_on_new: bool,
) -> QueryOutcome {
    let sem_key = semester_key(xnm, xqm);
    let sem_name = semester_label(xnm, xqm);
    let checked_at = now_iso();

    {
        let mut cache = state.grades_cache.write().await;
        cache.semesters.insert(
            sem_key.clone(),
            SemesterCacheEntry {
                xnm: xnm.to_string(),
                xqm: xqm.to_string(),
                semester_name: sem_name.clone(),
                updated_at: checked_at.clone(),
                scores: scores.clone(),
            },
        );
        let _ = state.paths.save_grades_cache(&cache);
    }

    let added = state
        .paths
        .compare_and_update_history(xnm, xqm, &scores);
    let added_courses: Vec<String> = added.iter().map(|s| s.course_name.clone()).collect();
    let added_keys: Vec<String> = added.iter().map(|s| s.identity_key()).collect();

    {
        let mut sched = state.scheduler.write().await;
        sched.last_checked_at = Some(checked_at.clone());
        if !added_keys.is_empty() {
            sched.new_score_keys = added_keys;
        }
    }

    if !added.is_empty() {
        state
            .push_log(
                "success",
                format!(
                    "检测到 {} 门新成绩（{}）：{}",
                    added.len(),
                    sem_name,
                    added_courses.join("、")
                ),
            )
            .await;
        if notify_on_new {
            let cfg = state.config.read().await.clone();
            let records = notifier::dispatch_new_scores(&cfg, &sem_name, &added, &scores).await;
            state.push_notifications(records).await;
        }
    } else {
        state
            .push_log(
                "info",
                format!("查询完成：{} 共 {} 门课程，暂无新增成绩", sem_name, scores.len()),
            )
            .await;
    }

    state.emit_snapshot(app).await;

    QueryOutcome {
        semester_key: sem_key,
        semester_name: sem_name,
        total_count: scores.len(),
        added_count: added.len(),
        added_courses,
        checked_at,
    }
}

pub async fn query_semester(
    app: &AppHandle,
    state: &AppState,
    target_xnm: Option<String>,
    target_xqm: Option<String>,
    interactive: bool,
    from_scheduler: bool,
) -> Result<QueryOutcome, String> {
    if state
        .query_running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("上一项查询正在进行中，请稍候".to_string());
    }

    {
        state.scheduler.write().await.querying = true;
    }
    state.emit_snapshot(app).await;

    let cfg = state.config.read().await.clone();
    let xnm = target_xnm.unwrap_or_else(|| cfg.xnm.clone());
    let xqm = target_xqm.unwrap_or_else(|| cfg.xqm.clone());

    let result = match ensure_session_and_fetch(
        app,
        state,
        &xnm,
        &xqm,
        200,
        interactive,
        from_scheduler,
    )
    .await
    {
        Ok((_route, _cookie, scores)) => {
            let outcome = store_semester_scores(app, state, &xnm, &xqm, scores, true).await;
            Ok(outcome)
        }
        Err(AuthFlowError::AuthRequired(msg)) => {
            if from_scheduler {
                pause_scheduler_internal(app, state).await;
            }
            Err(msg)
        }
        Err(AuthFlowError::NetworkUnavailable(msg)) => {
            state
                .push_log(
                    "warn",
                    if from_scheduler {
                        format!("{msg}，定时查询将在下一周期自动重试")
                    } else {
                        msg.clone()
                    },
                )
                .await;
            Err(msg)
        }
        Err(AuthFlowError::Cancelled(msg)) => Err(msg),
        Err(AuthFlowError::Other(msg)) => {
            state.push_log("error", format!("成绩查询失败：{msg}")).await;
            Err(msg)
        }
    };

    state.query_running.store(false, Ordering::SeqCst);
    {
        let mut sched = state.scheduler.write().await;
        sched.querying = false;
        if sched.active {
            let interval = state.config.read().await.interval_minutes as i64;
            sched.next_check_at = Some((now_shanghai() + ChronoDuration::minutes(interval)).to_rfc3339());
        }
    }
    state.emit_snapshot(app).await;
    result
}

pub async fn sync_all_semesters(app: &AppHandle, state: &AppState) -> Result<SyncAllOutcome, String> {
    if state
        .query_running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("当前已有查询任务在运行，请稍候".to_string());
    }

    {
        state.scheduler.write().await.querying = true;
    }
    state.push_log("info", "开始一键同步全部学期成绩...").await;
    state.emit_snapshot(app).await;

    let result = match ensure_session_and_fetch(app, state, "", "", 500, true, false).await {
        Ok((_route, _cookie, all_scores)) => {
            let synced_at = now_iso();
            let mut grouped: BTreeMap<(String, String), Vec<ScoreItem>> = BTreeMap::new();
            for item in all_scores {
                if item.xnm.is_empty() || item.xqm.is_empty() {
                    continue;
                }
                grouped
                    .entry((item.xnm.clone(), item.xqm.clone()))
                    .or_default()
                    .push(item);
            }

            let sem_count = grouped.len();
            let mut total_courses = 0usize;
            let cfg = state.config.read().await.clone();

            {
                let mut cache = state.grades_cache.write().await;
                for ((xnm, xqm), scores) in &grouped {
                    total_courses += scores.len();
                    let key = semester_key(xnm, xqm);
                    let name = semester_label(xnm, xqm);
                    cache.semesters.insert(
                        key,
                        SemesterCacheEntry {
                            xnm: xnm.clone(),
                            xqm: xqm.clone(),
                            semester_name: name,
                            updated_at: synced_at.clone(),
                            scores: scores.clone(),
                        },
                    );
                }
                let _ = state.paths.save_grades_cache(&cache);
            }

            // Update baseline/diff for currently monitored semester too
            if let Some(monitored_scores) = grouped.get(&(cfg.xnm.clone(), cfg.xqm.clone())) {
                let added = state
                    .paths
                    .compare_and_update_history(&cfg.xnm, &cfg.xqm, monitored_scores);
                if !added.is_empty() {
                    let sem_name = cfg.semester_name();
                    let keys: Vec<String> = added.iter().map(|s| s.identity_key()).collect();
                    state.scheduler.write().await.new_score_keys = keys;
                    let records =
                        notifier::dispatch_new_scores(&cfg, &sem_name, &added, monitored_scores)
                            .await;
                    state.push_notifications(records).await;
                }
            }

            state.scheduler.write().await.last_checked_at = Some(synced_at.clone());
            state
                .push_log(
                    "success",
                    format!("全学期同步完成：共 {sem_count} 个学期，{total_courses} 门课程"),
                )
                .await;

            Ok(SyncAllOutcome {
                semester_count: sem_count,
                total_courses,
                synced_at,
            })
        }
        Err(err) => {
            let msg = err.to_string();
            state
                .push_log("warn", format!("同步全部学期未完成：{msg}"))
                .await;
            Err(msg)
        }
    };

    state.query_running.store(false, Ordering::SeqCst);
    state.scheduler.write().await.querying = false;
    state.emit_snapshot(app).await;
    result
}

pub async fn pause_scheduler_internal(app: &AppHandle, state: &AppState) {
    {
        let mut sched = state.scheduler.write().await;
        if !sched.active {
            return;
        }
        sched.active = false;
        sched.next_check_at = None;
    }
    state.push_log("info", "定时查询已暂停").await;
    crate::update_tray_state(app, state).await;
    state.emit_snapshot(app).await;
}

pub async fn toggle_scheduler(app: &AppHandle, state: &AppState) -> Result<bool, String> {
    let currently_active = state.scheduler.read().await.active;
    if currently_active {
        pause_scheduler_internal(app, state).await;
        return Ok(false);
    }

    let logged_in = state.auth_status.read().await.logged_in;
    if !logged_in {
        // Guide seamlessly: run interactive query first so login completes smoothly
        query_semester(app, state, None, None, true, false).await?;
    }

    let interval = state.config.read().await.interval_minutes as i64;
    let next_at = (now_shanghai() + ChronoDuration::minutes(interval)).to_rfc3339();
    {
        let mut sched = state.scheduler.write().await;
        sched.active = true;
        sched.next_check_at = Some(next_at);
    }
    state
        .push_log("success", format!("已开启定时查询，每 {interval} 分钟自动检测一次"))
        .await;
    crate::update_tray_state(app, state).await;
    state.emit_snapshot(app).await;

    // Trigger an immediate fresh poll in background if we were already logged in
    if logged_in {
        let app_clone = app.clone();
        let state_clone = state.clone();
        tauri::async_runtime::spawn(async move {
            let _ = query_semester(&app_clone, &state_clone, None, None, false, true).await;
        });
    }

    Ok(true)
}

pub async fn reschedule_if_active(app: &AppHandle, state: &AppState) {
    let interval = state.config.read().await.interval_minutes as i64;
    let mut changed = false;
    {
        let mut sched = state.scheduler.write().await;
        if sched.active {
            sched.next_check_at =
                Some((now_shanghai() + ChronoDuration::minutes(interval)).to_rfc3339());
            changed = true;
        }
    }
    if changed {
        state.emit_snapshot(app).await;
    }
}

pub fn spawn_background_ticker(app: AppHandle, state: AppState) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(5));
        loop {
            interval.tick().await;
            let should_run = {
                let sched = state.scheduler.read().await;
                if !sched.active || sched.querying {
                    false
                } else if let Some(next_str) = &sched.next_check_at {
                    chrono::DateTime::parse_from_rfc3339(next_str)
                        .map(|dt| now_shanghai() >= dt)
                        .unwrap_or(false)
                } else {
                    false
                }
            };

            if should_run {
                let _ = query_semester(&app, &state, None, None, false, true).await;
            }
        }
    });
}
