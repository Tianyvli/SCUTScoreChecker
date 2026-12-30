import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  RefreshCw,
  Search
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { GradesCache, MetricMode, ScoreItem } from '../types';
import {
  type ScoreSortSpec,
  allCachedScores,
  buildCsvExport,
  buildMarkdownExport,
  buildPlainTextExport,
  computeMetrics,
  filterScoresByMode,
  formatDateTime,
  formatPrimaryMetric,
  getMetricDescriptor,
  scoreIdentityKey,
  scoreTone,
  semesterKey,
  semesterShortLabel,
  sortKeyToSpec,
  sortScoreItems,
  sortSpecToKey,
  sortedSemesters,
  toggleSortSpec
} from '../utils/grades';
import { SortableTh } from './SortableTh';

interface GradesViewProps {
  gradesCache: GradesCache;
  activeSemesterKey: string;
  metricMode: MetricMode;
  busy: boolean;
  onSyncAll: () => Promise<void>;
  onRefreshSemester: (xnm: string, xqm: string) => Promise<void>;
  onExportFile: (
    defaultFileName: string,
    filterName: string,
    extensions: string[],
    content: string
  ) => Promise<void>;
  onCopyText: (text: string, label: string) => void;
}

export function GradesView({
  gradesCache,
  activeSemesterKey,
  metricMode,
  busy,
  onSyncAll,
  onRefreshSemester,
  onExportFile,
  onCopyText
}: GradesViewProps) {
  const metricDesc = getMetricDescriptor(metricMode);
  const semesters = useMemo(() => sortedSemesters(gradesCache, true), [gradesCache]);
  const [selectedScope, setSelectedScope] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [natureFilter, setNatureFilter] = useState<string>('ALL');
  const [sort, setSort] = useState<ScoreSortSpec>({ field: 'default', dir: 'desc' });
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  useEffect(() => {
    if (selectedScope !== 'ALL' && !gradesCache.semesters[selectedScope]) {
      setSelectedScope(gradesCache.semesters[activeSemesterKey] ? activeSemesterKey : 'ALL');
    }
  }, [gradesCache, selectedScope, activeSemesterKey]);

  const allScores = useMemo(() => allCachedScores(gradesCache), [gradesCache]);
  const overallMetrics = useMemo(() => computeMetrics(allScores), [allScores]);
  const overallModeMetrics = useMemo(
    () => computeMetrics(filterScoresByMode(allScores, metricMode)),
    [allScores, metricMode]
  );

  const currentEntry = selectedScope === 'ALL' ? null : gradesCache.semesters[selectedScope] ?? null;
  const scopeScores = currentEntry ? currentEntry.scores : allScores;
  const scopeTitle = currentEntry ? currentEntry.semesterName : '全部学期成绩档案';

  const availableNatures = useMemo(() => {
    const set = new Set<string>();
    for (const s of scopeScores) {
      if (s.courseNature.trim()) set.add(s.courseNature.trim());
    }
    return Array.from(set).sort();
  }, [scopeScores]);

  useEffect(() => {
    if (natureFilter !== 'ALL' && !availableNatures.includes(natureFilter)) {
      setNatureFilter('ALL');
    }
  }, [availableNatures, natureFilter]);

  const filteredScores = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopeScores.filter((item) => {
      if (natureFilter !== 'ALL' && item.courseNature.trim() !== natureFilter) return false;
      if (!q) return true;
      return (
        item.courseName.toLowerCase().includes(q) ||
        item.courseCode.toLowerCase().includes(q) ||
        item.courseNature.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q) ||
        item.teacher.toLowerCase().includes(q) ||
        item.score.toLowerCase().includes(q)
      );
    });

    return sortScoreItems(list, sort);
  }, [scopeScores, search, natureFilter, sort]);

  const scopeMetrics = useMemo(() => computeMetrics(filteredScores), [filteredScores]);
  const scopeRequiredMetrics = useMemo(
    () => computeMetrics(filterScoresByMode(filteredScores, 'required_score')),
    [filteredScores]
  );

  const safeSlug = scopeTitle.replace(/[\\/:*?"<>|\s]+/g, '_');

  const handleExportCsv = () => {
    if (filteredScores.length === 0) return;
    void onExportFile(
      `${safeSlug}.csv`,
      'CSV 表格文件',
      ['csv'],
      buildCsvExport(filteredScores)
    );
  };

  const handleExportMd = () => {
    if (filteredScores.length === 0) return;
    void onExportFile(
      `${safeSlug}.md`,
      'Markdown 文档',
      ['md'],
      buildMarkdownExport(scopeTitle, filteredScores)
    );
  };

  const handleCopyPlain = () => {
    if (filteredScores.length === 0) return;
    onCopyText(buildPlainTextExport(scopeTitle, filteredScores), '成绩单文本');
  };

  const renderDetailRow = (item: ScoreItem) => (
    <div className="detail-drawer-grid">
      <div>
        <span>学期</span>
        <strong>{semesterShortLabel(item.xnm, item.xqm)}</strong>
      </div>
      <div>
        <span>课程代码</span>
        <strong className="mono">{item.courseCode || '—'}</strong>
      </div>
      <div>
        <span>课程类别</span>
        <strong>{item.courseCategory || '—'}</strong>
      </div>
      <div>
        <span>考试性质</span>
        <strong>{item.examNature || '—'}</strong>
      </div>
      <div>
        <span>开课学院</span>
        <strong>{item.department || '—'}</strong>
      </div>
      <div>
        <span>任课教师</span>
        <strong>{item.teacher || '—'}</strong>
      </div>
      <div>
        <span>学位课程</span>
        <strong>{item.isDegreeCourse || '—'}</strong>
      </div>
      <div>
        <span>成绩备注</span>
        <strong>{item.scoreRemark || '无'}</strong>
      </div>
    </div>
  );

  return (
    <div className="view-shell split-shell">
      <aside className="secondary-column" aria-label="学期二级目录">
        <div className="column-header">
          <div>
            <h2>学期档案</h2>
            <span className="column-count">
              {semesters.length} 个学期 · {metricDesc.shortLabel}
            </span>
          </div>
          <button
            type="button"
            className="icon-btn-subtle"
            disabled={busy}
            title="一键同步全部学期"
            onClick={onSyncAll}
          >
            <Layers size={15} />
          </button>
        </div>

        <div className="column-list">
          <button
            type="button"
            className={`column-item ${selectedScope === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedScope('ALL')}
          >
            <div className="column-item-top">
              <span className="column-item-title">全部学期</span>
              <span className="column-item-gpa">
                {metricDesc.kind === 'score'
                  ? `${formatPrimaryMetric(overallModeMetrics, metricMode)}`
                  : `GPA ${formatPrimaryMetric(overallModeMetrics, metricMode, true)}`}
              </span>
            </div>
            <div className="column-item-sub">
              <span>{allScores.length} 门课程</span>
              <span>{overallMetrics.totalCredits.toFixed(1)} 学分</span>
            </div>
          </button>

          {semesters.length > 0 && <div className="column-divider" />}

          {semesters.map((entry) => {
            const key = semesterKey(entry.xnm, entry.xqm);
            const m = computeMetrics(entry.scores);
            const modeM = computeMetrics(filterScoresByMode(entry.scores, metricMode));
            const active = selectedScope === key;
            const isMonitored = key === activeSemesterKey;
            return (
              <button
                key={key}
                type="button"
                className={`column-item ${active ? 'active' : ''}`}
                onClick={() => setSelectedScope(key)}
              >
                <div className="column-item-top">
                  <span className="column-item-title">
                    {semesterShortLabel(entry.xnm, entry.xqm)}
                    {isMonitored && <span className="mini-tag">监控</span>}
                  </span>
                  <span className="column-item-gpa">
                    {formatPrimaryMetric(modeM, metricMode, metricDesc.kind === 'gpa')}
                  </span>
                </div>
                <div className="column-item-sub">
                  <span>
                    {entry.scores.length} 门 · {m.totalCredits.toFixed(1)} 学分
                  </span>
                  <span>{formatDateTime(entry.updatedAt, '')}</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      <div className="split-main">
        <header className="view-header">
          <div>
            <h1>{scopeTitle}</h1>
            <p className="view-subtitle">
              {currentEntry
                ? `最后同步于 ${formatDateTime(currentEntry.updatedAt)} · 点击课程行可展开详情`
                : '本地持久缓存多学期成绩，重启软件即可秒开查阅与导出。'}
            </p>
          </div>
          <div className="header-actions">
            {currentEntry && (
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => void onRefreshSemester(currentEntry.xnm, currentEntry.xqm)}
              >
                <RefreshCw size={14} className={busy ? 'spin' : ''} />
                <span>刷新本学期</span>
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={onSyncAll}
            >
              <Layers size={14} />
              <span>同步全部学期</span>
            </button>
          </div>
        </header>

        <div className="view-body">
          <div className="content-stack">
            <div className="kpi-grid compact">
              <div className="kpi-card">
                <span className="kpi-label">筛选课程</span>
                <strong className="kpi-value">{scopeMetrics.count}</strong>
                <span className="kpi-meta">90+ 优秀 {scopeMetrics.excellentCount} 门</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">总学分</span>
                <strong className="kpi-value">{scopeMetrics.totalCredits.toFixed(1)}</strong>
                <span className="kpi-meta">计入绩点 {scopeMetrics.gpaCredits.toFixed(1)} 学分</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">必修加权均分</span>
                <strong className="kpi-value accent">
                  {scopeRequiredMetrics.weightedScore !== null
                    ? scopeRequiredMetrics.weightedScore.toFixed(2)
                    : '—'}
                </strong>
                <span className="kpi-meta">
                  必修 {scopeRequiredMetrics.count} 门 · {scopeRequiredMetrics.totalCredits.toFixed(1)} 学分
                </span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">
                  {metricDesc.kind === 'score' ? '全部加权均分' : '全部加权 GPA'}
                </span>
                <strong className="kpi-value">
                  {metricDesc.kind === 'score'
                    ? scopeMetrics.weightedScore !== null
                      ? scopeMetrics.weightedScore.toFixed(2)
                      : '—'
                    : scopeMetrics.weightedGpa !== null
                      ? scopeMetrics.weightedGpa.toFixed(3)
                      : '—'}
                </strong>
                <span className="kpi-meta">
                  {metricDesc.kind === 'score'
                    ? `全部 GPA ${scopeMetrics.weightedGpa !== null ? scopeMetrics.weightedGpa.toFixed(3) : '—'}`
                    : `全部均分 ${scopeMetrics.weightedScore !== null ? scopeMetrics.weightedScore.toFixed(2) : '—'}`}
                </span>
              </div>
            </div>

            <div className="toolbar-row">
              <div className="search-capsule">
                <Search size={14} />
                <input
                  type="search"
                  placeholder="搜索课程名、代码、学院或教师..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="toolbar-right">
                <select
                  aria-label="排序方式"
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
                  {selectedScope === 'ALL' && <option value="semester:desc">学期从新到旧</option>}
                  {selectedScope === 'ALL' && <option value="semester:asc">学期从旧到新</option>}
                  <option value="nature:asc">课程性质分组</option>
                  <option value="courseName:asc">课程名 A–Z</option>
                </select>

                <button
                  type="button"
                  className="btn secondary compact"
                  disabled={filteredScores.length === 0}
                  onClick={handleCopyPlain}
                  title="复制纯文本成绩单"
                >
                  <Copy size={13.5} />
                  <span>复制</span>
                </button>
                <button
                  type="button"
                  className="btn secondary compact"
                  disabled={filteredScores.length === 0}
                  onClick={handleExportCsv}
                  title="导出 Excel 兼容 CSV（UTF-8 BOM）"
                >
                  <FileSpreadsheet size={13.5} />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  className="btn secondary compact"
                  disabled={filteredScores.length === 0}
                  onClick={handleExportMd}
                  title="导出 Markdown 成绩单"
                >
                  <FileText size={13.5} />
                  <span>Markdown</span>
                </button>
              </div>
            </div>

            {availableNatures.length > 0 && (
              <div className="chip-row wrap">
                <button
                  type="button"
                  className={`chip-btn ${natureFilter === 'ALL' ? 'active' : ''}`}
                  onClick={() => setNatureFilter('ALL')}
                >
                  全部性质（{scopeScores.length}）
                </button>
                {availableNatures.map((nature) => (
                  <button
                    key={nature}
                    type="button"
                    className={`chip-btn ${natureFilter === nature ? 'active' : ''}`}
                    onClick={() => setNatureFilter(nature)}
                  >
                    {nature}
                  </button>
                ))}
              </div>
            )}

            <section className="apple-group">
              {filteredScores.length === 0 ? (
                <div className="empty-state">
                  <Download size={28} strokeWidth={1.6} />
                  <strong>{allScores.length === 0 ? '成绩档案为空' : '没有匹配的课程'}</strong>
                  <p>
                    {allScores.length === 0
                      ? '点击右上角“同步全部学期”一次拉取全部历史成绩，即可在离线时随时查阅与分析。'
                      : '尝试清空搜索词或切换课程性质筛选条件。'}
                  </p>
                </div>
              ) : (
                <div className="table-scroll">
                  <table className="apple-table interactive">
                    <thead>
                      <tr>
                        <th style={{ width: 28 }} />
                        <SortableTh
                          label="课程名称"
                          field="courseName"
                          sort={sort}
                          onToggle={(f) => setSort((s) => toggleSortSpec(s, f))}
                        />
                        {selectedScope === 'ALL' && (
                          <SortableTh
                            label="学期"
                            field="semester"
                            sort={sort}
                            onToggle={(f) => setSort((s) => toggleSortSpec(s, f))}
                          />
                        )}
                        <SortableTh
                          label="课程性质"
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
                        <th>考试性质</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredScores.map((item, idx) => {
                        const rowKey = `${scoreIdentityKey(item)}-${idx}`;
                        const expanded = expandedKey === rowKey;
                        const tone = scoreTone(item);
                        return (
                          <Fragment key={rowKey}>
                            <tr
                              className={expanded ? 'row-expanded' : ''}
                              onClick={() => setExpandedKey(expanded ? null : rowKey)}
                            >
                              <td className="chevron-cell">
                                {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              </td>
                              <td>
                                <div className="course-name">{item.courseName}</div>
                                {(item.courseCode || item.department) && (
                                  <div className="course-sub">
                                    {[item.courseCode, item.department].filter(Boolean).join(' · ')}
                                  </div>
                                )}
                              </td>
                              {selectedScope === 'ALL' && (
                                <td className="mono sub-col">
                                  {semesterShortLabel(item.xnm, item.xqm)}
                                </td>
                              )}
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
                              <td className="sub-col">{item.examNature || '—'}</td>
                            </tr>
                            {expanded && (
                              <tr className="detail-row">
                                <td colSpan={selectedScope === 'ALL' ? 8 : 7}>
                                  {renderDetailRow(item)}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
