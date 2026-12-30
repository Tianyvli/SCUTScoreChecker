import {
  Activity,
  BarChart3,
  BookOpen,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ScrollText,
  Settings,
  Sun,
  UserCheck,
  Wifi,
  WifiOff
} from 'lucide-react';
import type { AuthStatus, ConnectionStatus, NavTab, StorageMode } from '../types';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  totalCourses: number;
  notificationCount: number;
  timerActive: boolean;
  querying: boolean;
  connection: ConnectionStatus;
  auth: AuthStatus;
  authBusy: boolean;
  onLogin: (switchAccount: boolean) => void;
  onRedetect: () => void;
  onLogout: () => void;
  theme: 'system' | 'light' | 'dark';
  onCycleTheme: () => void;
  storageMode: StorageMode;
  appVersion: string;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  collapsed,
  onToggleCollapse,
  totalCourses,
  notificationCount,
  timerActive,
  querying,
  connection,
  auth,
  authBusy,
  onLogin,
  onRedetect,
  onLogout,
  theme,
  onCycleTheme,
  storageMode,
  appVersion
}: SidebarProps) {
  const navItems: {
    id: NavTab;
    label: string;
    icon: typeof Activity;
    badge?: number;
    liveDot?: boolean;
  }[] = [
    { id: 'monitor', label: '监控总览', icon: Activity, liveDot: timerActive },
    {
      id: 'grades',
      label: '成绩档案',
      icon: BookOpen,
      badge: totalCourses > 0 ? totalCourses : undefined
    },
    { id: 'analytics', label: '学业分析', icon: BarChart3 },
    {
      id: 'logs',
      label: '通知与日志',
      icon: ScrollText,
      badge: notificationCount > 0 ? notificationCount : undefined
    },
    { id: 'settings', label: '设置', icon: Settings }
  ];

  const themeLabel = theme === 'system' ? '自动' : theme === 'light' ? '浅色' : '深色';
  const ThemeIcon = theme === 'system' ? Monitor : theme === 'light' ? Sun : Moon;
  const routeOffline = connection.mode === 'unavailable';
  const routeBadgeChar =
    connection.mode === 'campus_direct'
      ? '校'
      : connection.mode === 'web_vpn'
        ? 'V'
        : '绩';

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="应用侧边栏">
      <div className="brand-bar">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true" title="SCUT 成绩助手">
            <svg viewBox="0 0 36 36" fill="none">
              <defs>
                <linearGradient id="scoreAppleBg" x1="0" y1="0" x2="8" y2="36" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#38ACFF" />
                  <stop offset="0.58" stopColor="#0072F5" />
                  <stop offset="1" stopColor="#2C48E0" />
                </linearGradient>
                <linearGradient id="scoreCheckBg" x1="0" y1="18" x2="0" y2="30" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#34D474" />
                  <stop offset="1" stopColor="#16A34A" />
                </linearGradient>
              </defs>
              <rect width="36" height="36" rx="8.5" fill="url(#scoreAppleBg)" />
              <rect x="10.2" y="7.2" width="18" height="21.4" rx="4.2" fill="#FFFFFF" fillOpacity="0.96" />
              <rect x="13.5" y="11" width="9.2" height="2" rx="1" fill="#007AFF" />
              <path
                d="M13.5 22.8L17.2 20L20.8 17.6L24.8 13.8"
                stroke="#0072F5"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="24.8" cy="13.8" r="2.2" fill="#30C466" stroke="#FFFFFF" strokeWidth="1" />
              <rect
                x="5.8"
                y="18.2"
                width="10.4"
                height="10.4"
                rx="3.3"
                fill="url(#scoreCheckBg)"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="0.6"
              />
              <path
                d="M8.8 23.5L10.4 25.1L13.5 21.8"
                stroke="#FFFFFF"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          {!collapsed && (
            <div className="brand-copy">
              <span className="brand-title">SCUT 成绩助手</span>
              <span className="brand-sub">教务监控 · 学业分析</span>
            </div>
          )}
        </div>

        <button
          type="button"
          className="icon-btn-subtle sidebar-toggle-btn"
          onClick={onToggleCollapse}
          title={collapsed ? '展开侧边栏 (Ctrl+B)' : '收起侧边栏 (Ctrl+B)'}
          aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
        >
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>
      </div>

      {!collapsed && <div className="nav-section-label">工作台</div>}
      <nav className="nav-list" aria-label="主导航">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${active ? 'active' : ''}`}
              onClick={() => onSelectTab(item.id)}
              title={
                collapsed
                  ? item.badge !== undefined
                    ? `${item.label} (${item.badge})`
                    : item.label
                  : undefined
              }
            >
              <Icon
                size={16.5}
                strokeWidth={2}
                className={`nav-icon ${item.id === 'monitor' && querying ? 'pulse' : ''}`}
              />
              {!collapsed && <span className="nav-label">{item.label}</span>}
              {!collapsed && item.liveDot && <span className="nav-live-pill">运行中</span>}
              {!collapsed && !item.liveDot && item.badge !== undefined && (
                <span className="nav-badge">{item.badge}</span>
              )}
              {collapsed && (item.liveDot || item.badge !== undefined) && (
                <span className={`nav-dot-mini ${item.liveDot ? 'live' : ''}`} />
              )}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        {collapsed ? (
          <div className="collapsed-footer">
            <button
              type="button"
              className="auth-avatar-btn"
              data-state={auth.state}
              title={
                auth.loggedIn
                  ? `${auth.message}（点击展开侧边栏管理账号）`
                  : `${auth.message}（点击登录教务系统）`
              }
              onClick={() => (auth.loggedIn ? onToggleCollapse() : onLogin(false))}
            >
              <div className="auth-avatar" aria-hidden="true">
                <span>{routeBadgeChar}</span>
                <span className="auth-dot" />
              </div>
            </button>
            <button
              type="button"
              className="icon-btn-subtle"
              onClick={onCycleTheme}
              title={`切换外观（当前：${themeLabel}）`}
            >
              <ThemeIcon size={15} />
            </button>
          </div>
        ) : (
          <>
            <div className="auth-card" data-state={auth.state}>
              <div className="auth-card-head">
                <div className="auth-avatar" aria-hidden="true">
                  <span>{routeBadgeChar}</span>
                  <span className="auth-dot" />
                </div>
                <div className="auth-identity">
                  <span className="auth-title">
                    {auth.loggedIn
                      ? `${connection.label} · 已登录`
                      : auth.state === 'logging_in'
                        ? '正在认证中'
                        : auth.state === 'checking' || connection.detecting
                          ? '检测会话中'
                          : auth.state === 'expired'
                            ? '会话已过期'
                            : '未登录教务'}
                  </span>
                  <span className="auth-desc" title={auth.message}>
                    {routeOffline ? (
                      <span className="inline-route-tag offline">
                        <WifiOff size={11} className="shrink-0" />
                        <span className="truncate-text">{connection.label}</span>
                      </span>
                    ) : (
                      <span className="inline-route-tag">
                        <Wifi size={11} className="shrink-0" />
                        <span className="truncate-text">{auth.message}</span>
                      </span>
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-btn-subtle"
                  title="重新探测网络并校验会话"
                  disabled={authBusy || connection.detecting}
                  onClick={onRedetect}
                >
                  <RefreshCw size={13} className={authBusy || connection.detecting ? 'spin' : ''} />
                </button>
              </div>

              {auth.loggedIn ? (
                <div className="auth-actions">
                  <button
                    type="button"
                    className="btn-xs secondary"
                    disabled={authBusy || querying}
                    onClick={() => onLogin(true)}
                  >
                    <UserCheck size={13} />
                    <span>切换账号</span>
                  </button>
                  <button
                    type="button"
                    className="btn-xs ghost"
                    disabled={authBusy || querying}
                    onClick={onLogout}
                  >
                    <LogOut size={13} />
                    <span>退出</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-xs primary full"
                  disabled={authBusy || connection.detecting}
                  onClick={() => (routeOffline ? onRedetect() : onLogin(false))}
                >
                  <LogIn size={13} />
                  <span>
                    {auth.state === 'logging_in'
                      ? '切换到登录窗'
                      : routeOffline
                        ? '重新检测网络'
                        : connection.loginButtonLabel}
                  </span>
                </button>
              )}
            </div>

            <div className="sidebar-meta">
              <button
                type="button"
                className="meta-pill"
                onClick={onCycleTheme}
                title="点击切换外观（跟随系统 / 浅色 / 深色）"
              >
                <ThemeIcon size={12.5} />
                <span>{themeLabel}</span>
              </button>
              <span
                className="meta-version"
                title={
                  storageMode === 'portable'
                    ? '绿色便携模式：数据保存在程序同级目录'
                    : '系统目录模式：数据保存在系统应用目录'
                }
              >
                {storageMode === 'portable' ? '便携' : '本地'} · v{appVersion}
              </span>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
