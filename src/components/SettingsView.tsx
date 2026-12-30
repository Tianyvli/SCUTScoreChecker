import {
  Bell,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Save,
  Send
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppConfig, StorageInfo } from '../types';
import { METRIC_MODES } from '../utils/grades';

interface SettingsViewProps {
  config: AppConfig;
  storage: StorageInfo;
  busy: boolean;
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onTestChannel: (
    channel: 'desktop' | 'pushplus' | 'bark' | 'webhook',
    draft: AppConfig
  ) => Promise<void>;
  onRedetect: () => Promise<void>;
  onOpenDataFolder: () => void;
  onOpenExternalHelp: (url: string) => void;
}

export function SettingsView({
  config,
  storage,
  busy,
  onSaveConfig,
  onTestChannel,
  onRedetect,
  onOpenDataFolder,
  onOpenExternalHelp
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AppConfig>(config);
  const [saving, setSaving] = useState(false);
  const [testingChannel, setTestingChannel] = useState<string | null>(null);
  const [revealPushPlus, setRevealPushPlus] = useState(false);
  const [revealBark, setRevealBark] = useState(false);
  const [revealWebhook, setRevealWebhook] = useState(false);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(config);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveConfig(draft);
    } finally {
      setSaving(false);
    }
  };

  const applyImmediate = async (patch: Partial<AppConfig>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    await onSaveConfig(next);
  };

  const handleTest = async (channel: 'desktop' | 'pushplus' | 'bark' | 'webhook') => {
    setTestingChannel(channel);
    try {
      await onTestChannel(channel, draft);
    } finally {
      setTestingChannel(null);
    }
  };

  return (
    <div className="view-shell">
      <header className="view-header">
        <div>
          <h1>设置</h1>
          <p className="view-subtitle">
            外观主题、多渠道推送通知、后台托盘驻留、开机自启与数据存储位置。
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn primary"
            disabled={saving || !dirty}
            onClick={handleSave}
          >
            <Save size={14.5} />
            <span>{saving ? '保存中...' : dirty ? '保存更改' : '已保存'}</span>
          </button>
        </div>
      </header>

      <div className="view-body">
        <div className="settings-container">
          {/* Appearance */}
          <div className="group-section">
            <div className="group-caption">外观</div>
            <section className="apple-group">
              <div className="apple-row appearance-row">
                <div className="row-label-col">
                  <strong>主题模式</strong>
                  <span>选择软件界面的浅色或深色外观，同步联动 Windows 原生标题栏</span>
                </div>
                <div className="appearance-picker" role="radiogroup" aria-label="外观主题">
                  {(
                    [
                      { id: 'light', label: '浅色' },
                      { id: 'dark', label: '深色' },
                      { id: 'system', label: '自动' }
                    ] as const
                  ).map((opt) => {
                    const selected = draft.theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`appearance-card ${selected ? 'active' : ''}`}
                        onClick={() => void applyImmediate({ theme: opt.id })}
                      >
                        <div className={`appearance-thumb thumb-${opt.id}`} aria-hidden="true">
                          <span className="thumb-dots" />
                          <span className="thumb-sidebar" />
                          <span className="thumb-card" />
                        </div>
                        <span className="appearance-label">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="apple-row kv-row">
                <div className="row-label-col">
                  <strong>默认核心展示指标</strong>
                  <span>控制总览卡片、成绩档案侧栏与学业分析曲线优先呈现必修均分或 GPA</span>
                </div>
                <div className="segmented-control" role="radiogroup" aria-label="默认核心展示指标">
                  {METRIC_MODES.map((m) => (
                    <button
                      key={m.mode}
                      type="button"
                      role="radio"
                      aria-checked={draft.metricMode === m.mode}
                      className={`seg-btn ${draft.metricMode === m.mode ? 'active' : ''}`}
                      onClick={() => void applyImmediate({ metricMode: m.mode })}
                    >
                      {m.shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Background Tray & Auto-Start */}
          <div className="group-section">
            <div className="group-caption">后台驻留与托盘</div>
            <section className="apple-group">
              <div className="apple-row kv-row">
                <div className="row-label-col">
                  <strong>关闭主窗口行为</strong>
                  <span>开启定时查询时推荐“最小化到托盘”，右键托盘图标可随时退出</span>
                </div>
                <div className="segmented-control" role="radiogroup" aria-label="关闭窗口行为">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={draft.closeToTray}
                    className={`seg-btn ${draft.closeToTray ? 'active' : ''}`}
                    onClick={() => void applyImmediate({ closeToTray: true })}
                  >
                    最小化到托盘
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!draft.closeToTray}
                    className={`seg-btn ${!draft.closeToTray ? 'active' : ''}`}
                    onClick={() => void applyImmediate({ closeToTray: false })}
                  >
                    直接退出
                  </button>
                </div>
              </div>

              <div className="apple-row kv-row">
                <div className="row-label-col">
                  <strong>启动后最小化到托盘</strong>
                  <span>打开软件时不弹出主窗口，静默驻留任务栏托盘</span>
                </div>
                <label className="apple-switch">
                  <input
                    type="checkbox"
                    checked={draft.startMinimized}
                    onChange={(e) => void applyImmediate({ startMinimized: e.target.checked })}
                  />
                  <span className="switch-track" />
                </label>
              </div>

              <div className="apple-row kv-row">
                <div className="row-label-col">
                  <strong>开机自动启动</strong>
                  <span>写入当前用户 Windows 启动项（无需管理员权限）</span>
                </div>
                <label className="apple-switch">
                  <input
                    type="checkbox"
                    checked={draft.autoStart}
                    onChange={(e) => void applyImmediate({ autoStart: e.target.checked })}
                  />
                  <span className="switch-track" />
                </label>
              </div>
            </section>
          </div>

          {/* Multi-Channel Notifications */}
          <div className="group-section">
            <div className="group-caption">多渠道消息通知</div>
            <section className="apple-group">
              {/* Desktop */}
              <div className="apple-row kv-row">
                <div className="row-label-col">
                  <strong>Windows 桌面通知</strong>
                  <span>通过系统通知中心提醒新成绩与会话过期（无需安装程序）</span>
                </div>
                <div className="inline-controls">
                  <button
                    type="button"
                    className="btn-xs secondary"
                    disabled={testingChannel === 'desktop'}
                    onClick={() => void handleTest('desktop')}
                  >
                    <Bell size={12.5} />
                    <span>{testingChannel === 'desktop' ? '发送中...' : '测试'}</span>
                  </button>
                  <label className="apple-switch">
                    <input
                      type="checkbox"
                      checked={draft.notifyDesktop}
                      onChange={(e) => void applyImmediate({ notifyDesktop: e.target.checked })}
                    />
                    <span className="switch-track" />
                  </label>
                </div>
              </div>

              {/* PushPlus */}
              <div className="apple-row stack-row">
                <div className="row-head-inline">
                  <div className="row-label-col">
                    <strong>PushPlus 微信推送</strong>
                    <span>出分时发送带高亮新成绩与本学期 GPA 的精美 HTML 卡片到微信</span>
                  </div>
                  <div className="inline-controls">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenExternalHelp('https://www.pushplus.plus/push1.html')}
                    >
                      <span>如何获取 token</span>
                      <ExternalLink size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn-xs secondary"
                      disabled={testingChannel === 'pushplus'}
                      onClick={() => void handleTest('pushplus')}
                    >
                      <Send size={12} />
                      <span>{testingChannel === 'pushplus' ? '测试中...' : '测试'}</span>
                    </button>
                    <label className="apple-switch">
                      <input
                        type="checkbox"
                        checked={draft.notifyPushplus}
                        onChange={(e) => setDraft({ ...draft, notifyPushplus: e.target.checked })}
                      />
                      <span className="switch-track" />
                    </label>
                  </div>
                </div>
                <div className="secret-input-row">
                  <input
                    type={revealPushPlus ? 'text' : 'password'}
                    placeholder="输入 PushPlus token（仅保存在本机配置文件）"
                    value={draft.pushplusToken}
                    onChange={(e) => setDraft({ ...draft, pushplusToken: e.target.value })}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="icon-btn-subtle"
                    onClick={() => setRevealPushPlus((v) => !v)}
                    title={revealPushPlus ? '隐藏 token' : '显示 token'}
                  >
                    {revealPushPlus ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {/* Bark */}
              <div className="apple-row stack-row">
                <div className="row-head-inline">
                  <div className="row-label-col">
                    <strong>Bark（iOS 推送）</strong>
                    <span>支持填写 Device Key（自动补全 api.day.app）或自建 Bark 完整地址</span>
                  </div>
                  <div className="inline-controls">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenExternalHelp('https://bark.day.app/')}
                    >
                      <span>Bark 说明</span>
                      <ExternalLink size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn-xs secondary"
                      disabled={testingChannel === 'bark'}
                      onClick={() => void handleTest('bark')}
                    >
                      <Send size={12} />
                      <span>{testingChannel === 'bark' ? '测试中...' : '测试'}</span>
                    </button>
                    <label className="apple-switch">
                      <input
                        type="checkbox"
                        checked={draft.notifyBark}
                        onChange={(e) => setDraft({ ...draft, notifyBark: e.target.checked })}
                      />
                      <span className="switch-track" />
                    </label>
                  </div>
                </div>

                <div className="secret-input-row">
                  <input
                    type={revealBark ? 'text' : 'password'}
                    placeholder="例如：https://api.day.app/你的Key 或直接填 Device Key"
                    value={draft.barkUrl}
                    onChange={(e) => setDraft({ ...draft, barkUrl: e.target.value })}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="icon-btn-subtle"
                    onClick={() => setRevealBark((v) => !v)}
                    title={revealBark ? '隐藏 Bark 地址' : '显示 Bark 地址'}
                  >
                    {revealBark ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>

                <div className="form-grid-2">
                  <div className="form-row">
                    <label htmlFor="barkGroup">推送分组（可选）</label>
                    <input
                      id="barkGroup"
                      type="text"
                      value={draft.barkGroup}
                      onChange={(e) => setDraft({ ...draft, barkGroup: e.target.value })}
                      placeholder="SCUT成绩助手"
                    />
                  </div>
                  <div className="form-row">
                    <label htmlFor="barkSound">提示音（可选）</label>
                    <select
                      id="barkSound"
                      className="apple-select full"
                      value={draft.barkSound}
                      onChange={(e) => setDraft({ ...draft, barkSound: e.target.value })}
                    >
                      <option value="">默认提示音</option>
                      <option value="bell">Bell（清脆铃声）</option>
                      <option value="glass">Glass（玻璃音）</option>
                      <option value="chime">Chime（风铃）</option>
                      <option value="minuet">Minuet（小步舞曲）</option>
                      <option value="silence">静音</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Webhook */}
              <div className="apple-row stack-row">
                <div className="row-head-inline">
                  <div className="row-label-col">
                    <strong>自定义 Webhook（企微 / 钉钉 / 飞书 / 通用 JSON）</strong>
                    <span>默认按 URL 自动识别机器人协议格式，也可手动指定</span>
                  </div>
                  <div className="inline-controls">
                    <button
                      type="button"
                      className="btn-xs secondary"
                      disabled={testingChannel === 'webhook'}
                      onClick={() => void handleTest('webhook')}
                    >
                      <Send size={12} />
                      <span>{testingChannel === 'webhook' ? '测试中...' : '测试'}</span>
                    </button>
                    <label className="apple-switch">
                      <input
                        type="checkbox"
                        checked={draft.notifyWebhook}
                        onChange={(e) => setDraft({ ...draft, notifyWebhook: e.target.checked })}
                      />
                      <span className="switch-track" />
                    </label>
                  </div>
                </div>

                <div className="segmented-control" role="radiogroup" aria-label="Webhook 平台类型">
                  {(
                    [
                      { id: 'auto', label: '自动识别' },
                      { id: 'wecom', label: '企业微信' },
                      { id: 'dingtalk', label: '钉钉' },
                      { id: 'feishu', label: '飞书' },
                      { id: 'custom', label: '通用 JSON' }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={draft.webhookPlatform === opt.id}
                      className={`seg-btn ${draft.webhookPlatform === opt.id ? 'active' : ''}`}
                      onClick={() => setDraft({ ...draft, webhookPlatform: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="secret-input-row">
                  <input
                    type={revealWebhook ? 'text' : 'password'}
                    placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
                    value={draft.webhookUrl}
                    onChange={(e) => setDraft({ ...draft, webhookUrl: e.target.value })}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="icon-btn-subtle"
                    onClick={() => setRevealWebhook((v) => !v)}
                    title={revealWebhook ? '隐藏 Webhook URL' : '显示 Webhook URL'}
                  >
                    {revealWebhook ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Network */}
          <div className="group-section">
            <div className="group-caption-row">
              <span className="group-caption">网络与教务入口</span>
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() => void onRedetect()}
              >
                <RefreshCw size={12.5} className={busy ? 'spin' : ''} />
                <span>立即重新探测</span>
              </button>
            </div>
            <section className="apple-group">
              <div className="apple-row path-row">
                <span className="path-key">校园网直连</span>
                <code className="path-val">http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/...</code>
              </div>
              <div className="apple-row path-row">
                <span className="path-key">校外 WebVPN</span>
                <code className="path-val">https://webvpn.scut.edu.cn/ → xsjw2018-jw.webvpn.scut.edu.cn</code>
              </div>
            </section>
          </div>

          {/* Storage */}
          <div className="group-section">
            <div className="group-caption-row">
              <span className="group-caption">存储模式与数据位置</span>
              <button type="button" className="link-btn" onClick={onOpenDataFolder}>
                <FolderOpen size={13} />
                <span>打开数据目录</span>
              </button>
            </div>
            <section className="apple-group">
              <div className="apple-row stack-row">
                <div className="storage-badge-row">
                  <span className="storage-icon-pill">
                    <HardDrive size={14} />
                  </span>
                  <div>
                    <strong>
                      {storage.mode === 'portable' ? '绿色便携模式' : '系统目录模式'}
                    </strong>
                    <p className="field-hint">
                      {storage.mode === 'portable'
                        ? '已识别同级目录的便携标记或 config.json，配置、成绩缓存与登录会话均保存在当前文件夹。发送给同学只需发送单独的 .exe，不会携带个人数据。'
                        : '单文件独立运行，配置、多学期缓存与登录会话自动保存在系统 LocalAppData，不弄乱桌面。若需整文件夹便携迁移，在 .exe 同级新建空文件 portable.flag 即可切换。'}
                      {storage.migratedFromLegacy
                        ? '（已自动兼容迁移旧版 SCUTScoreChecker 的配置与成绩历史）'
                        : ''}
                    </p>
                  </div>
                </div>
              </div>
              <div className="apple-row path-row">
                <span className="path-key">配置文件</span>
                <code className="path-val" title={storage.configFile}>
                  {storage.configFile}
                </code>
              </div>
              <div className="apple-row path-row">
                <span className="path-key">成绩档案</span>
                <code className="path-val" title={storage.gradesCacheFile}>
                  {storage.gradesCacheFile}
                </code>
              </div>
              <div className="apple-row path-row">
                <span className="path-key">历史基线</span>
                <code className="path-val" title={storage.historyFile}>
                  {storage.historyFile}
                </code>
              </div>
              <div className="apple-row path-row">
                <span className="path-key">登录缓存</span>
                <code className="path-val" title={storage.webviewDataDir}>
                  {storage.webviewDataDir}
                </code>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
