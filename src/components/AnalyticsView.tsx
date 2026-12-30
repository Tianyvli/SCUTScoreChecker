import {
  BarChart3,
  Calculator,
  CheckSquare,
  Layers,
  RotateCcw,
  Square,
  TrendingUp
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { GradesCache, MetricMode, ScoreItem } from '../types';
import {
  METRIC_MODES,
  type ScoreSortSpec,
  allCachedScores,
  computeMetrics,
  computeNatureBreakdown,
  computeScoreDistribution,
  computeSemesterTrends,
  filterScoresByMode,
  getMetricDescriptor,
  isRequiredCourse,
  parseNumericGp,
  parseNumericScore,
  scoreIdentityKey,
  semesterShortLabel,
  sortKeyToSpec,
  sortScoreItems,
  sortSpecToKey,
  sortedSemesters,
  toggleSortSpec
} from '../utils/grades';
import { SortableTh } from './SortableTh';

interface AnalyticsViewProps {
  gradesCache: GradesCache;
  metricMode: MetricMode;
  busy: boolean;
  onChangeMetricMode: (mode: MetricMode) => Promise<void>;
  onSyncAll: () => Promise<void>;
}

const NATURE_COLORS = ['#007AFF', '#34C759', '#5856D6', '#FF9500', '#AF52DE', '#5AC8FA'];

export function AnalyticsView({
  gradesCache,
  metricMode,
  busy,
  onChangeMetricMode,
  onSyncAll
}: AnalyticsViewProps) {
  const desc = getMetricDescriptor(metricMode);
  const isScoreMode = desc.kind === 'score';
  const isRequiredScope = desc.scope === 'required';

  const allScores = useMemo(() => allCachedScores(gradesCache), [gradesCache]);
  const scopedScores = useMemo(
    () => filterScoresByMode(allScores, metricMode),
    [allScores, metricMode]
  );
  const semesters = useMemo(() => sortedSemesters(gradesCache, true), [gradesCache]);

  const allMetrics = useMemo(() => computeMetrics(allScores), [allScores]);
  const scopedMetrics = useMemo(() => computeMetrics(scopedScores), [scopedScores]);
  const trends = useMemo(
    () => computeSemesterTrends(gradesCache, metricMode),
    [gradesCache, metricMode]
  );
  const distribution = useMemo(() => computeScoreDistribution(scopedScores), [scopedScores]);
  const natureBreakdown = useMemo(() => computeNatureBreakdown(allScores), [allScores]);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Interactive What-If Simulator state (adapts automatically to required/all & score/GPA mode)
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(new Set());
  const [gpOverrides, setGpOverrides] = useState<Record<string, number>>({});
  const [scoreOverrides, setScoreOverrides] = useState<Record<string, number>>({});
  const [simSemFilter, setSimSemFilter] = useState<string>('ALL');
  const [simSort, setSimSort] = useState<ScoreSortSpec>({ field: 'default', dir: 'desc' });

  // When switching between required vs all scope, reset simulator inclusion baseline to match
  useEffect(() => {
    const next = new Set<string>();
    if (isRequiredScope) {
      for (const s of allScores) {
        if (!isRequiredCourse(s)) next.add(scoreIdentityKey(s));
      }
    }
    setExcludedKeys(next);
  }, [isRequiredScope, allScores]);

  const visibleSimScores = useMemo(() => {
    const base =
      simSemFilter === 'ALL'
        ? allScores
        : allScores.filter((s) => `${s.xnm}-${s.xqm}` === simSemFilter);
    return sortScoreItems(base, simSort);
  }, [allScores, simSemFilter, simSort]);

  const includedSimScores = useMemo(
    () => allScores.filter((s) => !excludedKeys.has(scoreIdentityKey(s))),
    [allScores, excludedKeys]
  );

  const simulated = useMemo(
    () => computeMetrics(includedSimScores, gpOverrides, scoreOverrides),
    [includedSimScores, gpOverrides, scoreOverrides]
  );

  const baselinePrimaryVal = isScoreMode
    ? scopedMetrics.weightedScore
    : scopedMetrics.weightedGpa;
  const simulatedPrimaryVal = isScoreMode
    ? simulated.weightedScore
    : simulated.weightedGpa;
  const primaryDelta =
    baselinePrimaryVal !== null && simulatedPrimaryVal !== null
      ? simulatedPrimaryVal - baselinePrimaryVal
      : null;

  const baselineExcludedCount = isRequiredScope
    ? allScores.filter((s) => !isRequiredCourse(s)).length
    : 0;
  const isSimModified =
    excludedKeys.size !== baselineExcludedCount ||
    Object.keys(gpOverrides).length > 0 ||
    Object.keys(scoreOverrides).length > 0;

  const toggleCourse = (key: string) => {
    setExcludedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const applyPreset = (preset: 'reset' | 'all' | 'required' | 'no_general' | 'current_filter') => {
    if (preset === 'reset') {
      const next = new Set<string>();
      if (isRequiredScope) {
        for (const s of allScores) {
          if (!isRequiredCourse(s)) next.add(scoreIdentityKey(s));
        }
      }
      setExcludedKeys(next);
      setGpOverrides({});
      setScoreOverrides({});
      setSimSemFilter('ALL');
      return;
    }
    if (preset === 'all') {
      setExcludedKeys(new Set());
      return;
    }
    if (preset === 'required') {
      const next = new Set<string>();
      for (const s of allScores) {
        if (!isRequiredCourse(s)) next.add(scoreIdentityKey(s));
      }
      setExcludedKeys(next);
      return;
    }
    if (preset === 'no_general') {
      const next = new Set<string>();
      for (const s of allScores) {
        const n = `${s.courseNature} ${s.courseCategory}`;
        if (n.includes('通识') || n.includes('通选') || n.includes('公选') || n.includes('第二课堂')) {
          next.add(scoreIdentityKey(s));
        }
      }
      setExcludedKeys(next);
      return;
    }
    if (preset === 'current_filter' && simSemFilter !== 'ALL') {
      const next = new Set<string>();
      for (const s of allScores) {
        if (`${s.xnm}-${s.xqm}` !== simSemFilter) next.add(scoreIdentityKey(s));
      }
      setExcludedKeys(next);
    }
  };

  const updateSimOverride = (item: ScoreItem, raw: string) => {
    const key = scoreIdentityKey(item);
    const trimmed = raw.trim();
    if (isScoreMode) {
      if (trimmed === '') {
        setScoreOverrides((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        return;
      }
      const val = Number(trimmed);
      if (Number.isFinite(val) && val >= 0 && val <= 100) {
        setScoreOverrides((prev) => ({ ...prev, [key]: val }));
      }
    } else {
      if (trimmed === '') {
        setGpOverrides((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        return;
      }
      const val = Number(trimmed);
      if (Number.isFinite(val) && val >= 0 && val <= 5) {
        setGpOverrides((prev) => ({ ...prev, [key]: val }));
      }
    }
  };

  // SVG chart geometry for trend line (adapts scale cleanly for 0-100 Score vs 0-4.5 GPA)
  const chartW = 680;
  const chartH = 224;
  const padL = 48;
  const padR = 78;
  const padT = 24;
  const padB = 34;
  const xInset = 24;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const { minY, maxY, points, linePath, areaPath, avgY } = useMemo(() => {
    if (trends.length === 0) {
      return {
        minY: 0,
        maxY: isScoreMode ? 100 : 4,
        points: [],
        linePath: '',
        areaPath: '',
        avgY: null as number | null
      };
    }
    const vals = trends.map((t) => t.value);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);

    let lo: number;
    let hi: number;
    if (isScoreMode) {
      lo = Math.max(0, Math.floor((rawMin - 4) / 5) * 5);
      hi = Math.min(100, Math.max(lo + 10, Math.ceil((rawMax + 3) / 5) * 5));
    } else {
      lo = Math.max(0, Math.floor((rawMin - 0.35) * 4) / 4);
      hi = Math.min(4.5, Math.max(lo + 0.5, Math.ceil((rawMax + 0.25) * 4) / 4));
    }

    const usableW = Math.max(1, plotW - xInset * 2);
    const pts = trends.map((t, i) => {
      const x =
        trends.length === 1
          ? padL + plotW / 2
          : padL + xInset + (i / (trends.length - 1)) * usableW;
      const y = padT + (1 - (t.value - lo) / (hi - lo)) * plotH;
      return { x, y, data: t };
    });

    const dLine = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const baseY = padT + plotH;
    const dArea =
      pts.length >= 2
        ? `${dLine} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`
        : '';

    const avgLineY =
      baselinePrimaryVal !== null
        ? padT + (1 - (baselinePrimaryVal - lo) / (hi - lo)) * plotH
        : null;

    return { minY: lo, maxY: hi, points: pts, linePath: dLine, areaPath: dArea, avgY: avgLineY };
  }, [trends, isScoreMode, baselinePrimaryVal, plotW, plotH]);

  const maxBucketCount = Math.max(1, ...distribution.map((b) => b.count));

  return (
    <div className="view-shell">
      <header className="view-header">
        <div>
          <h1>学业分析</h1>
          <p className="view-subtitle">
            当前口径：<strong>{desc.fullLabel}</strong>（{desc.formula}），切换后同步应用于全软件。
          </p>
        </div>
        <div className="header-actions">
          <div className="segmented-control" role="radiogroup" aria-label="切换核心指标">
            {METRIC_MODES.map((m) => (
              <button
                key={m.mode}
                type="button"
                role="radio"
                aria-checked={metricMode === m.mode}
                className={`seg-btn ${metricMode === m.mode ? 'active' : ''}`}
                onClick={() => void onChangeMetricMode(m.mode)}
              >
                {m.shortLabel}
              </button>
            ))}
          </div>
          <button type="button" className="btn primary" disabled={busy} onClick={onSyncAll}>
            <Layers size={14.5} />
            <span>同步全部学期</span>
          </button>
        </div>
      </header>

      <div className="view-body">
        <div className="content-stack">
          {allScores.length === 0 ? (
            <section className="apple-group">
              <div className="empty-state">
                <BarChart3 size={30} strokeWidth={1.6} />
                <strong>暂无可分析的成绩数据</strong>
                <p>
                  点击右上角“同步全部学期”一次性拉取历年成绩，自动生成必修均分/GPA 曲线、成绩分布和模拟计算器。
                </p>
              </div>
            </section>
          ) : (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <span className="kpi-label">{desc.fullLabel}</span>
                  <strong className="kpi-value accent">
                    {baselinePrimaryVal !== null ? baselinePrimaryVal.toFixed(desc.digits) : '—'}
                  </strong>
                  <span className="kpi-meta">
                    {isRequiredScope ? `覆盖 ${trends.length} 个含必修学期` : `覆盖 ${semesters.length} 个已缓存学期`}
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">
                    {isScoreMode
                      ? isRequiredScope
                        ? '必修加权 GPA'
                        : '全课程加权 GPA'
                      : isRequiredScope
                        ? '必修加权均分'
                        : '全课程加权均分'}
                  </span>
                  <strong className="kpi-value">
                    {isScoreMode
                      ? scopedMetrics.weightedGpa !== null
                        ? scopedMetrics.weightedGpa.toFixed(3)
                        : '—'
                      : scopedMetrics.weightedScore !== null
                        ? scopedMetrics.weightedScore.toFixed(2)
                        : '—'}
                  </strong>
                  <span className="kpi-meta">
                    优秀率（90+）
                    {((scopedMetrics.excellentCount / Math.max(1, scopedMetrics.count)) * 100).toFixed(1)}%
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">{isRequiredScope ? '必修总学分' : '已修总学分'}</span>
                  <strong className="kpi-value">{scopedMetrics.totalCredits.toFixed(1)}</strong>
                  <span className="kpi-meta">
                    {isRequiredScope
                      ? `全课程共 ${allMetrics.totalCredits.toFixed(1)} 学分`
                      : `计入均分 ${scopedMetrics.scoreCredits.toFixed(1)} 学分`}
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">{isRequiredScope ? '必修课程数' : '已录课程数'}</span>
                  <strong className="kpi-value">{scopedMetrics.count}</strong>
                  <span className="kpi-meta">
                    {scopedMetrics.failedCount > 0
                      ? `不及格 ${scopedMetrics.failedCount} 门`
                      : isRequiredScope
                        ? `全部 ${allMetrics.count} 门 · 全部及格`
                        : '全部及格通过'}
                  </span>
                </div>
              </div>

              {/* Trend chart */}
              <div className="group-section">
                <div className="group-caption-row">
                  <span className="group-caption">
                    <TrendingUp size={12.5} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                    跨学期{desc.fullLabel}趋势
                  </span>
                  {hoveredIdx !== null && points[hoveredIdx] ? (
                    <span className="chart-hover-readout">
                      <strong>{points[hoveredIdx].data.label}</strong> · {desc.shortLabel}{' '}
                      <strong className="text-accent">
                        {points[hoveredIdx].data.value.toFixed(desc.digits)}
                      </strong>
                      {isScoreMode && points[hoveredIdx].data.gpa !== null
                        ? ` · GPA ${points[hoveredIdx].data.gpa.toFixed(3)}`
                        : !isScoreMode && points[hoveredIdx].data.weightedScore !== null
                          ? ` · 均分 ${points[hoveredIdx].data.weightedScore.toFixed(2)}`
                          : ''}{' '}
                      · {points[hoveredIdx].data.count} 门 /{' '}
                      {points[hoveredIdx].data.credits.toFixed(1)} 学分
                    </span>
                  ) : (
                    <span className="chart-hover-hint">悬停各学期节点查看详情</span>
                  )}
                </div>

                <section className="apple-group chart-card">
                  {trends.length === 0 ? (
                    <div className="console-empty">
                      当前口径（{desc.shortLabel}）下暂无可统计的学期数据
                    </div>
                  ) : (
                    <svg
                      className="trend-svg"
                      viewBox={`0 0 ${chartW} ${chartH}`}
                      role="img"
                      aria-label={`跨学期${desc.fullLabel}趋势图`}
                    >
                      <defs>
                        <linearGradient id="gpaAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.26" />
                          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>

                      {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                        const y = padT + ratio * plotH;
                        const labelVal = maxY - ratio * (maxY - minY);
                        return (
                          <g key={ratio}>
                            <line
                              x1={padL}
                              y1={y}
                              x2={chartW - padR}
                              y2={y}
                              stroke="var(--separator)"
                              strokeDasharray={ratio === 1 ? undefined : '3 3'}
                            />
                            <text
                              x={padL - 8}
                              y={y + 4}
                              textAnchor="end"
                              className="svg-axis-label"
                            >
                              {isScoreMode ? labelVal.toFixed(0) : labelVal.toFixed(2)}
                            </text>
                          </g>
                        );
                      })}

                      {avgY !== null && avgY >= padT && avgY <= padT + plotH && (
                        <g>
                          <line
                            x1={padL}
                            y1={avgY}
                            x2={chartW - padR}
                            y2={avgY}
                            stroke="var(--green)"
                            strokeWidth="1.2"
                            strokeDasharray="5 4"
                            opacity="0.8"
                          />
                          <text
                            x={chartW - padR + 8}
                            y={avgY + 3.5}
                            textAnchor="start"
                            className="svg-avg-label"
                          >
                            均 {baselinePrimaryVal?.toFixed(desc.digits)}
                          </text>
                        </g>
                      )}

                      {areaPath && <path d={areaPath} fill="url(#gpaAreaGrad)" />}
                      {linePath && (
                        <path
                          d={linePath}
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}

                      {points.map((pt, i) => {
                        const active = hoveredIdx === i;
                        return (
                          <g
                            key={pt.data.key}
                            className="svg-point-group"
                            onMouseEnter={() => setHoveredIdx(i)}
                            onMouseLeave={() => setHoveredIdx(null)}
                          >
                            <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={active ? 6.5 : 4.6}
                              fill="var(--surface)"
                              stroke="var(--accent)"
                              strokeWidth={active ? 3 : 2.4}
                            />
                            <text
                              x={pt.x}
                              y={pt.y - 11}
                              textAnchor="middle"
                              className={`svg-val-label ${active ? 'active' : ''}`}
                            >
                              {pt.data.value.toFixed(2)}
                            </text>
                            <text
                              x={pt.x}
                              y={chartH - 10}
                              textAnchor="middle"
                              className="svg-axis-label"
                            >
                              {pt.data.shortLabel}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  )}
                </section>
              </div>

              {/* Distribution + Nature Breakdown */}
              <div className="two-col-cards">
                <div className="group-section">
                  <div className="group-caption">
                    成绩分段分布（{isRequiredScope ? '仅必修课' : '全部课程'}）
                  </div>
                  <section className="apple-group chart-card">
                    <div className="dist-list">
                      {distribution.map((b) => (
                        <div key={b.id} className="dist-row">
                          <div className="dist-label">
                            <strong>{b.label}</strong>
                            <span>{b.range}</span>
                          </div>
                          <div className="dist-track">
                            <div
                              className={`dist-fill tone-${b.tone}`}
                              style={{
                                width:
                                  b.count > 0
                                    ? `${Math.max(4, (b.count / maxBucketCount) * 100)}%`
                                    : '0%'
                              }}
                            />
                          </div>
                          <div className="dist-meta mono">
                            <strong>{b.count} 门</strong>
                            <span>{b.percent.toFixed(0)}%</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                <div className="group-section">
                  <div className="group-caption">课程性质学分构成与分类均分</div>
                  <section className="apple-group chart-card">
                    <div className="stacked-bar" aria-label="课程性质学分占比条">
                      {natureBreakdown.map((item, idx) => (
                        <div
                          key={item.nature}
                          className="stacked-seg"
                          style={{
                            width: `${Math.max(2, item.percentCredits)}%`,
                            backgroundColor: NATURE_COLORS[idx % NATURE_COLORS.length]
                          }}
                          title={`${item.nature}：${item.credits.toFixed(1)} 学分（${item.percentCredits.toFixed(1)}%）`}
                        />
                      ))}
                    </div>

                    <div className="nature-legend">
                      {natureBreakdown.map((item, idx) => (
                        <div key={item.nature} className="nature-legend-row">
                          <span
                            className="legend-dot"
                            style={{ backgroundColor: NATURE_COLORS[idx % NATURE_COLORS.length] }}
                          />
                          <span className="legend-name">{item.nature}</span>
                          <span className="legend-sub">
                            {item.count} 门 · {item.credits.toFixed(1)} 学分
                          </span>
                          <span className="legend-gpa mono">
                            {isScoreMode
                              ? item.weightedScore !== null
                                ? `均分 ${item.weightedScore.toFixed(2)}`
                                : '—'
                              : item.weightedGpa !== null
                                ? `GPA ${item.weightedGpa.toFixed(2)}`
                                : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </div>

              {/* Dual-Mode What-If Simulator */}
              <div className="group-section">
                <div className="group-caption-row">
                  <span className="group-caption">
                    <Calculator size={12.5} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                    交互式{isScoreMode ? '均分' : ' GPA '}模拟器（勾选参与计算课程，或输入模拟
                    {isScoreMode ? '百分成绩' : '绩点'}实时预览变化）
                  </span>
                  {isSimModified && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => applyPreset('reset')}
                    >
                      <RotateCcw size={12.5} />
                      <span>重置为当前口径实际成绩</span>
                    </button>
                  )}
                </div>

                <section className="apple-group">
                  <div className="apple-row sim-compare-bar">
                    <div className="sim-metric">
                      <span>实际{desc.shortLabel}</span>
                      <strong>
                        {baselinePrimaryVal !== null ? baselinePrimaryVal.toFixed(desc.digits) : '—'}
                      </strong>
                    </div>
                    <div className="sim-arrow">→</div>
                    <div className="sim-metric">
                      <span>模拟{isScoreMode ? '加权均分' : '加权 GPA'}</span>
                      <strong className="text-accent">
                        {simulatedPrimaryVal !== null
                          ? simulatedPrimaryVal.toFixed(desc.digits)
                          : '—'}
                      </strong>
                    </div>
                    {primaryDelta !== null && (
                      <span
                        className={`delta-pill ${
                          primaryDelta > 0.0005 ? 'up' : primaryDelta < -0.0005 ? 'down' : 'flat'
                        }`}
                      >
                        {primaryDelta > 0.0005 ? '+' : ''}
                        {primaryDelta.toFixed(desc.digits)}
                      </span>
                    )}
                    <div className="sim-summary-right">
                      已选 <strong>{simulated.count}</strong> / {allScores.length} 门 ·{' '}
                      <strong>{simulated.totalCredits.toFixed(1)}</strong> 学分
                      {isScoreMode
                        ? simulated.weightedGpa !== null
                          ? ` · 模拟 GPA ${simulated.weightedGpa.toFixed(3)}`
                          : ''
                        : simulated.weightedScore !== null
                          ? ` · 模拟均分 ${simulated.weightedScore.toFixed(2)}`
                          : ''}
                    </div>
                  </div>

                  <div className="apple-row sim-controls-row">
                    <div className="chip-row wrap">
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() => applyPreset('required')}
                      >
                        仅算必修课
                      </button>
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() => applyPreset('all')}
                      >
                        全选全部
                      </button>
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() => applyPreset('no_general')}
                      >
                        剔除通选/二课
                      </button>
                      {simSemFilter !== 'ALL' && (
                        <button
                          type="button"
                          className="chip-btn"
                          onClick={() => applyPreset('current_filter')}
                        >
                          仅算当前筛选学期
                        </button>
                      )}
                    </div>

                    <div className="inline-controls">
                      <select
                        aria-label="模拟器排序方式"
                        className="apple-select compact"
                        value={sortSpecToKey(simSort)}
                        onChange={(e) => setSimSort(sortKeyToSpec(e.target.value))}
                      >
                        <option value="default">默认排序</option>
                        <option value="score:desc">成绩从高到低</option>
                        <option value="score:asc">成绩从低到高</option>
                        <option value="gp:desc">绩点从高到低</option>
                        <option value="gp:asc">绩点从低到高</option>
                        <option value="credit:desc">学分从高到低</option>
                        <option value="credit:asc">学分从低到高</option>
                        <option value="semester:desc">学期从新到旧</option>
                        <option value="semester:asc">学期从旧到新</option>
                        <option value="nature:asc">课程性质分组</option>
                      </select>
                      <select
                        aria-label="按学期筛选模拟器课程"
                        className="apple-select compact"
                        value={simSemFilter}
                        onChange={(e) => setSimSemFilter(e.target.value)}
                      >
                        <option value="ALL">显示全部学期</option>
                        {semesters.map((sem) => {
                          const k = `${sem.xnm}-${sem.xqm}`;
                          return (
                            <option key={k} value={k}>
                              {sem.semesterName}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  <div className="table-scroll sim-table-wrap">
                    <table className="apple-table">
                      <thead>
                        <tr>
                          <th style={{ width: 38 }}>计入</th>
                          <SortableTh
                            label="课程名称"
                            field="courseName"
                            sort={simSort}
                            onToggle={(f) => setSimSort((s) => toggleSortSpec(s, f))}
                          />
                          <SortableTh
                            label="学期"
                            field="semester"
                            sort={simSort}
                            onToggle={(f) => setSimSort((s) => toggleSortSpec(s, f))}
                          />
                          <SortableTh
                            label="性质"
                            field="nature"
                            sort={simSort}
                            onToggle={(f) => setSimSort((s) => toggleSortSpec(s, f))}
                          />
                          <SortableTh
                            label="学分"
                            field="credit"
                            sort={simSort}
                            align="right"
                            onToggle={(f) => setSimSort((s) => toggleSortSpec(s, f))}
                          />
                          <SortableTh
                            label={isScoreMode ? '实际折算分' : '实际绩点'}
                            field={isScoreMode ? 'score' : 'gp'}
                            sort={simSort}
                            align="right"
                            onToggle={(f) => setSimSort((s) => toggleSortSpec(s, f))}
                          />
                          <th className="num" style={{ width: 120 }}>
                            {isScoreMode ? '模拟成绩' : '模拟绩点'}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleSimScores.map((item, idx) => {
                          const key = scoreIdentityKey(item);
                          const included = !excludedKeys.has(key);
                          const hasOverride = isScoreMode
                            ? key in scoreOverrides
                            : key in gpOverrides;
                          const actualVal = isScoreMode
                            ? parseNumericScore(item)
                            : parseNumericGp(item);
                          const overrideVal = isScoreMode
                            ? scoreOverrides[key]
                            : gpOverrides[key];
                          return (
                            <tr
                              key={`${key}-${idx}`}
                              className={
                                !included ? 'row-muted' : hasOverride ? 'row-highlight' : ''
                              }
                            >
                              <td>
                                <button
                                  type="button"
                                  className="check-toggle"
                                  aria-pressed={included}
                                  aria-label={`切换计入 ${item.courseName}`}
                                  onClick={() => toggleCourse(key)}
                                >
                                  {included ? (
                                    <CheckSquare size={16} className="text-accent" />
                                  ) : (
                                    <Square size={16} className="text-muted" />
                                  )}
                                </button>
                              </td>
                              <td>
                                <div className="course-name">{item.courseName}</div>
                              </td>
                              <td className="mono sub-col">
                                {semesterShortLabel(item.xnm, item.xqm)}
                              </td>
                              <td>
                                {item.courseNature ? (
                                  <span className="nature-pill">{item.courseNature}</span>
                                ) : (
                                  <span className="muted-dash">—</span>
                                )}
                              </td>
                              <td className="num mono">{item.credit || '—'}</td>
                              <td className="num mono">
                                {actualVal !== null
                                  ? isScoreMode
                                    ? actualVal.toFixed(1)
                                    : actualVal.toFixed(2)
                                  : '—'}
                              </td>
                              <td className="num">
                                <input
                                  type="number"
                                  className="sim-gp-input mono"
                                  min={0}
                                  max={isScoreMode ? 100 : 4}
                                  step={isScoreMode ? 1 : 0.1}
                                  disabled={!included}
                                  placeholder={
                                    actualVal !== null
                                      ? isScoreMode
                                        ? actualVal.toFixed(1)
                                        : actualVal.toFixed(2)
                                      : '—'
                                  }
                                  value={hasOverride ? overrideVal : ''}
                                  onChange={(e) => updateSimOverride(item, e.target.value)}
                                  aria-label={`${item.courseName} 模拟${isScoreMode ? '成绩' : '绩点'}`}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
