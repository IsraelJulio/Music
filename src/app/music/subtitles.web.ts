import { WebPlugin } from '@capacitor/core';

import type { Cue, SubtitleRequest, SubtitleResult, SubtitlesPlugin } from './subtitles.plugin';

// Made-up timed lines, so the lyrics view and the captions work with `npm start`.
const LINES = [
  'Walking down the empty street', 'Lights are fading, I can feel the beat', 'Every step is taking me home',
  'And I know I am not alone', 'Hold on to the sound of the night', 'Everything is going to be alright',
  'Sing it louder, let it ring', 'Let the whole world hear us sing', 'We will never fall apart', 'Music playing in my heart',
];
const MODEL_BYTES = 31 * 1024 * 1024;

function cuesFor(durationMs: number): Cue[] {
  const cues: Cue[] = [];
  for (let start = 6000, index = 0; start + 4000 < durationMs; start += 5500, index++) {
    cues.push({ startMs: start, endMs: start + (index % 4 === 3 ? 9000 : 4000), text: LINES[index % LINES.length] });
  }
  return cues.map((cue, index) => ({ ...cue, endMs: Math.min(cue.endMs, cues[index + 1]?.startMs ?? cue.endMs) }));
}

export class SubtitlesWeb extends WebPlugin implements SubtitlesPlugin {
  private readonly cancelled = new Set<string>();

  async load(options: SubtitleRequest): Promise<SubtitleResult> {
    const { id, kind, durationMs } = options;
    this.cancelled.delete(id);
    const base: SubtitleResult = { id, status: 'ready', source: kind === 'video' ? 'file' : 'lyrics', cues: [], progress: 0, stage: null, instrumental: false, modelBytes: MODEL_BYTES };
    // The "Kilo" songs have no lyrics online, to show the offer to transcribe.
    if (options.artist === 'Kilo' && !options.transcribe) return { ...base, status: 'needsModel', source: null };
    if (options.title === 'Heavy') return { ...base, status: 'none', source: null, instrumental: true };
    if (options.transcribe) {
      const cues = cuesFor(durationMs);
      void this.fakeWork(base, cues);
      return { ...base, status: 'working', source: 'speech', stage: 'model' };
    }
    return { ...base, cues: cuesFor(durationMs) };
  }

  async cancel({ id }: { id: string }): Promise<void> { this.cancelled.add(id); }

  private async fakeWork(base: SubtitleResult, cues: Cue[]): Promise<void> {
    const emit = (result: Partial<SubtitleResult>): void => { if (!this.cancelled.has(base.id)) this.notifyListeners('progress', { ...base, source: 'speech', ...result }); };
    const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    for (let step = 1; step <= 4; step++) { await wait(400); emit({ status: 'working', stage: 'model', progress: step / 4 }); }
    for (let step = 1; step <= cues.length; step++) {
      await wait(300);
      emit({ status: 'working', stage: 'speech', progress: step / cues.length, cues: cues.slice(0, step) });
    }
    emit({ status: 'ready', cues });
  }
}
