import { Component, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { artistLabel, formatTime } from '../music/format';
import { Music, type VideoFrame } from '../music/music.plugin';
import { PlayerService } from '../music/player.service';
import { PlaylistsService } from '../music/playlists.service';
import { CoverComponent } from './cover.component';
import { MenuService } from './menu.service';

const SLIDE_MS = 280;
const DISMISS_PX = 110;

@Component({
  selector: 'app-now-playing',
  imports: [IonIcon, CoverComponent],
  templateUrl: 'now-playing.component.html',
  styleUrl: 'now-playing.component.scss',
  host: {
    '[class.open]': 'menu.nowPlayingOpen()',
    '[class.dragging]': 'drag() > 0',
    '[style.transform]': 'transform()',
  },
})
export class NowPlayingComponent {
  readonly player = inject(PlayerService);
  readonly playlists = inject(PlaylistsService);
  readonly menu = inject(MenuService);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly art = viewChild<ElementRef<HTMLElement>>('art');
  private readonly settled = signal(false);
  private readonly resizes = signal(0);
  private dragFrom = 0;

  readonly queueOpen = signal(false);
  readonly drag = signal(0);
  readonly transform = computed(() => this.menu.nowPlayingOpen() ? `translateY(${this.drag()}px)` : 'translateY(100%)');
  /** Where the thumb is while the finger holds it; `null` otherwise. */
  private readonly held = signal<number | null>(null);
  readonly position = computed(() => this.held() ?? this.player.positionMs());
  readonly progress = computed(() => {
    const duration = this.player.state().durationMs;
    return `${duration ? Math.min(100, this.position() / duration * 100) : 0}%`;
  });
  readonly isVideo = computed(() => this.player.current()?.kind === 'video');
  readonly showsVideo = computed(() => this.isVideo() && this.player.state().videoEnabled);
  /** Width over height of the picture area. Songs use a square. */
  readonly ratio = computed(() => {
    const track = this.player.current();
    if (!track || !this.showsVideo() || !track.width || !track.height) return 1;
    return Math.min(16 / 9, Math.max(9 / 16, track.width / track.height));
  });
  readonly sleepMinutes = computed(() => {
    this.player.positionMs(); // Recount as the song advances.
    return Math.max(0, Math.ceil((this.player.state().sleepAt - Date.now()) / 60_000));
  });
  readonly label = artistLabel;
  readonly time = formatTime;

  constructor() {
    effect(cleanup => {
      const open = this.menu.nowPlayingOpen();
      untracked(() => { this.settled.set(false); this.drag.set(0); if (!open) this.queueOpen.set(false); });
      if (!open) return;
      const timer = setTimeout(() => this.settled.set(true), SLIDE_MS + 40);
      cleanup(() => clearTimeout(timer));
    });

    // The stage also changes when the system bars come and go, which the window does not report.
    const observer = new ResizeObserver(() => this.resizes.update(count => count + 1));
    effect(cleanup => {
      const stage = this.stage()?.nativeElement;
      if (!stage) return;
      observer.observe(stage);
      cleanup(() => observer.unobserve(stage));
    });

    // The video is a native view over the page: it can only be there when nothing
    // has to appear in front of it, and it does not follow animations.
    const visible = computed(() => this.settled() && this.showsVideo() && !this.queueOpen() && this.drag() === 0 && this.menu.openCount() === 0);
    effect(cleanup => {
      this.ratio();
      this.resizes();
      if (!visible()) { void Music.setVideoFrame({ frame: null }); return; }
      // After layout, so the area already has the shape of this video.
      const request = requestAnimationFrame(() => {
        const art = this.art()?.nativeElement;
        if (art) void Music.setVideoFrame({ frame: frameOf(art, this.host) });
      });
      cleanup(() => cancelAnimationFrame(request));
    });

    const queueVersion = computed(() => {
      const { index, count, shuffle } = this.player.state();
      return `${index}/${count}/${shuffle}`;
    });
    effect(() => { if (queueVersion() && this.queueOpen()) void this.player.loadQueue(); });
  }

  fullscreen(): void { void Music.enterFullscreen(); }

  hold(event: Event): void { this.held.set(Number((event.target as HTMLInputElement).value)); }

  release(event: Event): void {
    this.player.seek(Number((event.target as HTMLInputElement).value));
    this.held.set(null);
  }

  dragStart(event: TouchEvent): void { this.dragFrom = event.touches[0].clientY; }

  dragMove(event: TouchEvent): void { this.drag.set(Math.max(0, event.touches[0].clientY - this.dragFrom)); }

  dragEnd(): void {
    if (this.drag() > DISMISS_PX) this.menu.nowPlayingOpen.set(false);
    this.drag.set(0);
  }
}

/** Measured from the panel, which rests at the corner of the screen but may still be sliding back to it. */
function frameOf(element: HTMLElement, panel: HTMLElement): VideoFrame {
  const { x, y, width, height } = element.getBoundingClientRect();
  const origin = panel.getBoundingClientRect();
  return { x: x - origin.x, y: y - origin.y, width, height, radius: 22 };
}
