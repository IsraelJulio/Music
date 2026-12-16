import { Component, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { LibraryService } from '../music/library.service';

@Component({
  selector: 'app-welcome',
  imports: [IonIcon],
  template: `
    <div class="mark"><ion-icon name="musical-notes" aria-hidden="true" /></div>
    <h1>Bring in your music</h1>
    <p>Music plays the songs and videos already on this phone. Allow access and they show up here.</p>
    @if (library.refused()) {
      <p>Access is off. Turn on Music and audio, and Photos and videos, in the app permissions.</p>
      <button type="button" class="pill primary" (click)="library.openSettings()">Open settings</button>
    } @else {
      <button type="button" class="pill primary" (click)="library.requestAccess()">Allow access</button>
    }
  `,
  styles: `
    :host { align-items: center; background: radial-gradient(90% 50% at 50% 25%, #4b1c9c99, transparent 75%), var(--app-bg); display: flex; flex-direction: column; gap: 16px; justify-content: center; padding: 32px; text-align: center; }
    .mark { align-items: center; background: linear-gradient(140deg, #a45bff, #5a17dc); border-radius: 30px; box-shadow: 0 18px 60px #7a2cff66; display: flex; font-size: 52px; height: 108px; justify-content: center; margin-bottom: 12px; width: 108px; }
    h1 { font-size: 28px; font-weight: 700; }
    p { color: var(--app-text-muted); font-size: 15.5px; line-height: 1.5; max-width: 320px; }
    .pill { margin-top: 12px; min-width: 200px; }
  `,
})
export class WelcomeComponent {
  readonly library = inject(LibraryService);
}
