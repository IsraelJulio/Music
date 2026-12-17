import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { Music, type Track } from './music.plugin';
import { PlayerService } from './player.service';
import { readJson, writeJson } from './storage';
import { Subtitles, type Cue, type SubtitleResult } from './subtitles.plugin';

const CAPTIONS_KEY = 'captions';
/** The position is polled, so it trails the sound a little. Looking ahead puts the line on the beat. */
export const LEAD_MS = 150;

export type Phase = 'idle' | 'loading' | 'model' | 'speech' | 'needsModel' | 'none' | 'instrumental' | 'error' | 'ready';

/** Index of the last cue that started at `ms`, or -1 before the first one and in the gap after a cue ended. */
export function activeCueIndex(cues: readonly Cue[], ms: number): number {
  let low = 0;
  let high = cues.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (cues[middle].startMs <= ms) { found = middle; low = middle + 1; } else high = middle - 1;
  }
  return found >= 0 && ms < cues[found].endMs ? found : -1;
}

@Injectable({ providedIn: 'root' })
export class SubtitlesService {
  private readonly player = inject(PlayerService);
  private listening = false;
  /** The track a load was sent for; its result is kept until the track changes. */
  private requestedId: string | null = null;

  /** Songs and audio-only videos: the lyrics view is shown. */
  readonly lyricsOpen = signal(false);
  /** Videos with the picture: the line is shown below it. */
  readonly captions = signal(true);
  readonly result = signal<SubtitleResult | null>(null);
  readonly loading = signal(false);

  private readonly trackId = computed(() => this.player.current()?.id ?? null);
  private readonly showsVideo = computed(() => this.player.current()?.kind === 'video' && this.player.state().videoEnabled);
  private readonly wanted = computed(() => this.showsVideo() ? this.captions() : this.lyricsOpen());
  readonly cues = computed(() => this.result()?.cues ?? []);
  readonly activeIndex = computed(() => activeCueIndex(this.cues(), this.player.positionMs() + LEAD_MS));
  readonly activeCue = computed(() => this.cues()[this.activeIndex()] ?? null);
  /** 0..1 through the active line. */
  readonly lineProgress = computed(() => {
    const cue = this.activeCue();
    if (!cue) return 0;
    return Math.min(1, Math.max(0, (this.player.positionMs() + LEAD_MS - cue.startMs) / Math.max(1, cue.endMs - cue.startMs)));
  });
  readonly phase = computed<Phase>(() => {
    const result = this.result();
    if (!result) return this.loading() ? 'loading' : 'idle';
    switch (result.status) {
      case 'working': return result.stage === 'model' ? 'model' : 'speech';
      case 'ready': return result.cues.length ? 'ready' : result.instrumental ? 'instrumental' : 'none';
      case 'none': return result.instrumental ? 'instrumental' : 'none';
      default: return result.status;
    }
  });
  /** Percent of the running download or transcription. */
  readonly percent = computed(() => Math.round((this.result()?.progress ?? 0) * 100));
  readonly modelMb = computed(() => Math.max(1, Math.round((this.result()?.modelBytes ?? 0) / 1_048_576)));
  /** What the fullscreen video shows; changes only when the line does. */
  private readonly fullscreenCaption = computed(() => this.player.fullscreen() && this.showsVideo() && this.captions() ? this.activeCue()?.text ?? null : null);

  constructor() {
    void readJson(CAPTIONS_KEY, true).then(value => this.captions.set(value));

    // Keyed on the track id: a library refresh makes new Track objects, and hiding the view must not
    // throw away a transcription that is half done.
    effect(() => {
      const id = this.trackId();
      const wanted = this.wanted();
      untracked(() => {
        if (id !== this.requestedId) {
          if (this.requestedId) void Subtitles.cancel({ id: this.requestedId }).catch(() => undefined);
          this.requestedId = null;
          this.result.set(null);
          this.loading.set(false);
        }
        const track = this.player.current();
        if (id && wanted && track && this.requestedId !== id) this.request(track, false);
      });
    });

    let sent: string | null = null;
    effect(() => {
      const text = this.fullscreenCaption();
      if (text === sent) return;
      sent = text;
      void Music.setVideoCaption({ text }).catch(() => undefined);
    });
  }

  setCaptions(enabled: boolean): void {
    this.captions.set(enabled);
    void writeJson(CAPTIONS_KEY, enabled);
  }

  /** Downloads the speech model if needed and transcribes the audio on the phone. */
  generate(): void { const track = this.player.current(); if (track) this.request(track, true); }

  retry(): void { const track = this.player.current(); if (track) this.request(track, false); }

  private request(track: Track, transcribe: boolean): void {
    void this.listen();
    this.requestedId = track.id;
    this.loading.set(true);
    this.result.set(null);
    Subtitles.load({
      id: track.id, kind: track.kind, path: track.path, title: track.title, artist: track.artist, album: track.album,
      durationMs: track.durationMs, transcribe,
    }).then(result => this.receive(result), error => {
      console.error('[subtitles]', error);
      this.receive({ id: track.id, status: 'error', source: null, cues: [], progress: 0, stage: null, instrumental: false, modelBytes: 0, error: String(error?.message ?? error) });
    });
  }

  private async listen(): Promise<void> {
    if (this.listening) return;
    this.listening = true;
    await Subtitles.addListener('progress', result => this.receive(result));
  }

  /** Ignores answers about a track that is no longer the one shown. */
  private receive(result: SubtitleResult): void {
    if (result.id !== this.requestedId || result.id !== this.player.current()?.id) return;
    this.result.set(result);
    this.loading.set(false);
  }
}
