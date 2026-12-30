import {
  Bell,
  CheckCircle2,
  FolderOpen,
  Search,
  Trash2,
  XCircle
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { LogEntry, NotificationRecord } from '../types';
import { formatDateTime, formatTime } from '../utils/grades';

interface LogsViewProps {
  logs: LogEntry[];
  notifications: NotificationRecord[];
  logPath: string;
  onClearLogs: () => Promise<void>;
  onClearNotifications: () => Promise<void>;
  onOpenDataFolder: () => void;
}

export function LogsView({
  logs,
  notifications,
  logPath,
  onClearLogs,
  onClearNotifications,
  onOpenDataFolder
}: LogsViewProps) {
  const [tab, setTab] = useState<'console' | 'notifications'>('console');
  const [levelFilter, setLevelFilter] = useState<'all' | 'info' | 'success' | 'warn' | 'error'>('all');
  const [search, setSearch] = useState('');

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...logs]
      .reverse()
      .filter((item) => {
        if (levelFilter !== 'all' && item.level !== levelFilter) return false;
        if (!q) return true;
        return item.message.toLowerCase().includes(q);
      });
  }, [logs, levelFilter, search]);

  const orderedNotifications = useMemo(() => [...notifications].reverse(), [notifications]);

  return (
    <div className="view-shell">
      <header className="view-header">
        <div>
          <h1>通知与日志</h1>
          <p className="view-subtitle">
            实时运行控制台与各渠道消息推送回执（完整日志同步写入 <code>{logPath}</code>）。
          </p>
        </div>
        <div className="header-actions">
          <div className="segmented-control" role="tablist" aria-label="日志与通知视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'console'}
              className={`seg-btn ${tab === 'console' ? 'active' : ''}`}
              onClick={() => setTab('console')}
            >
              运行日志 ({logs.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'notifications'}
              className={`seg-btn ${tab === 'notifications' ? 'active' : ''}`}
              onClick={() => setTab('notifications')}
            >
              推送记录 ({notifications.length})
            </button>
          </div>
        </div>
      </header>

      <div className="view-body">
        <div className="content-stack">
          {tab === 'console' ? (
            <>
              <div className="toolbar-row">
                <div className="chip-row">
                  {(
                    [
                      { id: 'all', label: '全部' },
                      { id: 'info', label: '信息' },
                      { id: 'success', label: '成功' },
                      { id: 'warn', label: '警告' },
                      { id: 'error', label: '错误' }
                    ] as const
                  ).map((lv) => (
                    <button
                      key={lv.id}
                      type="button"
                      className={`chip-btn ${levelFilter === lv.id ? 'active' : ''}`}
                      onClick={() => setLevelFilter(lv.id)}
                    >
                      {lv.label}
                    </button>
                  ))}
                </div>

                <div className="toolbar-right">
                  <div className="search-capsule compact">
                    <Search size={13.5} />
                    <input
                      type="search"
                      placeholder="过滤日志关键词..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn secondary compact"
                    onClick={onOpenDataFolder}
                  >
                    <FolderOpen size={13.5} />
                    <span>打开日志目录</span>
                  </button>
                  <button
                    type="button"
                    className="btn secondary compact"
                    disabled={logs.length === 0}
                    onClick={() => void onClearLogs()}
                  >
                    <Trash2 size={13.5} />
                    <span>清空视图</span>
                  </button>
                </div>
              </div>

              <section className="apple-group console-panel">
                {filteredLogs.length === 0 ? (
                  <div className="console-empty">没有符合条件的运行日志</div>
                ) : (
                  filteredLogs.map((entry, idx) => (
                    <div key={`${entry.time}-${idx}`} className="console-row">
                      <span className={`console-dot level-${entry.level}`} />
                      <span className="console-time">{formatTime(entry.time)}</span>
                      <span className="console-msg">{entry.message}</span>
                    </div>
                  ))
                )}
              </section>
            </>
          ) : (
            <>
              <div className="toolbar-row">
                <span className="group-caption">最近 100 条多渠道通知发送回执</span>
                <button
                  type="button"
                  className="btn secondary compact"
                  disabled={notifications.length === 0}
                  onClick={() => void onClearNotifications()}
                >
                  <Trash2 size={13.5} />
                  <span>清空记录</span>
                </button>
              </div>

              <section className="apple-group">
                {orderedNotifications.length === 0 ? (
                  <div className="empty-state compact">
                    <Bell size={26} strokeWidth={1.6} />
                    <strong>暂无通知记录</strong>
                    <p>在“设置”中测试推送，或在定时监控发现新成绩后，每次发送状态都会记录在这里。</p>
                  </div>
                ) : (
                  orderedNotifications.map((rec) => (
                    <div key={rec.id} className="apple-row notify-history-row">
                      <div className="notify-status-icon">
                        {rec.ok ? (
                          <CheckCircle2 size={16} className="text-green" />
                        ) : (
                          <XCircle size={16} className="text-red" />
                        )}
                      </div>
                      <div className="notify-history-body">
                        <div className="notify-history-head">
                          <span className="channel-tag on">{rec.channel}</span>
                          <strong>{rec.title}</strong>
                          <span className="notify-time mono">{formatDateTime(rec.time)}</span>
                        </div>
                        <p className={`notify-detail ${rec.ok ? '' : 'error'}`}>{rec.message}</p>
                      </div>
                    </div>
                  ))
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
