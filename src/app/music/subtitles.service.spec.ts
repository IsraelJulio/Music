import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';

import { PlayerService } from './player.service';
import { SubtitlesWeb } from './subtitles.web';
import { SubtitlesService, activeCueIndex } from './subtitles.service';

const CUES = [
  { startMs: 1000, endMs: 3000, text: 'one' },
  { startMs: 3000, endMs: 4000, text: 'two' },
  { startMs: 6000, endMs: 8000, text: 'three' },
];

describe('activeCueIndex', () => {
  it('finds nothing without cues', () => expect(activeCueIndex([], 500)).toBe(-1));
  it('finds nothing before the first cue', () => expect(activeCueIndex(CUES, 999)).toBe(-1));
  it('starts on the exact start time', () => {
    expect(activeCueIndex(CUES, 1000)).toBe(0);
    expect(activeCueIndex(CUES, 3000)).toBe(1);
  });
  it('stays on a cue until it ends', () => expect(activeCueIndex(CUES, 2999)).toBe(0));
  it('finds nothing in a gap', () => {
    expect(activeCueIndex(CUES, 4000)).toBe(-1);
    expect(activeCueIndex(CUES, 5500)).toBe(-1);
  });
  it('finds nothing after the last cue', () => {
    expect(activeCueIndex(CUES, 7999)).toBe(2);
    expect(activeCueIndex(CUES, 8000)).toBe(-1);
    expect(activeCueIndex(CUES, 99_000)).toBe(-1);
  });
});

describe('SubtitlesService requests', () => {
  const track = (id: string) => ({ id, kind: 'audio', path: `/${id}`, title: id, artist: '', album: '', durationMs: 1000 });
  // Capacitor resolves the web implementation asynchronously.
  const settle = () => new Promise(resolve => setTimeout(resolve, 20));

  afterEach(() => vi.restoreAllMocks());

  function setup() {
    const current = signal<ReturnType<typeof track> | null>(track('a'));
    const player = { current, state: signal({ videoEnabled: false }), positionMs: signal(0), fullscreen: signal(false) };
    vi.spyOn(SubtitlesWeb.prototype, 'load').mockImplementation(async options => ({
      id: options.id, status: 'none', source: null, cues: [], progress: 0, stage: null, instrumental: false, modelBytes: 0,
    }));
    vi.spyOn(SubtitlesWeb.prototype, 'cancel').mockResolvedValue();
    TestBed.configureTestingModule({ providers: [{ provide: PlayerService, useValue: player }] });
    return { service: TestBed.inject(SubtitlesService), current };
  }

  it('does not cancel or reload when the view is hidden and shown again', async () => {
    const { service } = setup();
    service.lyricsOpen.set(true);
    TestBed.tick();
    service.lyricsOpen.set(false);
    TestBed.tick();
    service.lyricsOpen.set(true);
    TestBed.tick();
    await settle();
    expect(SubtitlesWeb.prototype.load).toHaveBeenCalledTimes(1);
    await settle();
    expect(SubtitlesWeb.prototype.cancel).not.toHaveBeenCalled();
  });

  it('does not restart when the same track is replaced by a new object', async () => {
    const { service, current } = setup();
    service.lyricsOpen.set(true);
    TestBed.tick();
    current.set(track('a'));
    TestBed.tick();
    await settle();
    expect(SubtitlesWeb.prototype.load).toHaveBeenCalledTimes(1);
    await settle();
    expect(SubtitlesWeb.prototype.cancel).not.toHaveBeenCalled();
  });

  it('cancels the old track when the track changes', async () => {
    const { service, current } = setup();
    service.lyricsOpen.set(true);
    TestBed.tick();
    current.set(track('b'));
    TestBed.tick();
    await settle();
    expect(SubtitlesWeb.prototype.cancel).toHaveBeenCalledWith({ id: 'a' });
    await settle();
    expect(SubtitlesWeb.prototype.load).toHaveBeenCalledTimes(2);
  });
});
