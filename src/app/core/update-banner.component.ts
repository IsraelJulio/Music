import { Component, inject } from '@angular/core';

import { UpdateService } from './update.service';

@Component({
  selector: 'app-update-banner',
  template: `
    @if (updates.release(); as release) {
      <div class="banner" role="status">
        <span class="text">
          <strong>Version {{ release.versionName }} is ready</strong>
          @switch (updates.state()) {
            @case ('downloading') { <small>Downloading{{ updates.percent() >= 0 ? ' ' + updates.percent() + '%' : '...' }}</small> }
            @case ('permission') { <small>Allow Music to install apps, then tap Update again.</small> }
            @case ('failed') { <small>The download failed. Check your connection and try again.</small> }
            @default { <small>Your playlists and favorites stay.</small> }
          }
        </span>
        <button type="button" class="pill primary" (click)="updates.install()" [disabled]="updates.state() === 'downloading'">Update</button>
      </div>
    }
  `,
  styles: `
    .banner { align-items: center; background: var(--app-surface-raised); border-radius: 16px; display: flex; gap: 12px; margin: 0 10px 8px; padding: 10px 10px 10px 16px; }
    .text { display: flex; flex: 1; flex-direction: column; font-size: 14.5px; gap: 2px; }
    small { color: var(--app-text-muted); font-size: 12.5px; }
    .pill { flex: none; min-height: 44px; }
  `,
})
export class UpdateBannerComponent {
  readonly updates = inject(UpdateService);
}
