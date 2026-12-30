import type { GradesCache, MetricMode, ScoreItem, SemesterCacheEntry } from '../types';

export function scoreIdentityKey(item: ScoreItem): string {
  return `${item.xnm.trim()}|${item.xqm.trim()}|${item.courseName.trim()}|${item.score.trim()}`;
}

export function isRequiredCourse(item: ScoreItem): boolean {
  return item.courseNature.includes('必修');
}

export interface MetricDescriptor {
  mode: MetricMode;
  kind: 'score' | 'gpa';
  scope: 'required' | 'all';
  shortLabel: string;
  fullLabel: string;
  termPrefix: string;
  formula: string;
  digits: number;
  shortDigits: number;
}

export const METRIC_MODES: MetricDescriptor[] = [
  {
    mode: 'required_score',
    kind: 'score',
    scope: 'required',
    shortLabel: '必修均分',
    fullLabel: '必修加权均分',
    termPrefix: '本学期必修均分',
    formula: 'Σ(必修学分×百分成绩) / Σ必修学分',
    digits: 2,
    shortDigits: 1
  },
  {
    mode: 'all_score',
    kind: 'score',
    scope: 'all',
    shortLabel: '全部均分',
    fullLabel: '全课程加权均分',
    termPrefix: '本学期加权均分',
    formula: 'Σ(学分×百分成绩) / Σ学分',
    digits: 2,
    shortDigits: 1
  },
  {
    mode: 'required_gpa',
    kind: 'gpa',
    scope: 'required',
    shortLabel: '必修 GPA',
    fullLabel: '必修加权 GPA',
    termPrefix: '本学期必修 GPA',
    formula: 'Σ(必修学分×绩点) / Σ必修学分',
    digits: 3,
    shortDigits: 2
  },
  {
    mode: 'all_gpa',
    kind: 'gpa',
    scope: 'all',
    shortLabel: '全部 GPA',
    fullLabel: '全课程加权 GPA',
    termPrefix: '本学期加权 GPA',
    formula: 'Σ(学分×绩点) / Σ学分',
    digits: 3,
    shortDigits: 2
  }
];

export function getMetricDescriptor(mode: MetricMode): MetricDescriptor {
  return METRIC_MODES.find((m) => m.mode === mode) ?? METRIC_MODES[0];
}

export function filterScoresByMode(scores: ScoreItem[], mode: MetricMode): ScoreItem[] {
  const desc = getMetricDescriptor(mode);
  if (desc.scope === 'required') {
    return scores.filter(isRequiredCourse);
  }
  return scores;
}

export function formatPrimaryMetric(
  metrics: AcademicMetrics,
  mode: MetricMode,
  compact = false
): string {
  const desc = getMetricDescriptor(mode);
  const val = desc.kind === 'score' ? metrics.weightedScore : metrics.weightedGpa;
  if (val === null) return '—';
  return val.toFixed(compact ? desc.shortDigits : desc.digits);
}

export function semesterKey(xnm: string, xqm: string): string {
  return `${xnm.trim()}-${xqm.trim()}`;
}

export function semesterLabel(xnm: string, xqm: string): string {
  const y = Number(xnm);
  const yearPart = Number.isFinite(y) && y > 1900 ? `${y}-${y + 1}学年` : `${xnm}学年`;
  const termPart = xqm === '3' ? '上学期' : xqm === '12' ? '下学期' : xqm === '16' ? '短学期' : xqm;
  return `${yearPart} ${termPart}`;
}

export function semesterShortLabel(xnm: string, xqm: string): string {
  const y = Number(xnm);
  const term = xqm === '3' ? '上' : xqm === '12' ? '下' : xqm === '16' ? '短' : xqm;
  if (Number.isFinite(y) && y > 1900) {
    return `${y}-${String(y + 1).slice(-2)} ${term}`;
  }
  return `${xnm} ${term}`;
}

export function semesterOrderValue(xnm: string, xqm: string): number {
  const y = Number(xnm) || 0;
  const t = xqm === '3' ? 1 : xqm === '12' ? 2 : xqm === '16' ? 3 : 4;
  return y * 10 + t;
}

export function sortedSemesters(cache: GradesCache, descending = true): SemesterCacheEntry[] {
  const list = Object.values(cache.semesters || {});
  return list.sort((a, b) => {
    const diff = semesterOrderValue(a.xnm, a.xqm) - semesterOrderValue(b.xnm, b.xqm);
    return descending ? -diff : diff;
  });
}

export function allCachedScores(cache: GradesCache): ScoreItem[] {
  return sortedSemesters(cache, true).flatMap((entry) => entry.scores);
}

export function parseNumericCredit(item: ScoreItem): number | null {
  const n = Number(item.credit);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseNumericGp(item: ScoreItem): number | null {
  if (!item.gradePoint || item.gradePoint.trim() === '') return null;
  const n = Number(item.gradePoint);
  return Number.isFinite(n) ? n : null;
}

export function parseNumericScore(item: ScoreItem): number | null {
  if (typeof item.percentageScore === 'number' && Number.isFinite(item.percentageScore)) {
    return item.percentageScore;
  }
  const trimmed = item.score.trim();
  const n = Number(trimmed);
  if (trimmed !== '' && Number.isFinite(n)) return n;
  switch (trimmed) {
    case '优秀':
    case '优':
      return 95;
    case '良好':
    case '良':
      return 85;
    case '中等':
    case '中':
      return 75;
    case '通过':
      return 80;
    case '及格':
    case '合格':
      return 65;
    case '不及格':
    case '不合格':
    case '不通过':
      return 0;
    default:
      return null;
  }
}

export type ScoreSortField =
  | 'default'
  | 'score'
  | 'gp'
  | 'credit'
  | 'semester'
  | 'courseName'
  | 'nature';

export type SortDirection = 'desc' | 'asc';

export interface ScoreSortSpec {
  field: ScoreSortField;
  dir: SortDirection;
}

export function toggleSortSpec(current: ScoreSortSpec, field: ScoreSortField): ScoreSortSpec {
  if (field === 'default') return { field: 'default', dir: 'desc' };
  if (current.field !== field) {
    const defaultDir: SortDirection =
      field === 'courseName' || field === 'nature' ? 'asc' : 'desc';
    return { field, dir: defaultDir };
  }
  if (current.dir === 'desc') return { field, dir: 'asc' };
  if (field === 'courseName' || field === 'nature') {
    return current.dir === 'asc' ? { field, dir: 'desc' } : { field: 'default', dir: 'desc' };
  }
  return { field: 'default', dir: 'desc' };
}

export function sortSpecToKey(spec: ScoreSortSpec): string {
  return spec.field === 'default' ? 'default' : `${spec.field}:${spec.dir}`;
}

export function sortKeyToSpec(key: string): ScoreSortSpec {
  if (key === 'default' || !key.includes(':')) return { field: 'default', dir: 'desc' };
  const [field, dir] = key.split(':');
  return {
    field: field as ScoreSortField,
    dir: dir === 'asc' ? 'asc' : 'desc'
  };
}

export function sortScoreItems(scores: ScoreItem[], spec: ScoreSortSpec): ScoreItem[] {
  if (spec.field === 'default') return scores;
  const mul = spec.dir === 'asc' ? 1 : -1;
  return scores
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      let cmp = 0;
      switch (spec.field) {
        case 'score': {
          const av = parseNumericScore(a.item);
          const bv = parseNumericScore(b.item);
          if (av === null && bv === null) cmp = 0;
          else if (av === null) return 1;
          else if (bv === null) return -1;
          else cmp = (av - bv) * mul;
          break;
        }
        case 'gp': {
          const av = parseNumericGp(a.item);
          const bv = parseNumericGp(b.item);
          if (av === null && bv === null) cmp = 0;
          else if (av === null) return 1;
          else if (bv === null) return -1;
          else cmp = (av - bv) * mul;
          break;
        }
        case 'credit': {
          const av = parseNumericCredit(a.item);
          const bv = parseNumericCredit(b.item);
          if (av === null && bv === null) cmp = 0;
          else if (av === null) return 1;
          else if (bv === null) return -1;
          else cmp = (av - bv) * mul;
          break;
        }
        case 'semester': {
          cmp =
            (semesterOrderValue(a.item.xnm, a.item.xqm) -
              semesterOrderValue(b.item.xnm, b.item.xqm)) *
            mul;
          break;
        }
        case 'courseName': {
          cmp = a.item.courseName.localeCompare(b.item.courseName, 'zh-CN') * mul;
          break;
        }
        case 'nature': {
          cmp = (a.item.courseNature || 'zzz').localeCompare(
            b.item.courseNature || 'zzz',
            'zh-CN'
          ) * mul;
          break;
        }
      }
      return cmp !== 0 ? cmp : a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

export interface AcademicMetrics {
  count: number;
  totalCredits: number;
  gpaCredits: number;
  scoreCredits: number;
  weightedGpa: number | null;
  weightedScore: number | null;
  excellentCount: number;
  failedCount: number;
}

export function computeMetrics(
  scores: ScoreItem[],
  gpOverrides?: Record<string, number>,
  scoreOverrides?: Record<string, number>
): AcademicMetrics {
  let totalCredits = 0;
  let gpaCredits = 0;
  let gpaWeightedSum = 0;
  let scoreCredits = 0;
  let scoreWeightedSum = 0;
  let excellentCount = 0;
  let failedCount = 0;

  for (const item of scores) {
    const credit = parseNumericCredit(item);
    const key = scoreIdentityKey(item);
    const gp =
      gpOverrides && key in gpOverrides && Number.isFinite(gpOverrides[key])
        ? gpOverrides[key]
        : parseNumericGp(item);
    const numScore =
      scoreOverrides && key in scoreOverrides && Number.isFinite(scoreOverrides[key])
        ? scoreOverrides[key]
        : parseNumericScore(item);

    if (credit !== null) {
      totalCredits += credit;
      if (gp !== null) {
        gpaCredits += credit;
        gpaWeightedSum += credit * gp;
      }
      if (numScore !== null) {
        scoreCredits += credit;
        scoreWeightedSum += credit * numScore;
      }
    }

    if (numScore !== null) {
      if (numScore >= 90) excellentCount += 1;
      else if (numScore < 60) failedCount += 1;
    } else if (gp !== null && gp === 0) {
      failedCount += 1;
    }
  }

  return {
    count: scores.length,
    totalCredits,
    gpaCredits,
    scoreCredits,
    weightedGpa: gpaCredits > 0 ? gpaWeightedSum / gpaCredits : null,
    weightedScore: scoreCredits > 0 ? scoreWeightedSum / scoreCredits : null,
    excellentCount,
    failedCount
  };
}

export interface SemesterTrendPoint {
  key: string;
  shortLabel: string;
  label: string;
  value: number;
  gpa: number | null;
  weightedScore: number | null;
  credits: number;
  count: number;
}

export function computeSemesterTrends(
  cache: GradesCache,
  mode: MetricMode
): SemesterTrendPoint[] {
  const desc = getMetricDescriptor(mode);
  const list = sortedSemesters(cache, false);
  const out: SemesterTrendPoint[] = [];
  for (const sem of list) {
    const scoped = filterScoresByMode(sem.scores, mode);
    const m = computeMetrics(scoped);
    const value = desc.kind === 'score' ? m.weightedScore : m.weightedGpa;
    if (value !== null) {
      out.push({
        key: semesterKey(sem.xnm, sem.xqm),
        shortLabel: semesterShortLabel(sem.xnm, sem.xqm),
        label: sem.semesterName,
        value,
        gpa: m.weightedGpa,
        weightedScore: m.weightedScore,
        credits: m.totalCredits,
        count: m.count
      });
    }
  }
  return out;
}

export interface DistributionBucket {
  id: string;
  label: string;
  range: string;
  count: number;
  percent: number;
  tone: 'green' | 'blue' | 'indigo' | 'orange' | 'red';
}

export function computeScoreDistribution(scores: ScoreItem[]): DistributionBucket[] {
  const buckets: DistributionBucket[] = [
    { id: '90', label: '优秀', range: '90–100', count: 0, percent: 0, tone: 'green' },
    { id: '80', label: '良好', range: '80–89', count: 0, percent: 0, tone: 'blue' },
    { id: '70', label: '中等', range: '70–79', count: 0, percent: 0, tone: 'indigo' },
    { id: '60', label: '及格', range: '60–69', count: 0, percent: 0, tone: 'orange' },
    { id: '0', label: '不及格', range: '< 60', count: 0, percent: 0, tone: 'red' }
  ];

  let total = 0;
  for (const s of scores) {
    const val = parseNumericScore(s);
    if (val === null) continue;
    total += 1;
    if (val >= 90) buckets[0].count += 1;
    else if (val >= 80) buckets[1].count += 1;
    else if (val >= 70) buckets[2].count += 1;
    else if (val >= 60) buckets[3].count += 1;
    else buckets[4].count += 1;
  }

  if (total > 0) {
    for (const b of buckets) {
      b.percent = (b.count / total) * 100;
    }
  }
  return buckets;
}

export interface NatureBreakdownItem {
  nature: string;
  count: number;
  credits: number;
  weightedGpa: number | null;
  weightedScore: number | null;
  percentCredits: number;
}

export function computeNatureBreakdown(scores: ScoreItem[]): NatureBreakdownItem[] {
  const groups = new Map<string, ScoreItem[]>();
  for (const s of scores) {
    const nature = s.courseNature.trim() || '未分类';
    const arr = groups.get(nature) ?? [];
    arr.push(s);
    groups.set(nature, arr);
  }
  const totalCredits = Array.from(groups.values())
    .flat()
    .reduce((acc, s) => acc + (parseNumericCredit(s) ?? 0), 0);

  return Array.from(groups.entries())
    .map(([nature, items]) => {
      const m = computeMetrics(items);
      return {
        nature,
        count: m.count,
        credits: m.totalCredits,
        weightedGpa: m.weightedGpa,
        weightedScore: m.weightedScore,
        percentCredits: totalCredits > 0 ? (m.totalCredits / totalCredits) * 100 : 0
      };
    })
    .sort((a, b) => b.credits - a.credits || b.count - a.count);
}

export function scoreTone(item: ScoreItem): 'green' | 'blue' | 'orange' | 'red' | 'neutral' {
  const v = parseNumericScore(item);
  if (v === null) return 'neutral';
  if (v >= 90) return 'green';
  if (v >= 80) return 'blue';
  if (v >= 60) return 'orange';
  return 'red';
}

export function formatTime(iso: string | null | undefined, fallback = '—'): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatShortTime(iso: string | null | undefined, fallback = '—'): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(iso: string | null | undefined, fallback = '尚未更新'): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatCountdown(targetIso: string | null | undefined, nowMs: number): string {
  if (!targetIso) return '未启用';
  const target = new Date(targetIso).getTime();
  if (Number.isNaN(target)) return '计算中';
  const diffSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  if (diffSec === 0) return '即将查询';
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}时${m % 60}分后`;
  }
  return m > 0 ? `${m}分${String(s).padStart(2, '0')}秒后` : `${s}秒后`;
}

function csvCell(v: string): string {
  if (/[",\r\n]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

export function buildCsvExport(scores: ScoreItem[]): string {
  const header = ['学年', '学期', '课程名称', '课程代码', '课程性质', '成绩', '百分成绩', '绩点', '学分', '考试性质', '开课学院', '任课教师'];
  const rows = scores.map((s) =>
    [
      semesterLabel(s.xnm, s.xqm).split(' ')[0] ?? s.xnm,
      s.xqm === '3' ? '上学期' : s.xqm === '12' ? '下学期' : s.xqm === '16' ? '短学期' : s.xqm,
      s.courseName,
      s.courseCode,
      s.courseNature,
      s.score,
      s.percentageScore !== null ? String(s.percentageScore) : '',
      s.gradePoint,
      s.credit,
      s.examNature,
      s.department,
      s.teacher
    ]
      .map((cell) => csvCell(cell || ''))
      .join(',')
  );
  return [header.join(','), ...rows].join('\r\n') + '\r\n';
}

export function buildMarkdownExport(title: string, scores: ScoreItem[]): string {
  const allM = computeMetrics(scores);
  const reqM = computeMetrics(scores.filter(isRequiredCourse));
  const summaryParts = [`共 ${allM.count} 门课程`, `总学分 ${allM.totalCredits.toFixed(1)}`];
  if (reqM.weightedScore !== null) summaryParts.push(`必修加权均分 ${reqM.weightedScore.toFixed(2)}`);
  if (allM.weightedScore !== null) summaryParts.push(`全课程均分 ${allM.weightedScore.toFixed(2)}`);
  if (allM.weightedGpa !== null) summaryParts.push(`全课程 GPA ${allM.weightedGpa.toFixed(3)}`);

  const lines = [
    `# ${title}`,
    '',
    `> ${summaryParts.join(' · ')}`,
    '',
    '| 学期 | 课程名称 | 课程性质 | 成绩 | 绩点 | 学分 | 考试性质 |',
    '| --- | --- | --- | :---: | :---: | :---: | :---: |',
    ...scores.map(
      (s) =>
        `| ${semesterShortLabel(s.xnm, s.xqm)} | ${s.courseName.replace(/\|/g, '/')} | ${s.courseNature || '—'} | **${s.score}** | ${s.gradePoint || '—'} | ${s.credit || '—'} | ${s.examNature || '—'} |`
    ),
    ''
  ];
  return lines.join('\n');
}

export function buildPlainTextExport(title: string, scores: ScoreItem[]): string {
  const allM = computeMetrics(scores);
  const reqM = computeMetrics(scores.filter(isRequiredCourse));
  const metricsStr = [
    reqM.weightedScore !== null ? `必修均分 ${reqM.weightedScore.toFixed(2)}` : null,
    allM.weightedScore !== null ? `全部均分 ${allM.weightedScore.toFixed(2)}` : null,
    allM.weightedGpa !== null ? `GPA ${allM.weightedGpa.toFixed(3)}` : null
  ]
    .filter(Boolean)
    .join('，');
  const head = `${title}（共 ${allM.count} 门，总学分 ${allM.totalCredits.toFixed(1)}${metricsStr ? `，${metricsStr}` : ''}）`;
  const rows = scores.map(
    (s) =>
      `[${semesterShortLabel(s.xnm, s.xqm)}] ${s.courseName} | 成绩 ${s.score} | 绩点 ${s.gradePoint || '-'} | 学分 ${s.credit || '-'}`
  );
  return [head, ...rows].join('\n');
}
