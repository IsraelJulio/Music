import { Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, CapacitorHttp } from '@capacitor/core';

import { buildInfo } from '../../environments/build-info';
import { AppUpdater, type AppUpdaterPlugin } from './app-updater.plugin';

/** O latest.json que o CI publica junto com cada APK (.github/workflows/android.yml). */
export interface AppRelease {
  readonly versionCode: number;
  readonly versionName: string;
  readonly apkUrl: string;
  readonly sha256: string;
}

export type InstallState = 'idle' | 'downloading' | 'permission' | 'failed';

@Injectable({ providedIn: 'root' })
export class UpdateService {
  readonly release = signal<AppRelease | null>(null);
  readonly state = signal<InstallState>('idle');
  readonly percent = signal(-1);

  // Trocáveis nos testes.
  manifestUrl = buildInfo.updateManifestUrl;
  isNative = () => Capacitor.isNativePlatform();
  installedBuild = async () => Number((await App.getInfo()).build);
  updater: AppUpdaterPlugin = AppUpdater;
  // Pela camada nativa: o GitHub não libera CORS nos arquivos das releases.
  fetchManifest = async (url: string): Promise<unknown> => {
    const response = await CapacitorHttp.get({ url, responseType: 'json', connectTimeout: 8000, readTimeout: 8000 });
    if (response.status !== 200) throw new Error(`HTTP_${response.status}`);
    return typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
  };

  /** Verifica ao abrir e sempre que o app volta do segundo plano. */
  async start(): Promise<void> {
    if (!this.isNative()) return;
    await App.addListener('resume', () => void this.check());
    await this.check();
  }

  async check(): Promise<void> {
    if (!this.manifestUrl || this.state() === 'downloading') return;
    try {
      const latest = await this.fetchManifest(this.manifestUrl);
      const installed = await this.installedBuild();
      if (isRelease(latest)) this.release.set(latest.versionCode > installed ? latest : null);
    } catch {
      // Sem rede não há o que atualizar; a próxima abertura tenta de novo.
    }
  }

  /** Quem confirma a instalação é a pessoa, na tela do Android. */
  async install(): Promise<void> {
    const release = this.release();
    if (!release || this.state() === 'downloading') return;
    this.percent.set(-1);
    this.state.set('downloading');
    try {
      if (!(await this.updater.canInstall()).allowed) {
        await this.updater.openInstallSettings();
        this.state.set('permission');
        return;
      }
      const listener = await this.updater.addListener('progress', progress => this.percent.set(progress.percent));
      try { await this.updater.downloadAndInstall({ url: release.apkUrl, sha256: release.sha256 }); }
      finally { await listener.remove(); }
      this.state.set('idle');
    } catch {
      this.state.set('failed');
    }
  }
}

function isRelease(value: unknown): value is AppRelease {
  const release = value as Partial<AppRelease> | null;
  return Number.isInteger(release?.versionCode) && typeof release?.versionName === 'string'
    && typeof release.apkUrl === 'string' && typeof release.sha256 === 'string';
}
