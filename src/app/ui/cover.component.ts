import { Component, computed, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { coverGradient } from '../music/format';
import type { Track } from '../music/music.plugin';

/** Artwork of a track, or a colored cover when the file has none. */
@Component({
  selector: 'app-cover',
  imports: [IonIcon],
  template: `
    @if (url(); as src) {
      @if (src !== missing()) { <img [src]="src" alt="" loading="lazy" decoding="async" (error)="missing.set(src)" /> }
    }
    <ion-icon [name]="icon() || (track()?.kind === 'video' ? 'videocam' : 'musical-notes')" aria-hidden="true" />
  `,
  styles: `
    :host { align-items: center; border-radius: 10px; display: flex; flex: none; justify-content: center; overflow: hidden; position: relative; }
    img { height: 100%; inset: 0; object-fit: cover; position: absolute; width: 100%; z-index: 1; }
    ion-icon { color: #ffffffb8; height: 38%; width: 38%; }
  `,
  host: { '[style.background]': 'background()' },
})
export class CoverComponent {
  readonly track = input<Track | null | undefined>(null);
  readonly icon = input('');
  /** Pixels to ask Android for. */
  readonly size = input(192);

  readonly missing = signal('');
  // Served by the native layer. addedAt changes the address when Android reuses an id.
  readonly url = computed(() => {
    const track = this.track();
    return track ? `/_art_/${track.id}?s=${this.size()}&v=${track.addedAt}` : '';
  });
  readonly background = computed(() => {
    const track = this.track();
    return coverGradient(track ? track.albumId + (track.album || track.folder) : this.icon());
  });
}
