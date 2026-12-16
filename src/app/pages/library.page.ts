import { Component, Injectable, computed, inject, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';

import { countLabel } from '../music/format';
import { LibraryService, type Group } from '../music/library.service';
import type { Track } from '../music/music.plugin';
import { PlayerService } from '../music/player.service';
import { PlaylistsService } from '../music/playlists.service';
import { CoverComponent } from '../ui/cover.component';
import { MenuService } from '../ui/menu.service';
import { TrackListComponent } from '../ui/track-list.component';

const SECTIONS = ['Playlists', 'Songs', 'Videos', 'Artists', 'Albums', 'Folders'] as const;

/** Outlives the page, so coming back from another tab lands on the same section. */
@Injectable({ providedIn: 'root' })
export class LibrarySection { readonly selected = signal<(typeof SECTIONS)[number]>('Playlists'); }

@Component({
  selector: 'app-library',
  imports: [IonContent, IonIcon, CoverComponent, TrackListComponent],
  templateUrl: 'library.page.html',
  styleUrl: 'library.page.scss',
})
export class LibraryPage {
  readonly library = inject(LibraryService);
  readonly playlists = inject(PlaylistsService);
  readonly player = inject(PlayerService);
  readonly menu = inject(MenuService);
  readonly nav = inject(NavController);
  readonly section = inject(LibrarySection).selected;
  readonly sections = SECTIONS;
  readonly count = countLabel;

  readonly tracks = computed<readonly Track[] | null>(() =>
    this.section() === 'Songs' ? this.library.songs() : this.section() === 'Videos' ? this.library.videos() : null);
  readonly groups = computed<{ kind: string; items: readonly Group[] } | null>(() => {
    switch (this.section()) {
      case 'Artists': return { kind: 'artist', items: this.library.artists() };
      case 'Albums': return { kind: 'album', items: this.library.albums() };
      case 'Folders': return { kind: 'folder', items: this.library.folders() };
      default: return null;
    }
  });
  readonly saved = computed(() => this.playlists.playlists().map(playlist => ({ playlist, tracks: this.playlists.resolve(playlist.items) })));
  readonly missingAccess = computed(() => (this.section() === 'Videos' && !this.library.access().video) || (this.section() === 'Songs' && !this.library.access().audio));

  open(kind: string, id: string): void { void this.nav.navigateForward(['/collection', kind, id]); }
}
