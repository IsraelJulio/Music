import type { UpdateProgress } from './app-updater.plugin';
import { UpdateService } from './update.service';

const release = { versionCode: 8, versionName: '1.0.8', apkUrl: 'https://example.com/a.apk', sha256: 'abc' };

function build(installed: number, manifest: unknown = release) {
  const service = new UpdateService();
  let onProgress: (progress: UpdateProgress) => void = () => undefined;
  const updater = {
    canInstall: vi.fn(async () => ({ allowed: true })),
    openInstallSettings: vi.fn(async () => undefined),
    downloadAndInstall: vi.fn(async () => { onProgress({ percent: 40 }); }),
    addListener: vi.fn(async (_event: 'progress', listener: (progress: UpdateProgress) => void) => {
      onProgress = listener;
      return { remove: async () => undefined };
    }),
  };
  service.manifestUrl = 'https://example.com/latest.json';
  service.installedBuild = async () => installed;
  service.fetchManifest = vi.fn(async () => manifest);
  service.updater = updater;
  return { service, updater };
}

describe('UpdateService', () => {
  it('offers a release newer than the installed build', async () => {
    const { service } = build(7);
    await service.check();
    expect(service.release()).toEqual(release);
  });

  it.each([8, 9])('offers nothing when build %i is installed', async installed => {
    const { service } = build(installed);
    await service.check();
    expect(service.release()).toBeNull();
  });

  it('ignores a malformed manifest and network failures', async () => {
    const { service } = build(1, { versionCode: '8' });
    await service.check();
    expect(service.release()).toBeNull();
    service.fetchManifest = async () => { throw new Error('offline'); };
    await service.check();
    expect(service.release()).toBeNull();
  });

  it('does not check builds without a manifest URL', async () => {
    const { service } = build(1);
    service.manifestUrl = '';
    await service.check();
    expect(service.fetchManifest).not.toHaveBeenCalled();
  });

  it('downloads the release and reports progress', async () => {
    const { service, updater } = build(7);
    await service.check();
    await service.install();
    expect(updater.downloadAndInstall).toHaveBeenCalledWith({ url: release.apkUrl, sha256: release.sha256 });
    expect(service.percent()).toBe(40);
    expect(service.state()).toBe('idle');
  });

  it('asks for permission before downloading', async () => {
    const { service, updater } = build(7);
    updater.canInstall.mockResolvedValue({ allowed: false });
    await service.check();
    await service.install();
    expect(updater.openInstallSettings).toHaveBeenCalled();
    expect(updater.downloadAndInstall).not.toHaveBeenCalled();
    expect(service.state()).toBe('permission');
  });

  it('allows retrying after a failed download', async () => {
    const { service, updater } = build(7);
    updater.downloadAndInstall.mockRejectedValueOnce(new Error('DOWNLOAD_FAILED'));
    await service.check();
    await service.install();
    expect(service.state()).toBe('failed');
    await service.install();
    expect(service.state()).toBe('idle');
  });
});
