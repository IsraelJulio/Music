import { Component, computed, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { artistLabel } from '../music/format';
import { PlayerService } from '../music/player.service';
import { CoverComponent } from './cover.component';
import { MenuService } from './menu.service';

@Component({
  selector: 'app-mini-player',
  imports: [IonIcon, CoverComponent],
  template: `
    @if (player.current(); as track) {
      <div class="mini">
        <button type="button" class="open" aria-label="Open Now Playing" (click)="menu.nowPlayingOpen.set(true)">
          <app-cover [track]="track" />
          <span class="text">
            <span class="title ellipsis">{{ track.title }}</span>
            <span class="detail ellipsis">{{ label(track) }}</span>
          </span>
        </button>
        <button type="button" class="icon-button" [attr.aria-label]="player.state().playing ? 'Pause' : 'Play'" (click)="player.toggle()">
          <ion-icon [name]="player.state().playing ? 'pause' : 'play'" />
        </button>
        <button type="button" class="icon-button" aria-label="Next" (click)="player.next()"><ion-icon name="play-skip-forward" /></button>
        <span class="progress" [style.transform]="'scaleX(' + progress() + ')'"></span>
      </div>
    }
  `,
  styles: `
    .mini { align-items: center; background: linear-gradient(100deg, #3b1d75, #221638); border-radius: 16px; display: flex; margin: 0 10px 8px; overflow: hidden; padding: 7px 6px 7px 8px; position: relative; }
    .open { align-items: center; display: flex; flex: 1; gap: 12px; min-width: 0; }
    app-cover { height: 42px; width: 42px; }
    .text { display: flex; flex: 1; flex-direction: column; gap: 1px; min-width: 0; }
    .title { font-size: 14.5px; font-weight: 600; }
    .detail { color: #cfc4e6; font-size: 12.5px; }
    .progress { background: var(--app-accent-soft); bottom: 0; height: 2px; left: 0; position: absolute; right: 0; transform-origin: left; }
  `,
})
export class MiniPlayerComponent {
  readonly player = inject(PlayerService);
  readonly menu = inject(MenuService);
  readonly label = artistLabel;
  readonly progress = computed(() => {
    const duration = this.player.state().durationMs;
    return duration ? this.player.positionMs() / duration : 0;
  });
}
