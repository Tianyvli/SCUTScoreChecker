import {
  AlertCircle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Wifi,
  WifiOff
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  AcademicYearOption,
  AppConfig,
  AuthStatus,
  ConnectionStatus,
  GradesCache,
  LogEntry,
  NavTab,
  NotificationRecord,
  SchedulerStatus
} from '../types';
import {
  type ScoreSortSpec,
  computeMetrics,
  filterScoresByMode,
  formatCountdown,
  formatPrimaryMetric,
  formatShortTime,
  formatTime,
  getMetricDescriptor,
  scoreIdentityKey,
  scoreTone,
  semesterKey,
  semesterLabel,
  sortKeyToSpec,
  sortScoreItems,
  sortSpecToKey,
  toggleSortSpec
} from '../utils/grades';
import { SortableTh } from './SortableTh';

interface MonitorViewProps {
  config: AppConfig;
  academicYears: AcademicYearOption[];
  connection: ConnectionStatus;
  auth: AuthStatus;
  scheduler: SchedulerStatus;
  gradesCache: GradesCache;
  logs: LogEntry[];
  notifications: NotificationRecord[];
  busy: boolean;
  onUpdateConfig: (patch: Partial<AppConfig>) => Promise<void>;
  onQueryNow: () => Promise<void>;
  onSyncAll: () => Promise<void>;
  onToggleScheduler: () => Promise<void>;
  onRedetect: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
}

const INTERVAL_PRESETS = [5, 10, 15, 30, 60];

export function MonitorView({
  config,
  academicYears,
  connection,
  auth,
  scheduler,
  gradesCache,
  logs,
  notifications,
  busy,
  onUpdateConfig,
  onQueryNow,
  onSyncAll,
  onToggleScheduler,
  onRedetect,
  onNavigate
}: MonitorViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [customInterval, setCustomInterval] = useState(String(config.intervalMinutes));
  const [sort, setSort] = useState<ScoreSortSpec>({ field: 'default', dir: 'desc' });

  useEffect(() => {
    setCustomInterval(String(config.intervalMinutes));
  }, [config.intervalMinutes]);

  useEffect(() => {
    if (!scheduler.active) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [scheduler.active]);

  const currentSemKey = semesterKey(config.xnm, config.xqm);
  const currentSemName = semesterLabel(config.xnm, config.xqm);
  const currentEntry = gradesCache.semesters[currentSemKey];
  const currentScores = currentEntry?.scores ?? [];
  const sortedCurrentScores = useMemo(
    () => sortScoreItems(currentScores, sort),
    [currentScores, sort]
  );
  const allTermMetrics = useMemo(() => computeMetrics(currentScores), [currentScores]);
  const scopedTermMetrics = useMemo(
    () => computeMetrics(filterScoresByMode(currentScores, config.metricMode)),
    [currentScores, config.metricMode]
  );
  const metricDesc = getMetricDescriptor(config.metricMode);
  const newKeySet = useMemo(() => new Set(scheduler.newScoreKeys), [scheduler.newScoreKeys]);

  const recentLogs = useMemo(() => logs.slice(-6).reverse(), [logs]);
  const latestNotification = notifications.length > 0 ? notifications[notifications.length - 1] : null;

  const commitCustomInterval = () => {
    const n = Math.round(Number(customInterval));
    if (Number.isFinite(n) && n >= 5 && n <= 1440 && n !== config.intervalMinutes) {
      void onUpdateConfig({ intervalMinutes: n });
    } else {
      setCustomInterval(String(config.intervalMinutes));
    }
  };

  const routeBadgeClass =
    connection.mode === 'campus_direct'
      ? 'route-pill campus'
      : connection.mode === 'web_vpn'
        ? 'route-pill webvpn'
        : connection.mode === 'unavailable'
          ? 'route-pill offline'
          : 'route-pill checking';

  return (
    <div className="view-shell">
      <header className="view-header">
        <div>
          <div className="header-title-row">
            <h1>监控总览</h1>
            <button
              type="button"
              className={routeBadgeClass}
              onClick={onRedetect}
              disabled={connection.detecting || busy}
              title={`${connection.message}（点击重新检测网络）`}
            >
              {connection.mode === 'unavailable' ? (
                <WifiOff size={12.5} />
              ) : (
                <Wifi size={12.5} />
              )}
              <span>{connection.detecting ? '探测网络中...' : connection.label}</span>
              <RefreshCw size={11.5} className={connection.detecting ? 'spin' : ''} />
            </button>
          </div>
          <p className="view-subtitle">
            自动识别校园网直连与 WebVPN，后台定时检测出分并通过多渠道第一时间提醒。
          </p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className={`btn ${scheduler.active ? 'danger-soft' : 'secondary'}`}
            disabled={busy}
            onClick={onToggleScheduler}
          >
            {scheduler.active ? <Pause size={14.5} /> : <Play size={14.5} />}
            <span>{scheduler.active ? '暂停定时' : '开启定时'}</span>
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={onQueryNow}
          >
            <RefreshCw size={14.5} className={scheduler.querying ? 'spin' : ''} />
            <span>{scheduler.querying ? '查询中...' : '立即查询'}</span>
          </button>
        </div>
      </header>

      <div className="view-body">
        <div className="content-stack">
          {auth.state === 'expired' && (
            <div className="apple-banner warn">
              <AlertCircle size={16} />
              <div className="banner-copy">
                <strong>{auth.message}</strong>
                <span>后台定时查询已自动暂停，点击“立即查询”或左下角登录按钮可一键重新认证。</span>
              </div>
              <button type="button" className="btn-xs primary" onClick={onQueryNow}>
                重新认证并查询
              </button>
            </div>
          )}

          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">监控学期</span>
              <strong className="kpi-value compact">{currentSemName}</strong>
              <span className="kpi-meta">
                {currentEntry ? `缓存更新于 ${formatShortTime(currentEntry.updatedAt)}` : '尚未拉取本学期'}
              </span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">{metricDesc.termPrefix}</span>
              <strong className="kpi-value accent">
                {formatPrimaryMetric(scopedTermMetrics, config.metricMode)}
              </strong>
              <span className="kpi-meta">
                {scopedTermMetrics.count > 0
                  ? `${metricDesc.scope === 'required' ? '必修 ' : ''}${scopedTermMetrics.count} 门 · ${scopedTermMetrics.totalCredits.toFixed(1)} 学分`
                  : allTermMetrics.count > 0
                    ? `本学期共 ${allTermMetrics.count} 门（无必修课）`
                    : '出分后自动计算'}
              </span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">最近查询</span>
              <strong className="kpi-value">
                {formatShortTime(scheduler.lastCheckedAt, '尚未查询')}
              </strong>
              <span className="kpi-meta">
                {scheduler.newScoreKeys.length > 0
                  ? `最新发现 ${scheduler.newScoreKeys.length} 门新成绩`
                  : auth.loggedIn
                    ? '会话状态正常'
                    : auth.message}
              </span>
            </div>

            <div className={`kpi-card ${scheduler.active ? 'active-ring' : ''}`}>
              <span className="kpi-label">定时监控</span>
              <strong className={`kpi-value ${scheduler.active ? 'green' : ''}`}>
                {scheduler.active ? formatCountdown(scheduler.nextCheckAt, nowMs) : '未开启'}
              </strong>
              <span className="kpi-meta">
                {scheduler.active
                  ? `每 ${config.intervalMinutes} 分钟自动轮询 · 下次 ${formatShortTime(scheduler.nextCheckAt)}`
                  : `间隔已设为 ${config.intervalMinutes} 分钟`}
              </span>
            </div>
          </div>

          <div className="group-section">
            <div className="group-caption-row">
              <span className="group-caption">监控配置</span>
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={onSyncAll}
              >
                <Layers size={13} />
                <span>一键同步全部学期档案</span>
              </button>
            </div>
            <section className="apple-group">
              <div className="apple-row kv-row">
                <div className="row-label-col">
                  <strong>学年与学期</strong>
                  <span>选择定时监控与“立即查询”的目标学期，切换后立即生效</span>
                </div>
                <div className="inline-controls">
                  <select
                    aria-label="选择学年"
                    className="apple-select"
                    value={config.xnm}
                    onChange={(e) => void onUpdateConfig({ xnm: e.target.value })}
                  >
                    {academicYears.map((y) => (
                      <option key={y.value} value={y.value}>
                        {y.label}
                      </option>
                    ))}
                  </select>
                  <div className="segmented-control" role="radiogroup" aria-label="选择学期">
                    {[
                      { id: '3', label: '上学期' },
                      { id: '12', label: '下学期' },
                      { id: '16', label: '短学期' }
                    ].map((term) => (
                      <button
                        key={term.id}
                        type="button"
                        role="radio"
                        aria-checked={config.xqm === term.id}
                        className={`seg-btn ${config.xqm === term.id ? 'active' : ''}`}
                        onClick={() => void onUpdateConfig({ xqm: term.id })}
                      >
                        {term.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="apple-row kv-row">
                <div className="row-label-col">
                  <strong>轮询间隔</strong>
                  <span>建议设置 10–30 分钟，避免频繁请求教务系统（范围 5–1440 分钟）</span>
                </div>
                <div className="inline-controls">
                  <div className="chip-row">
                    {INTERVAL_PRESETS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        className={`chip-btn ${config.intervalMinutes === mins ? 'active' : ''}`}
                        onClick={() => void onUpdateConfig({ intervalMinutes: mins })}
                      >
                        {mins}分
                      </button>
                    ))}
                  </div>
                  <div className="unit-input">
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      value={customInterval}
                      onChange={(e) => setCustomInterval(e.target.value)}
                      onBlur={commitCustomInterval}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitCustomInterval();
                      }}
                      aria-label="自定义查询间隔分钟数"
                    />
                    <span>分钟</span>
                  </div>
                </div>
              </div>

              <div className="apple-row kv-row">
                <div className="row-label-col">
                  <strong>网络路线策略</strong>
                  <span>默认自动探测（同时可达时优先校园网直连）；遇校园代理异常可手动指定</span>
                </div>
                <div className="segmented-control" role="radiogroup" aria-label="网络路线策略">
                  {(
                    [
                      { id: 'auto', label: '自动探测' },
                      { id: 'campus_direct', label: '校园网直连' },
                      { id: 'webvpn', label: '仅 WebVPN' }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={config.routePreference === opt.id}
                      className={`seg-btn ${config.routePreference === opt.id ? 'active' : ''}`}
                      onClick={() => void onUpdateConfig({ routePreference: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          <div className="group-section">
            <div className="group-caption-row">
              <span className="group-caption">
                当前监控学期成绩（{currentScores.length} 门）
              </span>
              <div className="inline-links">
                {currentScores.length > 1 && (
                  <select
                    aria-label="当前学期成绩排序"
                    className="apple-select compact"
                    value={sortSpecToKey(sort)}
                    onChange={(e) => setSort(sortKeyToSpec(e.target.value))}
                  >
                    <option value="default">默认排序</option>
                    <option value="score:desc">成绩从高到低</option>
                    <option value="score:asc">成绩从低到高</option>
                    <option value="gp:desc">绩点从高到低</option>
                    <option value="gp:asc">绩点从低到高</option>
                    <option value="credit:desc">学分从高到低</option>
                    <option value="credit:asc">学分从低到高</option>
                    <option value="courseName:asc">课程名 A–Z</option>
                  </select>
                )}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => onNavigate('grades')}
                >
                  <span>进入成绩档案</span>
                  <ArrowRight size={13} />
                </button>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => onNavigate('analytics')}
                >
                  <Sparkles size={13} />
                  <span>{metricDesc.shortLabel}分析与模拟</span>
                </button>
              </div>
            </div>

            <section className="apple-group">
              {currentScores.length === 0 ? (
                <div className="empty-state compact">
                  <Clock size={26} strokeWidth={1.6} />
                  <strong>{currentSemName} 暂无缓存成绩</strong>
                  <p>点击右上角“立即查询”将自动完成登录校验并拉取本学期最新成绩。</p>
                </div>
              ) : (
                <div className="table-scroll">
                  <table className="apple-table">
                    <thead>
                      <tr>
                        <SortableTh
                          label="课程名称"
                          field="courseName"
                          sort={sort}
                          onToggle={(f) => setSort((s) => toggleSortSpec(s, f))}
                        />
                        <SortableTh
                          label="性质"
                          field="nature"
                          sort={sort}
                          onToggle={(f) => setSort((s) => toggleSortSpec(s, f))}
                        />
                        <SortableTh
                          label="成绩"
                          field="score"
                          sort={sort}
                          align="right"
                          onToggle={(f) => setSort((s) => toggleSortSpec(s, f))}
                        />
                        <SortableTh
                          label="绩点"
                          field="gp"
                          sort={sort}
                          align="right"
                          onToggle={(f) => setSort((s) => toggleSortSpec(s, f))}
                        />
                        <SortableTh
                          label="学分"
                          field="credit"
                          sort={sort}
                          align="right"
                          onToggle={(f) => setSort((s) => toggleSortSpec(s, f))}
                        />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedCurrentScores.map((item, idx) => {
                        const key = scoreIdentityKey(item);
                        const isNew = newKeySet.has(key);
                        const tone = scoreTone(item);
                        return (
                          <tr key={`${key}-${idx}`} className={isNew ? 'row-highlight' : ''}>
                            <td>
                              <div className="course-cell">
                                <span className="course-name">{item.courseName}</span>
                                {isNew && <span className="badge-new">新出分</span>}
                              </div>
                              {(item.courseCode || item.department) && (
                                <div className="course-sub">
                                  {[item.courseCode, item.department].filter(Boolean).join(' · ')}
                                </div>
                              )}
                            </td>
                            <td>
                              {item.courseNature ? (
                                <span className="nature-pill">{item.courseNature}</span>
                              ) : (
                                <span className="muted-dash">—</span>
                              )}
                            </td>
                            <td className="num">
                              <span className={`score-pill tone-${tone}`}>{item.score}</span>
                            </td>
                            <td className="num mono">{item.gradePoint || '—'}</td>
                            <td className="num mono">{item.credit || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <div className="two-col-cards">
            <div className="group-section">
              <div className="group-caption-row">
                <span className="group-caption">近期活动</span>
                <button type="button" className="link-btn" onClick={() => onNavigate('logs')}>
                  <span>查看完整控制台</span>
                  <ArrowRight size={13} />
                </button>
              </div>
              <section className="apple-group console-mini">
                {recentLogs.length === 0 ? (
                  <div className="console-empty">暂无运行日志</div>
                ) : (
                  recentLogs.map((entry, idx) => (
                    <div key={`${entry.time}-${idx}`} className="console-row">
                      <span className={`console-dot level-${entry.level}`} />
                      <span className="console-time">{formatTime(entry.time)}</span>
                      <span className="console-msg">{entry.message}</span>
                    </div>
                  ))
                )}
              </section>
            </div>

            <div className="group-section">
              <div className="group-caption-row">
                <span className="group-caption">推送通道状态</span>
                <button type="button" className="link-btn" onClick={() => onNavigate('settings')}>
                  <span>管理通知渠道</span>
                  <ArrowRight size={13} />
                </button>
              </div>
              <section className="apple-group">
                <div className="apple-row channel-summary-row">
                  <div className="channel-pills">
                    <span className={`channel-tag ${config.notifyDesktop ? 'on' : ''}`}>
                      桌面通知
                    </span>
                    <span
                      className={`channel-tag ${config.notifyPushplus && config.pushplusToken ? 'on' : ''}`}
                    >
                      PushPlus
                    </span>
                    <span
                      className={`channel-tag ${config.notifyBark && config.barkUrl ? 'on' : ''}`}
                    >
                      Bark
                    </span>
                    <span
                      className={`channel-tag ${config.notifyWebhook && config.webhookUrl ? 'on' : ''}`}
                    >
                      Webhook
                    </span>
                  </div>
                </div>
                <div className="apple-row">
                  {latestNotification ? (
                    <div className="last-notify-box">
                      {latestNotification.ok ? (
                        <CheckCircle2 size={15} className="text-green" />
                      ) : (
                        <Bell size={15} className="text-orange" />
                      )}
                      <div className="last-notify-copy">
                        <strong>
                          最近推送 · {latestNotification.channel}（
                          {latestNotification.ok ? '成功' : '失败'}）
                        </strong>
                        <span>
                          {formatShortTime(latestNotification.time)} · {latestNotification.title} —{' '}
                          {latestNotification.message}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="last-notify-box">
                      <Bell size={15} className="text-muted" />
                      <div className="last-notify-copy">
                        <strong>暂无推送记录</strong>
                        <span>检测到新成绩或会话失效时，将自动按已启用渠道发送提醒。</span>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
