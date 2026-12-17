import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** One line of lyrics or speech, in milliseconds from the start of the track. */
export interface Cue { readonly startMs: number; readonly endMs: number; readonly text: string }

export interface SubtitleResult {
  readonly id: string;
  /** `needsModel`: nothing was found online and transcribing on the phone needs a one-time download. */
  readonly status: 'ready' | 'working' | 'needsModel' | 'none' | 'error';
  readonly source: 'file' | 'lyrics' | 'speech' | null;
  /** Sorted. While `working`, the cues finished so far. */
  readonly cues: readonly Cue[];
  /** 0..1 while `working`. */
  readonly progress: number;
  readonly stage: 'model' | 'speech' | null;
  readonly instrumental: boolean;
  /** Size of the one-time speech model download. */
  readonly modelBytes: number;
  readonly error?: string;
}

export interface SubtitleRequest {
  id: string;
  kind: 'audio' | 'video';
  path: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  transcribe: boolean;
}

/** The bridge to SubtitlesPlugin.kt. `subtitles.web.ts` simulates it in the browser. */
export interface SubtitlesPlugin {
  /** Answers at once, or with `working` and then `progress` events (cumulative cues) until `ready`, `none` or `error`. */
  load(options: SubtitleRequest): Promise<SubtitleResult>;
  cancel(options: { id: string }): Promise<void>;
  addListener(event: 'progress', listener: (result: SubtitleResult) => void): Promise<PluginListenerHandle>;
}

let simulation: Promise<SubtitlesPlugin> | undefined;

export const Subtitles = registerPlugin<SubtitlesPlugin>('Subtitles', {
  // Capacitor calls this again for every call made before the first one resolves.
  web: () => simulation ??= import('./subtitles.web').then(module => new module.SubtitlesWeb()),
});
