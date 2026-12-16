import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';

import { countLabel } from '../music/format';
import { LibraryService, type Group } from '../music/library.service';
import type { Track } from '../music/music.plugin';
import { PlayerService } from '../music/player.service';
import { PlaylistsService } from '../music/playlists.service';
import { CoverComponent } from '../ui/cover.component';
import { MenuService } from '../ui/menu.service';
import { TrackListComponent } from '../ui/track-list.component';

interface Collection {
  readonly label: string;
  readonly title: string;
  readonly tracks: readonly Track[];
  readonly icon?: string;
}

@Component({
  selector: 'app-collection',
  imports: [IonContent, IonIcon, CoverComponent, TrackListComponent],
  template: `
    <ion-content>
      <div class="page">
        <div class="bar">
          <button type="button" class="icon-button" aria-label="Back" (click)="nav.back()"><ion-icon name="chevron-back" /></button>
          @if (playlist(); as item) {
            <button type="button" class="icon-button" aria-label="Playlist options" (click)="menu.playlist(item)"><ion-icon name="ellipsis-vertical" /></button>
          }
        </div>

        <div class="head">
          <app-cover [track]="collection().icon ? null : collection().tracks[0]" [icon]="collection().icon ?? ''" [size]="500" />
          <span class="muted">{{ collection().label }}</span>
          <h1 class="page-title">{{ collection().title }}</h1>
          <span class="muted">{{ count(collection().tracks) }}</span>
        </div>

        @if (collection().tracks.length) {
          <div class="actions">
            <button type="button" class="pill primary" (click)="player.playAll(collection().tracks)"><ion-icon name="play" />Play</button>
            <button type="button" class="pill" (click)="player.shuffleAll(collection().tracks)"><ion-icon name="shuffle" />Shuffle</button>
          </div>
        }
        @if (playlist(); as item) {
          <button type="button" class="add" (click)="nav.navigateForward(['/playlist', item.id, 'add'])"><ion-icon name="add-circle-outline" />Add songs and videos</button>
        }
        <app-track-list [tracks]="collection().tracks" [playlistId]="playlist()?.id" />
        @if (!collection().tracks.length && !playlist()) { <p class="empty">{{ emptyText }}</p> }
      </div>
    </ion-content>
  `,
  styles: `
    .bar { display: flex; justify-content: space-between; margin: -12px -12px 4px; }
    .head { align-items: center; display: flex; flex-direction: column; gap: 6px; text-align: center; }
    .head app-cover { border-radius: 22px; box-shadow: 0 18px 50px #5a1fd04d; height: 184px; margin-bottom: 14px; width: 184px; }
    .head .muted { font-size: 13.5px; }
    h1 { overflow-wrap: anywhere; }
    .actions { display: flex; gap: 12px; margin: 22px 0 10px; }
    .actions .pill { flex: 1; }
    .add { align-items: center; color: var(--app-accent-soft); display: flex; font-size: 15px; font-weight: 600; gap: 10px; justify-content: center; min-height: 48px; width: 100%; }
    .add ion-icon { font-size: 22px; }
  `,
})
export class CollectionPage {
  private readonly library = inject(LibraryService);
  private readonly playlists = inject(PlaylistsService);
  private readonly params = inject(ActivatedRoute).snapshot.paramMap;
  private readonly kind = this.params.get('kind');
  private readonly id = this.params.get('id') ?? '';
  readonly player = inject(PlayerService);
  readonly menu = inject(MenuService);
  readonly nav = inject(NavController);
  readonly count = countLabel;
  readonly emptyText = this.kind === 'favorites' ? 'Tap the heart on a song or video to keep it here.' : 'Nothing here yet.';

  readonly playlist = computed(() => this.kind === 'playlist' ? this.playlists.get(this.id) : undefined);
  readonly collection = computed<Collection>(() => {
    switch (this.kind) {
      case 'playlist': return { label: 'Playlist', title: this.playlist()?.name ?? '', tracks: this.playlists.resolve(this.playlist()?.items ?? []) };
      case 'favorites': return { label: 'Playlist', title: 'My Favorites', tracks: this.playlists.favorites(), icon: 'heart' };
      case 'recent': return { label: 'History', title: 'Recently Played', tracks: this.player.recent(), icon: 'time-outline' };
      case 'top': return { label: 'Top Charts', title: 'Your Top 50', tracks: this.player.mostPlayed(), icon: 'trending-up' };
      case 'added': return { label: 'Songs', title: 'Recently Added', tracks: this.library.newest() };
      case 'videos': return { label: 'Library', title: 'Videos', tracks: this.library.videos() };
      case 'artist': return this.group('Artist', this.library.artists());
      case 'album': return this.group('Album', this.library.albums());
      case 'folder': return this.group('Folder', this.library.folders());
      default: return { label: 'Library', title: 'Songs', tracks: this.library.songs() };
    }
  });

  private group(label: string, groups: readonly Group[]): Collection {
    const group = groups.find(item => item.id === this.id);
    return { label, title: group?.name ?? '', tracks: group?.tracks ?? [] };
  }
}
