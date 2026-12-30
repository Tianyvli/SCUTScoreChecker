import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from './api';
import { AnalyticsView } from './components/AnalyticsView';
import { GradesView } from './components/GradesView';
import { LogsView } from './components/LogsView';
import { MonitorView } from './components/MonitorView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import type { AppConfig, AppSnapshot, NavTab } from './types';
import { allCachedScores, semesterKey } from './utils/grades';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('monitor');
  const [authBusy, setAuthBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  // Load initial snapshot & subscribe to live backend state changes
  useEffect(() => {
    let active = true;
    void api.getSnapshot().then((snap) => {
      if (active) setSnapshot(snap);
    });

    let unlisten: (() => void) | null = null;
    void api.onStateChanged((next) => {
      if (active) setSnapshot(next);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Sync light/dark theme attribute on document root
  const themePref = snapshot?.config.theme ?? 'system';
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = themePref === 'system' ? (mq.matches ? 'dark' : 'light') : themePref;
      root.dataset.theme = resolved;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themePref]);

  const handleSaveConfig = useCallback(
    async (nextConfig: AppConfig, silent = false) => {
      try {
        const updated = await api.saveConfig(nextConfig);
        setSnapshot(updated);
        if (!silent) showToast('设置已保存', 'success');
      } catch (err) {
        showToast(String(err), 'error');
      }
    },
    [showToast]
  );

  const handleUpdateConfigPatch = useCallback(
    async (patch: Partial<AppConfig>, silent = true) => {
      if (!snapshot) return;
      await handleSaveConfig({ ...snapshot.config, ...patch }, silent);
    },
    [snapshot, handleSaveConfig]
  );

  const handleToggleSidebar = useCallback(() => {
    if (!snapshot) return;
    void handleUpdateConfigPatch({ sidebarCollapsed: !snapshot.config.sidebarCollapsed }, true);
  }, [snapshot, handleUpdateConfigPatch]);

  // Global keyboard shortcuts: Ctrl+B / Ctrl+\ toggles sidebar, Ctrl+1..5 switches views
  useEffect(() => {
    const tabByKey: Record<string, NavTab> = {
      '1': 'monitor',
      '2': 'grades',
      '3': 'analytics',
      '4': 'logs',
      '5': 'settings'
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === 'b' || e.key === '\\') {
        e.preventDefault();
        handleToggleSidebar();
        return;
      }
      const targetTab = tabByKey[e.key];
      if (targetTab) {
        e.preventDefault();
        setActiveTab(targetTab);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleSidebar]);

  const handleCycleTheme = useCallback(() => {
    if (!snapshot) return;
    const order: AppConfig['theme'][] = ['system', 'light', 'dark'];
    const idx = order.indexOf(snapshot.config.theme);
    const next = order[(idx + 1) % order.length];
    void handleUpdateConfigPatch({ theme: next }, true);
  }, [snapshot, handleUpdateConfigPatch]);

  const handleLogin = useCallback(
    async (switchAccount: boolean) => {
      setAuthBusy(true);
      try {
        const updated = await api.startLogin(switchAccount);
        setSnapshot(updated);
        showToast(switchAccount ? '已切换账号并完成登录验证' : '登录验证通过，成绩已同步', 'success');
      } catch (err) {
        const msg = String(err);
        if (!msg.includes('取消') && !msg.includes('已关闭')) {
          showToast(msg, 'error');
        }
      } finally {
        setAuthBusy(false);
      }
    },
    [showToast]
  );

  const handleLogout = useCallback(async () => {
    setAuthBusy(true);
    try {
      const updated = await api.logout();
      setSnapshot(updated);
      showToast('已退出登录并清理本地会话与缓存', 'info');
    } catch (err) {
      showToast(String(err), 'error');
    } finally {
      setAuthBusy(false);
    }
  }, [showToast]);

  const handleRedetect = useCallback(async () => {
    setAuthBusy(true);
    try {
      const updated = await api.redetectNetwork();
      setSnapshot(updated);
      showToast(updated.connection.message, updated.connection.mode === 'unavailable' ? 'error' : 'info');
    } catch (err) {
      showToast(String(err), 'error');
    } finally {
      setAuthBusy(false);
    }
  }, [showToast]);

  const handleQueryNow = useCallback(
    async (xnm?: string, xqm?: string) => {
      setActionBusy(true);
      try {
        const outcome = await api.queryNow(xnm, xqm);
        if (outcome.addedCount > 0) {
          showToast(
            `发现 ${outcome.addedCount} 门新成绩：${outcome.addedCourses.join('、')}`,
            'success'
          );
        } else {
          showToast(`${outcome.semesterName} 已更新，共 ${outcome.totalCount} 门课程`, 'success');
        }
      } catch (err) {
        const msg = String(err);
        if (!msg.includes('取消') && !msg.includes('已关闭')) {
          showToast(msg, 'error');
        }
      } finally {
        setActionBusy(false);
      }
    },
    [showToast]
  );

  const handleSyncAll = useCallback(async () => {
    setActionBusy(true);
    try {
      const res = await api.syncAllSemesters();
      showToast(`已同步 ${res.semesterCount} 个学期，共 ${res.totalCourses} 门课程`, 'success');
    } catch (err) {
      const msg = String(err);
      if (!msg.includes('取消') && !msg.includes('已关闭')) {
        showToast(msg, 'error');
      }
    } finally {
      setActionBusy(false);
    }
  }, [showToast]);

  const handleToggleScheduler = useCallback(async () => {
    setActionBusy(true);
    try {
      const active = await api.toggleScheduler();
      showToast(active ? '后台定时监控已开启' : '后台定时监控已暂停', active ? 'success' : 'info');
    } catch (err) {
      showToast(String(err), 'error');
    } finally {
      setActionBusy(false);
    }
  }, [showToast]);

  const handleTestChannel = useCallback(
    async (channel: 'desktop' | 'pushplus' | 'bark' | 'webhook', draft: AppConfig) => {
      try {
        const rec = await api.testNotification(channel, draft);
        showToast(`${rec.channel}：${rec.message}`, rec.ok ? 'success' : 'error');
      } catch (err) {
        showToast(String(err), 'error');
      }
    },
    [showToast]
  );

  const handleExportFile = useCallback(
    async (
      defaultFileName: string,
      filterName: string,
      extensions: string[],
      content: string
    ) => {
      try {
        const target = await api.pickSaveFile(defaultFileName, filterName, extensions);
        if (!target) return;
        await api.saveExportFile(target, content);
        showToast(`已导出至 ${target}`, 'success');
      } catch (err) {
        showToast(`导出失败：${err}`, 'error');
      }
    },
    [showToast]
  );

  const handleCopyText = useCallback(
    (text: string, label: string) => {
      void navigator.clipboard
        .writeText(text)
        .then(() => showToast(`已复制${label}到剪贴板`, 'success'))
        .catch(() => showToast('复制到剪贴板失败', 'error'));
    },
    [showToast]
  );

  const totalCourses = useMemo(
    () => (snapshot ? allCachedScores(snapshot.gradesCache).length : 0),
    [snapshot]
  );

  if (!snapshot) {
    return (
      <div className="boot-screen">
        <span>正在启动 SCUT 成绩助手...</span>
      </div>
    );
  }

  const busy = actionBusy || snapshot.scheduler.querying;
  const activeSemKey = semesterKey(snapshot.config.xnm, snapshot.config.xqm);

  return (
    <div className={`app-frame ${snapshot.config.sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        collapsed={snapshot.config.sidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        totalCourses={totalCourses}
        notificationCount={snapshot.notifications.length}
        timerActive={snapshot.scheduler.active}
        querying={snapshot.scheduler.querying}
        connection={snapshot.connection}
        auth={snapshot.auth}
        authBusy={authBusy}
        onLogin={handleLogin}
        onRedetect={handleRedetect}
        onLogout={handleLogout}
        theme={snapshot.config.theme}
        onCycleTheme={handleCycleTheme}
        storageMode={snapshot.storage.mode}
        appVersion={snapshot.appVersion}
      />

      <main className="main-stage">
        {activeTab === 'monitor' && (
          <MonitorView
            config={snapshot.config}
            academicYears={snapshot.academicYears}
            connection={snapshot.connection}
            auth={snapshot.auth}
            scheduler={snapshot.scheduler}
            gradesCache={snapshot.gradesCache}
            logs={snapshot.logs}
            notifications={snapshot.notifications}
            busy={busy}
            onUpdateConfig={(patch) => handleUpdateConfigPatch(patch, true)}
            onQueryNow={() => handleQueryNow()}
            onSyncAll={handleSyncAll}
            onToggleScheduler={handleToggleScheduler}
            onRedetect={handleRedetect}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'grades' && (
          <GradesView
            gradesCache={snapshot.gradesCache}
            activeSemesterKey={activeSemKey}
            metricMode={snapshot.config.metricMode}
            busy={busy}
            onSyncAll={handleSyncAll}
            onRefreshSemester={(xnm, xqm) => handleQueryNow(xnm, xqm)}
            onExportFile={handleExportFile}
            onCopyText={handleCopyText}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            gradesCache={snapshot.gradesCache}
            metricMode={snapshot.config.metricMode}
            busy={busy}
            onChangeMetricMode={(mode) => handleUpdateConfigPatch({ metricMode: mode }, true)}
            onSyncAll={handleSyncAll}
          />
        )}

        {activeTab === 'logs' && (
          <LogsView
            logs={snapshot.logs}
            notifications={snapshot.notifications}
            logPath={snapshot.storage.logFile}
            onClearLogs={api.clearLogs}
            onClearNotifications={api.clearNotifications}
            onOpenDataFolder={() => void api.openDataFolder()}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            config={snapshot.config}
            storage={snapshot.storage}
            busy={busy || authBusy}
            onSaveConfig={(next) => handleSaveConfig(next, false)}
            onTestChannel={handleTestChannel}
            onRedetect={handleRedetect}
            onOpenDataFolder={() => void api.openDataFolder()}
            onOpenExternalHelp={(url) => void api.openExternalHelp(url)}
          />
        )}
      </main>

      {toast && (
        <div key={toast.id} className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          {toast.text}
        </div>
      )}
    </div>
  );
}
