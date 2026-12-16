import { Component, computed, inject, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';

import { searchable } from '../music/format';
import { LibraryService } from '../music/library.service';
import { TrackListComponent } from '../ui/track-list.component';

const SHORTCUTS = [
  { kind: 'songs', title: 'Songs', icon: 'musical-notes', colors: '#6d22f2, #a45bff' },
  { kind: 'videos', title: 'Videos', icon: 'videocam', colors: '#1f4fd8, #4fa3ff' },
  { kind: 'favorites', title: 'Favorites', icon: 'heart', colors: '#8f1d8c, #e052b8' },
  { kind: 'recent', title: 'Recent', icon: 'time-outline', colors: '#b23a48, #ff8a5c' },
  { kind: 'top', title: 'Top 50', icon: 'trending-up', colors: '#3527a0, #7b6bff' },
  { kind: 'added', title: 'New', icon: 'add-circle-outline', colors: '#0f6f7c, #35c3b5' },
];

@Component({
  selector: 'app-search',
  imports: [IonContent, IonIcon, TrackListComponent],
  template: `
    <ion-content>
      <div class="page">
        <h1 class="page-title">Search</h1>
        <label class="search-field">
          <ion-icon name="search" aria-hidden="true" />
          <input type="search" placeholder="Songs, artists, albums, videos" aria-label="Search" autocomplete="off" enterkeyhint="search"
            [value]="query()" (input)="query.set($any($event.target).value)" (keyup.enter)="$any($event.target).blur()" />
        </label>
        @if (!query().trim()) {
          <div class="grid">
            @for (item of shortcuts; track item.kind) {
              <button type="button" [style.background]="'linear-gradient(135deg, ' + item.colors + ')'" (click)="nav.navigateForward(['/collection', item.kind, 'all'])">
                {{ item.title }}<ion-icon [name]="item.icon" aria-hidden="true" />
              </button>
            }
          </div>
        } @else if (results().length) {
          <app-track-list [tracks]="results()" />
        } @else {
          <p class="empty">Nothing found for “{{ query().trim() }}”.</p>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .search-field { margin: 16px 0 20px; }
    .grid { display: grid; gap: 12px; grid-template-columns: 1fr 1fr; }
    .grid button { border-radius: 18px; display: flex; flex-direction: column; font-size: 17px; font-weight: 700; height: 104px; justify-content: space-between; padding: 14px; }
    .grid button:active { opacity: 0.8; }
    .grid ion-icon { align-self: flex-end; font-size: 34px; opacity: 0.85; }
  `,
})
export class SearchPage {
  private readonly library = inject(LibraryService);
  readonly nav = inject(NavController);
  readonly shortcuts = SHORTCUTS;
  readonly query = signal('');
  private readonly index = computed(() => this.library.tracks().map(track => ({ track, text: searchable(`${track.title} ${track.artist} ${track.album}`) })));
  readonly results = computed(() => {
    const words = searchable(this.query()).split(/\s+/).filter(Boolean);
    return this.index().filter(entry => words.every(word => entry.text.includes(word))).map(entry => entry.track);
  });
}
