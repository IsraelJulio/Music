import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { artistLabel, formatTime } from '../music/format';
import type { Track } from '../music/music.plugin';
import { PlayerService } from '../music/player.service';
import { CoverComponent } from './cover.component';
import { MenuService } from './menu.service';

const PAGE = 60;

@Component({
  selector: 'app-track-list',
  imports: [IonIcon, CoverComponent],
  template: `
    @for (track of visible(); track track.id) {
      <div class="row" [class.current]="track.id === player.state().id">
        <button type="button" class="main" (click)="play(track)">
          <app-cover [track]="track" />
          <span class="text">
            <span class="title ellipsis">{{ track.title }}</span>
            <span class="detail ellipsis">
              @if (track.kind === 'video') { <ion-icon name="videocam" aria-label="Video" /> }
              {{ label(track) }} · {{ time(track.durationMs) }}
            </span>
          </span>
        </button>
        <button type="button" class="icon-button muted" [attr.aria-label]="'Options for ' + track.title" (click)="menu.track(track, playlistId())">
          <ion-icon name="ellipsis-vertical" />
        </button>
      </div>
    }
    <div #end></div>
  `,
  styles: `
    .row { align-items: center; display: flex; margin-right: -12px; }
    .main { align-items: center; display: flex; flex: 1; gap: 14px; min-width: 0; padding: 7px 0; }
    .main:active { opacity: 0.65; }
    app-cover { height: 54px; width: 54px; }
    .text { display: flex; flex: 1; flex-direction: column; gap: 3px; min-width: 0; }
    .title { font-size: 15.5px; font-weight: 600; }
    .detail { color: var(--app-text-muted); font-size: 13px; }
    .detail ion-icon { vertical-align: -2px; }
    .current .title { color: var(--app-accent-soft); }
  `,
})
export class TrackListComponent {
  readonly tracks = input.required<readonly Track[]>();
  readonly playlistId = input<string>();

  readonly player = inject(PlayerService);
  readonly menu = inject(MenuService);
  private readonly end = viewChild.required<ElementRef<HTMLElement>>('end');
  // Grows as the person scrolls: thousands of rows at once would freeze the page.
  private readonly limit = signal(PAGE);
  readonly visible = computed(() => this.tracks().slice(0, this.limit()));
  readonly label = artistLabel;
  readonly time = formatTime;

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const end = this.end().nativeElement;
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        if (this.limit() < this.tracks().length) this.limit.update(limit => limit + PAGE);
        // Observing again reports the position even if the end never left the screen.
        observer.unobserve(end);
        setTimeout(() => observer.observe(end), 100);
      }, { rootMargin: '800px' });
      observer.observe(end);
      destroyed.onDestroy(() => observer.disconnect());
    });
  }

  play(track: Track): void {
    this.player.play(this.tracks(), track);
    if (track.kind === 'video') this.menu.nowPlayingOpen.set(true);
  }
}
