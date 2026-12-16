import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';

import { artistLabel, searchable } from '../music/format';
import { LibraryService } from '../music/library.service';
import type { Track } from '../music/music.plugin';
import { PlaylistsService } from '../music/playlists.service';
import { CoverComponent } from '../ui/cover.component';

const PAGE = 80;

@Component({
  selector: 'app-add-tracks',
  imports: [IonContent, IonIcon, CoverComponent],
  template: `
    <ion-content>
      <div class="page">
        <div class="bar">
          <h1 class="page-title ellipsis">Add to {{ playlist()?.name }}</h1>
          <button type="button" class="pill primary" (click)="nav.back()">Done</button>
        </div>
        <label class="search-field">
          <ion-icon name="search" aria-hidden="true" />
          <input type="search" placeholder="Search" aria-label="Search" autocomplete="off" [value]="query()" (input)="search($any($event.target).value)" />
        </label>
        @for (track of results().slice(0, limit()); track track.id) {
          <button type="button" class="row" role="checkbox" [attr.aria-checked]="selected().has(track.id)" (click)="toggle(track)">
            <app-cover [track]="track" />
            <span class="text"><span class="title ellipsis">{{ track.title }}</span><span class="muted ellipsis">{{ label(track) }}</span></span>
            <ion-icon [class.on]="selected().has(track.id)" [name]="selected().has(track.id) ? 'checkmark-circle' : 'add-circle-outline'" />
          </button>
        }
        @if (results().length > limit()) {
          <button type="button" class="pill more" (click)="limit.set(limit() + page)">Show more</button>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .bar { align-items: center; display: flex; gap: 12px; justify-content: space-between; }
    .bar h1 { font-size: 22px; }
    .bar .pill { flex: none; min-height: 44px; }
    .search-field { margin: 16px 0 10px; }
    .row { align-items: center; display: flex; gap: 14px; padding: 7px 0; width: 100%; }
    .row > ion-icon { color: var(--app-text-muted); flex: none; font-size: 27px; }
    .row > ion-icon.on { color: var(--app-accent); }
    app-cover { height: 50px; width: 50px; }
    .text { display: flex; flex: 1; flex-direction: column; font-size: 13px; gap: 3px; min-width: 0; }
    .title { font-size: 15.5px; font-weight: 600; }
    .more { margin-top: 14px; width: 100%; }
  `,
})
export class AddTracksPage {
  private readonly library = inject(LibraryService);
  private readonly playlists = inject(PlaylistsService);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
  readonly nav = inject(NavController);
  readonly label = artistLabel;
  readonly query = signal('');
  readonly page = PAGE;
  readonly limit = signal(PAGE);
  readonly playlist = computed(() => this.playlists.get(this.id));
  readonly selected = computed(() => new Set(this.playlists.resolve(this.playlist()?.items ?? []).map(track => track.id)));
  readonly results = computed(() => {
    const query = searchable(this.query().trim());
    return this.library.tracks().filter(track => searchable(`${track.title} ${track.artist} ${track.album}`).includes(query));
  });

  search(query: string): void {
    this.query.set(query);
    this.limit.set(PAGE);
  }

  toggle(track: Track): void {
    if (this.selected().has(track.id)) this.playlists.remove(this.id, track);
    else this.playlists.add(this.id, [track]);
  }
}
