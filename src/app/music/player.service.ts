import { Injectable, computed, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';

import { LibraryService } from './library.service';
import { Music, type PlayStats, type PlaybackState, type RepeatMode, type Track } from './music.plugin';

const IDLE: PlaybackState = {
  id: null, index: 0, count: 0, playing: false, buffering: false, positionMs: 0, durationMs: 0,
  shuffle: false, repeat: 'off', videoEnabled: true, sleepAt: 0,
};
const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' };

export interface QueueItem { readonly index: number; readonly track: Track }

@Injectable({ providedIn: 'root' })
export class PlayerService {
  private readonly library = inject(LibraryService);
  private readonly plays = signal<Record<string, PlayStats>>({});
  private receivedAt = 0;

  readonly state = signal<PlaybackState>(IDLE);
  /** Advances on its own between the events of the native player. */
  readonly positionMs = signal(0);
  readonly queue = signal<readonly QueueItem[]>([]);
  readonly failed = signal<Track | null>(null);
  readonly fullscreen = signal(false);
  readonly current = computed(() => this.library.get(this.state().id ?? '') ?? null);

  private readonly played = computed(() => Object.entries(this.plays())
    .map(([id, stats]) => ({ track: this.library.get(id), stats }))
    .filter((play): play is { track: Track; stats: PlayStats } => play.track !== undefined));
  readonly recent = computed(() => [...this.played()].sort((a, b) => b.stats.lastAt - a.stats.lastAt).slice(0, 50).map(play => play.track));
  readonly mostPlayed = computed(() => [...this.played()].sort((a, b) => b.stats.count - a.stats.count || b.stats.lastAt - a.stats.lastAt).slice(0, 50).map(play => play.track));
  readonly totalPlays = computed(() => Object.values(this.plays()).reduce((total, stats) => total + stats.count, 0));

  async start(): Promise<void> {
    await Music.addListener('state', state => this.apply(state));
    await Music.addListener('history', () => void this.loadHistory());
    await Music.addListener('fullscreen', ({ active }) => this.fullscreen.set(active));
    await Music.addListener('playbackError', ({ id }) => this.failed.set(this.library.get(id) ?? null));
    await App.addListener('resume', () => void this.refresh());
    // Every 100 ms, so a subtitle line changes within a tenth of a second of its time.
    setInterval(() => this.tick(), 100);
    await this.refresh();
  }

  /** Plays the list from `start`, keeping the current shuffle choice. */
  play(tracks: readonly Track[], start: Track): void {
    this.run(Music.play({ ids: ids(tracks), startIndex: tracks.indexOf(start), shuffle: this.state().shuffle }));
  }

  playAll(tracks: readonly Track[]): void { this.run(Music.play({ ids: ids(tracks), startIndex: 0, shuffle: false })); }

  shuffleAll(tracks: readonly Track[]): void { this.run(Music.play({ ids: ids(tracks), startIndex: -1, shuffle: true })); }

  playNext(tracks: readonly Track[]): void { this.run(Music.playNext({ ids: ids(tracks) })); }

  addToQueue(tracks: readonly Track[]): void { this.run(Music.addToQueue({ ids: ids(tracks) })); }

  removeFromQueue(item: QueueItem): void { this.run(Music.removeFromQueue({ index: item.index })); }

  skipTo(item: QueueItem): void { this.run(Music.skipTo({ index: item.index })); }

  toggle(): void { this.run(this.state().playing ? Music.pause() : Music.resume()); }

  next(): void { this.run(Music.next()); }

  previous(): void { this.run(Music.previous()); }

  seek(positionMs: number): void {
    this.positionMs.set(positionMs);
    this.receivedAt = Date.now();
    this.state.update(state => ({ ...state, positionMs }));
    this.run(Music.seek({ positionMs }));
  }

  toggleShuffle(): void { this.run(Music.setShuffle({ enabled: !this.state().shuffle })); }

  cycleRepeat(): void { this.run(Music.setRepeat({ mode: NEXT_REPEAT[this.state().repeat] })); }

  toggleVideo(): void { this.run(Music.setVideoEnabled({ enabled: !this.state().videoEnabled })); }

  setSleepTimer(minutes: number): void { this.run(Music.setSleepTimer({ minutes })); }

  async loadQueue(): Promise<void> {
    const { items } = await Music.getQueue();
    this.queue.set(items
      .map(item => ({ index: item.index, track: this.library.get(item.id) }))
      .filter((item): item is QueueItem => item.track !== undefined));
  }

  private async refresh(): Promise<void> {
    this.apply(await Music.getState());
    await this.loadHistory();
  }

  private async loadHistory(): Promise<void> { this.plays.set((await Music.getHistory()).plays); }

  private apply(state: PlaybackState): void {
    this.receivedAt = Date.now();
    this.state.set(state);
    this.positionMs.set(state.positionMs);
  }

  private tick(): void {
    const state = this.state();
    if (!state.playing || state.buffering || document.hidden) return;
    const position = state.positionMs + Date.now() - this.receivedAt;
    this.positionMs.set(state.durationMs ? Math.min(position, state.durationMs) : position);
  }

  private run(command: Promise<void>): void { command.catch(error => console.error('[player]', error)); }
}

function ids(tracks: readonly Track[]): string[] { return tracks.map(track => track.id); }
