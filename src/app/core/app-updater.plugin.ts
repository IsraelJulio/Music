import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface UpdateProgress {
  /** `-1` quando o servidor não informou o tamanho. */
  readonly percent: number;
}

/** A ponte com AppUpdaterPlugin.kt. */
export interface AppUpdaterPlugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  downloadAndInstall(options: { url: string; sha256: string }): Promise<void>;
  addListener(eventName: 'progress', listener: (progress: UpdateProgress) => void): Promise<PluginListenerHandle>;
}

export const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');
