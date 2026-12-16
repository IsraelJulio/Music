import { Injectable, computed, signal } from '@angular/core';
import { App } from '@capacitor/app';

import { directoryOf } from './format';
import { Music, type MediaAccess, type Track } from './music.plugin';
import { readJson, writeJson } from './storage';

const SETTINGS_KEY = 'library-settings';
const SHORT_MS = 30_000;

interface LibrarySettings {
  readonly hideShort: boolean;
  readonly hiddenFolders: readonly string[];
}

export interface Group {
  readonly id: string;
  readonly name: string;
  readonly tracks: readonly Track[];
}

/** What survives in a playlist when Android rebuilds its media index and every id changes. */
export interface SavedTrack {
  readonly id: string;
  readonly path: string;
}

@Injectable({ providedIn: 'root' })
export class LibraryService {
  readonly status = signal<'starting' | 'needsAccess' | 'loading' | 'ready'>('starting');
  readonly access = signal<MediaAccess>({ audio: false, video: false });
  /** The person refused at least once: Android may no longer show its dialog. */
  readonly refused = signal(false);
  readonly settings = signal<LibrarySettings>({ hideShort: true, hiddenFolders: [] });

  private readonly all = signal<readonly Track[]>([]);
  private readonly byId = computed(() => new Map(this.all().map(track => [track.id, track])));
  private readonly byPath = computed(() => new Map(this.all().map(track => [track.path, track])));

  readonly tracks = computed(() => {
    const { hideShort, hiddenFolders } = this.settings();
    const hidden = new Set(hiddenFolders);
    return this.all()
      .filter(track => !(hideShort && track.kind === 'audio' && track.durationMs < SHORT_MS) && !hidden.has(directoryOf(track.path)))
      .sort((a, b) => a.title.localeCompare(b.title));
  });
  readonly songs = computed(() => this.tracks().filter(track => track.kind === 'audio'));
  readonly videos = computed(() => this.tracks().filter(track => track.kind === 'video').sort(byNewest));
  readonly newest = computed(() => [...this.songs()].sort(byNewest));
  readonly artists = computed(() => group(this.songs().filter(track => track.artist), track => track.artist, track => track.artist));
  readonly albums = computed(() => group(this.songs().filter(track => track.album), track => track.albumId, track => track.album)
    .map(album => ({ ...album, tracks: [...album.tracks].sort((a, b) => a.trackNumber - b.trackNumber) })));
  readonly folders = computed(() => group(this.tracks(), track => directoryOf(track.path), track => track.folder));
  /** Includes the hidden ones, for the settings screen. */
  readonly allFolders = computed(() => group(this.all(), track => directoryOf(track.path), track => track.folder));

  /** Replaceable in tests. */
  fetchTracks = async (): Promise<readonly Track[]> => (await Music.getLibrary()).tracks;

  async start(): Promise<void> {
    this.settings.set(await readJson(SETTINGS_KEY, this.settings()));
    await Music.addListener('libraryChanged', () => void this.load());
    // Access may have changed in Android's settings while the app was away.
    await App.addListener('resume', () => void this.refreshAccess());
    await this.refreshAccess();
  }

  async requestAccess(): Promise<void> {
    const access = await Music.requestAccess();
    this.refused.set(!access.audio || !access.video);
    await this.applyAccess(access);
  }

  openSettings(): void { void Music.openAppSettings(); }

  async load(): Promise<void> {
    this.all.set(await this.fetchTracks());
    this.status.set('ready');
  }

  /** By path, or by id when the file moved. On another phone the same id is another file, so the name has to match. */
  find(saved: SavedTrack): Track | undefined {
    const moved = this.byId().get(saved.id);
    return this.byPath().get(saved.path) ?? (moved && fileName(moved.path) === fileName(saved.path) ? moved : undefined);
  }

  get(id: string): Track | undefined { return this.byId().get(id); }

  updateSettings(change: Partial<LibrarySettings>): void {
    this.settings.update(settings => ({ ...settings, ...change }));
    void writeJson(SETTINGS_KEY, this.settings());
  }

  toggleFolder(id: string): void {
    const hidden = this.settings().hiddenFolders;
    this.updateSettings({ hiddenFolders: hidden.includes(id) ? hidden.filter(folder => folder !== id) : [...hidden, id] });
  }

  private async refreshAccess(): Promise<void> {
    const access = await Music.getAccess();
    const before = this.access();
    if (this.status() === 'ready' && access.audio === before.audio && access.video === before.video) return;
    await this.applyAccess(access);
  }

  private async applyAccess(access: MediaAccess): Promise<void> {
    this.access.set(access);
    if (!access.audio && !access.video) { this.status.set('needsAccess'); return; }
    if (this.status() !== 'ready') this.status.set('loading');
    await this.load();
  }
}

function fileName(path: string): string { return path.slice(path.lastIndexOf('/') + 1); }

function byNewest(a: Track, b: Track): number { return b.addedAt - a.addedAt; }

function group(tracks: readonly Track[], id: (track: Track) => string, name: (track: Track) => string): Group[] {
  const groups = new Map<string, Track[]>();
  for (const track of tracks) {
    const items = groups.get(id(track));
    if (items) items.push(track); else groups.set(id(track), [track]);
  }
  return [...groups].map(([key, items]) => ({ id: key, name: name(items[0]), tracks: items })).sort((a, b) => a.name.localeCompare(b.name));
}
