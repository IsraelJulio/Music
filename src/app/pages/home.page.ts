import { Component, computed, inject, signal } from '@angular/core';
import { IonContent, IonIcon, NavController, ViewWillEnter } from '@ionic/angular';

import { artistLabel } from '../music/format';
import { LibraryService } from '../music/library.service';
import type { Track } from '../music/music.plugin';
import { PlayerService } from '../music/player.service';
import { PlaylistsService } from '../music/playlists.service';
import { CoverComponent } from '../ui/cover.component';
import { MenuService } from '../ui/menu.service';

const SHELF = 12;

@Component({
  selector: 'app-home',
  imports: [IonContent, IonIcon, CoverComponent],
  templateUrl: 'home.page.html',
  styleUrl: 'home.page.scss',
})
export class HomePage implements ViewWillEnter {
  readonly library = inject(LibraryService);
  readonly player = inject(PlayerService);
  readonly playlists = inject(PlaylistsService);
  readonly menu = inject(MenuService);
  readonly nav = inject(NavController);

  readonly greeting = signal('');
  readonly shelves = computed(() => [
    { id: 'recent', title: 'Recently Played', tracks: this.player.recent().slice(0, SHELF), wide: false },
    { id: 'added', title: 'Recently Added', tracks: this.library.newest().slice(0, SHELF), wide: false },
    { id: 'videos', title: 'Videos', tracks: this.library.videos().slice(0, SHELF), wide: true },
  ].filter(shelf => shelf.tracks.length));
  readonly label = artistLabel;

  ionViewWillEnter(): void {
    const hour = new Date().getHours();
    this.greeting.set(hour < 5 ? 'Good night!' : hour < 12 ? 'Good morning!' : hour < 18 ? 'Good afternoon!' : 'Good evening!');
  }

  open(kind: string): void { void this.nav.navigateForward(['/collection', kind, 'all']); }

  play(tracks: readonly Track[], track: Track): void {
    this.player.play(tracks, track);
    if (track.kind === 'video') this.menu.nowPlayingOpen.set(true);
  }
}
