import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { save } from '@tauri-apps/plugin-dialog';
import type {
  AppConfig,
  AppSnapshot,
  NotificationRecord,
  QueryOutcome,
  SyncAllOutcome
} from './types';

export const getSnapshot = () => invoke<AppSnapshot>('get_snapshot');

export const saveConfig = (config: AppConfig) =>
  invoke<AppSnapshot>('save_config', { config });

export const redetectNetwork = () => invoke<AppSnapshot>('redetect_network');

export const startLogin = (switchAccount: boolean) =>
  invoke<AppSnapshot>('start_login', { switchAccount });

export const logout = () => invoke<AppSnapshot>('logout');

export const queryNow = (xnm?: string, xqm?: string) =>
  invoke<QueryOutcome>('query_now', {
    xnm: xnm ?? null,
    xqm: xqm ?? null
  });

export const syncAllSemesters = () => invoke<SyncAllOutcome>('sync_all_semesters');

export const toggleScheduler = () => invoke<boolean>('toggle_scheduler');

export const testNotification = (
  channel: 'desktop' | 'pushplus' | 'bark' | 'webhook',
  draftConfig?: AppConfig
) =>
  invoke<NotificationRecord>('test_notification', {
    channel,
    draftConfig: draftConfig ?? null
  });

export const clearLogs = () => invoke<void>('clear_logs');

export const clearNotifications = () => invoke<void>('clear_notifications');

export const saveExportFile = (targetPath: string, content: string) =>
  invoke<void>('save_export_file', { targetPath, content });

export const openDataFolder = () => invoke<void>('open_data_folder');

export const openExternalHelp = (url: string) =>
  invoke<void>('open_external_help', { url });

export const pickSaveFile = async (
  defaultPath: string,
  filterName: string,
  extensions: string[]
): Promise<string | null> => {
  const picked = await save({
    defaultPath,
    filters: [{ name: filterName, extensions }]
  });
  return typeof picked === 'string' && picked.length > 0 ? picked : null;
};

export const onStateChanged = (
  handler: (snapshot: AppSnapshot) => void
): Promise<UnlistenFn> =>
  listen<AppSnapshot>('state-changed', (event) => handler(event.payload));
