import { Component, inject } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';

import { buildInfo } from '../../environments/build-info';
import { UpdateService } from '../core/update.service';
import { countLabel } from '../music/format';
import { LibraryService } from '../music/library.service';
import { PlayerService } from '../music/player.service';
import { PlaylistsService } from '../music/playlists.service';

@Component({
  selector: 'app-profile',
  imports: [IonContent, IonIcon],
  template: `
    <ion-content>
      <div class="page">
        <h1 class="page-title">Profile</h1>
        <div class="stats">
          <div><strong>{{ library.songs().length }}</strong><span>Songs</span></div>
          <div><strong>{{ library.videos().length }}</strong><span>Videos</span></div>
          <div><strong>{{ playlists.playlists().length }}</strong><span>Playlists</span></div>
          <div><strong>{{ player.totalPlays() }}</strong><span>Plays</span></div>
        </div>

        <h2>Library</h2>
        <button type="button" class="option" role="switch" [attr.aria-checked]="library.settings().hideShort" (click)="library.updateSettings({ hideShort: !library.settings().hideShort })">
          <span class="text">Hide short audio<span class="muted">Skips voice notes and sounds under 30 seconds</span></span>
          <span class="switch"></span>
        </button>
        <button type="button" class="option" (click)="library.load()">
          <span class="text">Look for new files<span class="muted">{{ count(library.tracks()) }}</span></span>
          <ion-icon name="refresh-outline" />
        </button>
        @if (!library.access().audio || !library.access().video) {
          <button type="button" class="option" (click)="library.openSettings()">
            <span class="text">Allow {{ library.access().audio ? 'videos' : 'songs' }}<span class="muted">Open the app permissions</span></span>
            <ion-icon name="chevron-forward" />
          </button>
        }

        @if (library.allFolders().length) {
          <h2>Folders to show</h2>
          @for (folder of library.allFolders(); track folder.id) {
            <button type="button" class="option" role="switch" [attr.aria-checked]="!library.settings().hiddenFolders.includes(folder.id)" (click)="library.toggleFolder(folder.id)">
              <span class="text">{{ folder.name }}<span class="muted">{{ count(folder.tracks) }}</span></span>
              <span class="switch"></span>
            </button>
          }
        }

        <h2>About</h2>
        <button type="button" class="option" (click)="updates.check()">
          <span class="text">Version {{ build.version }}<span class="muted">{{ updates.release() ? 'A new version is ready' : 'Tap to check for updates' }}</span></span>
          <ion-icon name="refresh-outline" />
        </button>
      </div>
    </ion-content>
  `,
  styles: `
    .stats { background: linear-gradient(120deg, #3b1d75, #1f1535); border-radius: 20px; display: grid; grid-template-columns: repeat(4, 1fr); margin-top: 18px; padding: 18px 6px; text-align: center; }
    .stats strong { display: block; font-size: 21px; }
    .stats span { color: #cfc4e6; font-size: 12.5px; }
    h2 { font-size: 17px; font-weight: 700; margin: 28px 0 6px; }
    .option { align-items: center; border-bottom: 1px solid var(--app-border); display: flex; font-size: 15.5px; font-weight: 500; gap: 14px; justify-content: space-between; min-height: 62px; padding: 8px 0; width: 100%; }
    .option ion-icon { color: var(--app-text-muted); flex: none; font-size: 21px; }
    .text { display: flex; flex-direction: column; gap: 3px; min-width: 0; overflow-wrap: anywhere; }
    .text .muted { font-size: 13px; font-weight: 400; }
    .switch { background: #3a3347; border-radius: 999px; flex: none; height: 28px; position: relative; transition: background 150ms; width: 48px; }
    .switch::after { background: #fff; border-radius: 50%; content: ''; height: 22px; left: 3px; position: absolute; top: 3px; transition: transform 150ms; width: 22px; }
    [aria-checked='true'] .switch { background: var(--app-accent); }
    [aria-checked='true'] .switch::after { transform: translateX(20px); }
  `,
})
export class ProfilePage {
  readonly library = inject(LibraryService);
  readonly playlists = inject(PlaylistsService);
  readonly player = inject(PlayerService);
  readonly updates = inject(UpdateService);
  readonly build = buildInfo;
  readonly count = countLabel;
}
