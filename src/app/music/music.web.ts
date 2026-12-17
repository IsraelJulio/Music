import { WebPlugin } from '@capacitor/core';

import type { MediaAccess, MusicPlugin, PlaybackState, PlayStats, RepeatMode, Track } from './music.plugin';

// Sample library and simulated playback, so the screens work with `npm start`.
const ALBUMS = [
  ['The Horizon', 'Better Days', ['Better Days', 'Golden Hour', 'Slow Tide', 'Paper Planes']],
  ['Luna Vale', 'Neon Nights', ['City Lights', 'Midnight Drive', 'Afterglow']],
  ['Marés', 'Canções do Sul', ['Canção da Praia', 'Vento Norte', 'Lá Longe']],
  ['Kilo', 'Workout', ['Push', 'Run It', 'Heavy']],
] as const;
const VIDEOS = ['Live at the Park', 'Beach Trip', 'Studio Session'];

const SAMPLE: Track[] = [
  ...ALBUMS.flatMap(([artist, album, titles], albumIndex) => titles.map((title, index): Track => ({
    id: `a${albumIndex * 10 + index + 1}`, kind: 'audio', title, artist, album, albumId: String(albumIndex + 1), trackNumber: index + 1,
    durationMs: 150_000 + (albumIndex * 37 + index * 23) * 1000, path: `/storage/emulated/0/Music/${album}/${title}.mp3`, folder: album,
    addedAt: 1_760_000_000 + albumIndex * 5000 - index, width: 0, height: 0,
  }))),
  ...VIDEOS.map((title, index): Track => ({
    id: `v${index + 1}`, kind: 'video', title, artist: '', album: '', albumId: '', trackNumber: 0, durationMs: 95_000 + index * 60_000,
    path: `/storage/emulated/0/Movies/${title}.mp4`, folder: 'Movies', addedAt: 1_761_000_000 + index, width: 1920, height: 1080,
  })),
];

export class MusicWeb extends WebPlugin implements MusicPlugin {
  private ids: string[] = [];
  private index = 0;
  private position = 0;
  private playing = false;
  private shuffle = false;
  private repeat: RepeatMode = 'off';
  private videoEnabled = true;
  private sleepAt = 0;
  private readonly plays: Record<string, PlayStats> = Object.fromEntries(
    ['a1', 'a6', 'v1', 'a11', 'a21'].map((id, index) => [id, { count: 9 - index, lastAt: 1_760_000_000_000 - index * 1000 }]),
  );

  constructor() {
    super();
    setInterval(() => {
      if (!this.playing) return;
      this.position += 1000;
      if (this.position >= this.track().durationMs) void this.next(); else this.changed();
    }, 1000);
  }

  async getAccess(): Promise<MediaAccess> { return { audio: true, video: true }; }
  async requestAccess(): Promise<MediaAccess> { return this.getAccess(); }
  async openAppSettings(): Promise<void> { /* Android only. */ }
  async getLibrary(): Promise<{ tracks: Track[] }> { return { tracks: SAMPLE }; }
  async getHistory(): Promise<{ plays: Record<string, PlayStats> }> { return { plays: { ...this.plays } }; }

  async getState(): Promise<PlaybackState> {
    return {
      id: this.ids[this.index] ?? null, index: this.index, count: this.ids.length, playing: this.playing, buffering: false,
      positionMs: this.position, durationMs: this.ids.length ? this.track().durationMs : 0, shuffle: this.shuffle, repeat: this.repeat,
      videoEnabled: this.videoEnabled, sleepAt: this.sleepAt,
    };
  }

  async getQueue(): Promise<{ items: { index: number; id: string }[] }> {
    return { items: this.ids.map((id, index) => ({ index, id })).slice(this.index) };
  }

  async play({ ids, startIndex, shuffle }: { ids: string[]; startIndex: number; shuffle: boolean }): Promise<void> {
    this.ids = [...ids];
    this.shuffle = shuffle;
    this.playing = true;
    this.go(startIndex < 0 ? Math.floor(Math.random() * ids.length) : startIndex);
  }

  async playNext({ ids }: { ids: string[] }): Promise<void> { this.ids.splice(this.index + 1, 0, ...ids); this.changed(); }
  async addToQueue({ ids }: { ids: string[] }): Promise<void> { this.ids.push(...ids); this.changed(); }
  async removeFromQueue({ index }: { index: number }): Promise<void> { this.ids.splice(index, 1); this.changed(); }
  async skipTo({ index }: { index: number }): Promise<void> { this.go(index); }
  async resume(): Promise<void> { this.playing = this.ids.length > 0; this.changed(); }
  async pause(): Promise<void> { this.playing = false; this.changed(); }
  async next(): Promise<void> { if (this.ids.length) this.go((this.index + 1) % this.ids.length); }
  async previous(): Promise<void> { this.go(this.position > 3000 ? this.index : Math.max(0, this.index - 1)); }
  async seek({ positionMs }: { positionMs: number }): Promise<void> { this.position = positionMs; this.changed(); }
  async setShuffle({ enabled }: { enabled: boolean }): Promise<void> { this.shuffle = enabled; this.changed(); }
  async setRepeat({ mode }: { mode: RepeatMode }): Promise<void> { this.repeat = mode; this.changed(); }
  async setVideoEnabled({ enabled }: { enabled: boolean }): Promise<void> { this.videoEnabled = enabled; this.changed(); }
  async setSleepTimer({ minutes }: { minutes: number }): Promise<void> { this.sleepAt = minutes ? Date.now() + minutes * 60_000 : 0; this.changed(); }
  async setVideoFrame(): Promise<void> { /* The browser shows the cover instead. */ }
  async setVideoCaption(): Promise<void> { /* Fullscreen is Android only. */ }
  async enterFullscreen(): Promise<void> { /* Android only. */ }
  async exitFullscreen(): Promise<void> { /* Android only. */ }

  private track(): Track { return SAMPLE.find(track => track.id === this.ids[this.index]) ?? SAMPLE[0]; }
  private go(index: number): void { this.index = index; this.position = 0; this.changed(); }
  private changed(): void { void this.getState().then(state => this.notifyListeners('state', state)); }
}
