import { Injectable, computed, inject, signal } from '@angular/core';

import { LibraryService, type SavedTrack } from './library.service';
import type { Track } from './music.plugin';
import { readJson, writeJson } from './storage';

export interface Playlist {
  readonly id: string;
  readonly name: string;
  /** Files that are missing now stay here: the memory card may come back. */
  readonly items: readonly SavedTrack[];
}

const FAVORITES_KEY = 'favorites';
const PLAYLISTS_KEY = 'playlists';

@Injectable({ providedIn: 'root' })
export class PlaylistsService {
  private readonly library = inject(LibraryService);
  private readonly savedFavorites = signal<readonly SavedTrack[]>([]);

  readonly playlists = signal<readonly Playlist[]>([]);
  readonly favorites = computed(() => this.resolve(this.savedFavorites()));
  private readonly favoriteIds = computed(() => new Set(this.favorites().map(track => track.id)));

  async start(): Promise<void> {
    this.savedFavorites.set(await readJson(FAVORITES_KEY, []));
    this.playlists.set(await readJson(PLAYLISTS_KEY, []));
  }

  resolve(items: readonly SavedTrack[]): Track[] {
    return items.map(item => this.library.find(item)).filter(track => track !== undefined);
  }

  isFavorite(track: Track): boolean { return this.favoriteIds().has(track.id); }

  toggleFavorite(track: Track): void {
    this.savedFavorites.update(items => this.isFavorite(track) ? this.without(items, track) : [save(track), ...items]);
    void writeJson(FAVORITES_KEY, this.savedFavorites());
  }

  get(id: string): Playlist | undefined { return this.playlists().find(playlist => playlist.id === id); }

  has(id: string, track: Track): boolean {
    return this.get(id)?.items.some(item => this.library.find(item)?.id === track.id) ?? false;
  }

  create(name: string, tracks: readonly Track[] = []): Playlist {
    const playlist = { id: crypto.randomUUID(), name, items: tracks.map(save) };
    this.change(playlists => [playlist, ...playlists]);
    return playlist;
  }

  rename(id: string, name: string): void { this.edit(id, playlist => ({ ...playlist, name })); }

  delete(id: string): void { this.change(playlists => playlists.filter(playlist => playlist.id !== id)); }

  /** Skips what the playlist already has. */
  add(id: string, tracks: readonly Track[]): void {
    const fresh = tracks.filter(track => !this.has(id, track)).map(save);
    this.edit(id, playlist => ({ ...playlist, items: [...playlist.items, ...fresh] }));
  }

  remove(id: string, track: Track): void {
    this.edit(id, playlist => ({ ...playlist, items: this.without(playlist.items, track) }));
  }

  private without(items: readonly SavedTrack[], track: Track): SavedTrack[] {
    return items.filter(item => this.library.find(item)?.id !== track.id);
  }

  private edit(id: string, update: (playlist: Playlist) => Playlist): void {
    this.change(playlists => playlists.map(playlist => playlist.id === id ? update(playlist) : playlist));
  }

  private change(update: (playlists: readonly Playlist[]) => readonly Playlist[]): void {
    this.playlists.update(update);
    void writeJson(PLAYLISTS_KEY, this.playlists());
  }
}

function save(track: Track): SavedTrack { return { id: track.id, path: track.path }; }
