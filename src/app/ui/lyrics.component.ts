import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, afterRenderEffect, inject, untracked, viewChild } from '@angular/core';

import { PlayerService } from '../music/player.service';
import { SubtitlesService } from '../music/subtitles.service';

/** Where the active line rests, as a fraction of the height. */
const FOCUS = 0.4;
const MANUAL_PAUSE_MS = 4000;
/** Longer lines are not filled, because the fill would crawl. */
const FILL_MAX_MS = 12_000;

const NOTES = { lyrics: 'Lyrics from LRCLIB', speech: 'Transcribed on this phone', file: 'From subtitle file' } as const;

@Component({
  selector: 'app-lyrics',
  imports: [NgTemplateOutlet],
  templateUrl: 'lyrics.component.html',
  styleUrl: 'lyrics.component.scss',
})
export class LyricsComponent {
  readonly subtitles = inject(SubtitlesService);
  protected readonly player = inject(PlayerService);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private pausedUntil = 0;
  private placed = false;

  constructor() {
    // After render: the lines only exist once the view has rendered the cues.
    afterRenderEffect(() => {
      const index = this.subtitles.activeIndex();
      const phase = this.subtitles.phase();
      const scroller = this.scroller()?.nativeElement;
      if (!scroller || (phase !== 'ready' && phase !== 'speech')) { this.placed = false; return; }
      untracked(() => {
        if (index < 0 || Date.now() < this.pausedUntil) return;
        const line = scroller.querySelector<HTMLElement>(`[data-index="${index}"]`);
        if (!line) return;
        const top = line.offsetTop + line.offsetHeight / 2 - scroller.clientHeight * FOCUS;
        scroller.scrollTo({ top, behavior: this.placed ? 'smooth' : 'auto' });
        this.placed = true;
      });
    });
  }

  /** The reader is moving the text: leave it alone for a moment. */
  touched(): void { this.pausedUntil = Date.now() + MANUAL_PAUSE_MS; }

  seek(startMs: number): void {
    this.pausedUntil = 0;
    this.player.seek(startMs);
  }

  fills(index: number): boolean {
    const cue = this.subtitles.cues()[index];
    return cue.endMs - cue.startMs < FILL_MAX_MS;
  }

  note(): string | null {
    const source = this.subtitles.result()?.source;
    return source ? NOTES[source] : null;
  }
}
