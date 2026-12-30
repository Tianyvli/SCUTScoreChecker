export type StorageMode = 'portable' | 'appdata';

export type NavTab = 'monitor' | 'grades' | 'analytics' | 'logs' | 'settings';

export type MetricMode = 'required_score' | 'all_score' | 'required_gpa' | 'all_gpa';

export type ConnectionMode = 'unknown' | 'campus_direct' | 'web_vpn' | 'unavailable';

export interface AcademicYearOption {
  value: string;
  label: string;
}

export interface StorageInfo {
  mode: StorageMode;
  baseDir: string;
  configFile: string;
  historyFile: string;
  gradesCacheFile: string;
  webviewDataDir: string;
  logFile: string;
  migratedFromLegacy: boolean;
}

export interface AppConfig {
  xnm: string;
  xqm: string;
  intervalMinutes: number;
  routePreference: 'auto' | 'campus_direct' | 'webvpn';
  notifyDesktop: boolean;
  notifyPushplus: boolean;
  pushplusToken: string;
  notifyBark: boolean;
  barkUrl: string;
  barkGroup: string;
  barkSound: string;
  notifyWebhook: boolean;
  webhookUrl: string;
  webhookPlatform: 'auto' | 'wecom' | 'dingtalk' | 'feishu' | 'custom';
  closeToTray: boolean;
  startMinimized: boolean;
  autoStart: boolean;
  theme: 'system' | 'light' | 'dark';
  sidebarCollapsed: boolean;
  metricMode: MetricMode;
}

export interface ConnectionStatus {
  mode: ConnectionMode;
  label: string;
  loginButtonLabel: string;
  detecting: boolean;
  detectedAt: string | null;
  message: string;
}

export interface AuthStatus {
  loggedIn: boolean;
  state: 'unknown' | 'checking' | 'logging_in' | 'ready' | 'logged_out' | 'expired' | 'error';
  message: string;
  routeMode: ConnectionMode;
  routeLabel: string;
  checkedAt: string | null;
}

export interface ScoreItem {
  xnm: string;
  xqm: string;
  courseName: string;
  score: string;
  percentageScore: number | null;
  gradePoint: string;
  credit: string;
  courseCode: string;
  courseNature: string;
  courseCategory: string;
  examNature: string;
  department: string;
  isDegreeCourse: string;
  scoreRemark: string;
  teacher: string;
}

export interface SemesterCacheEntry {
  xnm: string;
  xqm: string;
  semesterName: string;
  updatedAt: string;
  scores: ScoreItem[];
}

export interface GradesCache {
  semesters: Record<string, SemesterCacheEntry>;
}

export interface NotificationRecord {
  id: string;
  time: string;
  channel: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface LogEntry {
  time: string;
  level: 'info' | 'success' | 'warn' | 'error' | string;
  message: string;
}

export interface SchedulerStatus {
  active: boolean;
  querying: boolean;
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  newScoreKeys: string[];
}

export interface QueryOutcome {
  semesterKey: string;
  semesterName: string;
  totalCount: number;
  addedCount: number;
  addedCourses: string[];
  checkedAt: string;
}

export interface SyncAllOutcome {
  semesterCount: number;
  totalCourses: number;
  syncedAt: string;
}

export interface AppSnapshot {
  appVersion: string;
  storage: StorageInfo;
  config: AppConfig;
  academicYears: AcademicYearOption[];
  connection: ConnectionStatus;
  auth: AuthStatus;
  scheduler: SchedulerStatus;
  gradesCache: GradesCache;
  notifications: NotificationRecord[];
  logs: LogEntry[];
}
