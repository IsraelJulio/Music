import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type RepeatMode = 'off' | 'all' | 'one';

/** A song or video found on the phone. */
export interface Track {
  /** `a<MediaStore id>` for audio, `v<MediaStore id>` for video. */
  readonly id: string;
  readonly kind: 'audio' | 'video';
  readonly title: string;
  /** Empty when the file has no artist or album tag. */
  readonly artist: string;
  readonly album: string;
  readonly albumId: string;
  readonly trackNumber: number;
  readonly durationMs: number;
  /** Absolute file path. Survives a rebuild of Android's media index, unlike the id. */
  readonly path: string;
  /** Name of the directory that holds the file. */
  readonly folder: string;
  /** Epoch seconds. */
  readonly addedAt: number;
  readonly width: number;
  readonly height: number;
}

export interface MediaAccess {
  readonly audio: boolean;
  readonly video: boolean;
}

export interface PlaybackState {
  /** `null` when the queue is empty. */
  readonly id: string | null;
  readonly index: number;
  readonly count: number;
  readonly playing: boolean;
  readonly buffering: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly shuffle: boolean;
  readonly repeat: RepeatMode;
  /** `false` plays videos as audio only. */
  readonly videoEnabled: boolean;
  /** Epoch milliseconds when playback will pause; `0` without a timer. */
  readonly sleepAt: number;
}

export interface PlayStats {
  readonly count: number;
  /** Epoch milliseconds. */
  readonly lastAt: number;
}

/** CSS pixels, relative to the viewport. */
export interface VideoFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
}

/** The bridge to MusicPlugin.kt. `music.web.ts` simulates it in the browser. */
export interface MusicPlugin {
  getAccess(): Promise<MediaAccess>;
  requestAccess(): Promise<MediaAccess>;
  openAppSettings(): Promise<void>;
  getLibrary(): Promise<{ tracks: Track[] }>;
  /** Keyed by track id. A play counts after 15 seconds of listening. */
  getHistory(): Promise<{ plays: Record<string, PlayStats> }>;

  getState(): Promise<PlaybackState>;
  /** The current item and the ones that follow, in the order they will play. `index` is what `skipTo` takes. */
  getQueue(): Promise<{ items: { index: number; id: string }[] }>;
  /** Replaces the queue. With `shuffle` and `startIndex: -1` the first item is random too. */
  play(options: { ids: string[]; startIndex: number; shuffle: boolean }): Promise<void>;
  playNext(options: { ids: string[] }): Promise<void>;
  addToQueue(options: { ids: string[] }): Promise<void>;
  removeFromQueue(options: { index: number }): Promise<void>;
  skipTo(options: { index: number }): Promise<void>;
  resume(): Promise<void>;
  pause(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seek(options: { positionMs: number }): Promise<void>;
  setShuffle(options: { enabled: boolean }): Promise<void>;
  setRepeat(options: { mode: RepeatMode }): Promise<void>;
  setVideoEnabled(options: { enabled: boolean }): Promise<void>;
  /** `0` cancels. */
  setSleepTimer(options: { minutes: number }): Promise<void>;

  /** Places the native video over the page, or hides it with `null`. It always covers the HTML under it. */
  setVideoFrame(options: { frame: VideoFrame | null }): Promise<void>;
  /** Draws a subtitle line over the fullscreen video; `null` clears it. */
  setVideoCaption(options: { text: string | null }): Promise<void>;
  enterFullscreen(): Promise<void>;
  exitFullscreen(): Promise<void>;

  addListener(event: 'state', listener: (state: PlaybackState) => void): Promise<PluginListenerHandle>;
  addListener(event: 'history' | 'libraryChanged', listener: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'fullscreen', listener: (event: { active: boolean }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'playbackError', listener: (event: { id: string }) => void): Promise<PluginListenerHandle>;
}

let simulation: Promise<MusicPlugin> | undefined;

export const Music = registerPlugin<MusicPlugin>('Music', {
  // Capacitor calls this again for every call made before the first one resolves.
  web: () => simulation ??= import('./music.web').then(module => new module.MusicWeb()),
});
