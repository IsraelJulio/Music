import { Component, OnInit, inject } from '@angular/core';
import { IonButton } from '@ionic/angular';

import { UpdateService } from './update.service';

@Component({
  selector: 'app-update-banner',
  imports: [IonButton],
  template: `
    @if (updates.release(); as release) {
      <div class="banner" role="status">
        <span class="text">
          <strong>Nova versão {{ release.versionName }}</strong>
          @switch (updates.state()) {
            @case ('downloading') { <small>Baixando{{ updates.percent() >= 0 ? ' ' + updates.percent() + '%' : '…' }}</small> }
            @case ('permission') { <small>Libere a instalação para o Music e toque em Atualizar de novo.</small> }
            @case ('failed') { <small>Não deu certo. Confira a internet e tente de novo.</small> }
            @default { <small>Toque para baixar e instalar.</small> }
          }
        </span>
        <ion-button (click)="updates.install()" [disabled]="updates.state() === 'downloading'">Atualizar</ion-button>
      </div>
    }
  `,
  styles: `
    .banner {
      align-items: center;
      background: var(--app-surface);
      border-radius: 16px;
      bottom: calc(16px + var(--ion-safe-area-bottom));
      box-shadow: 0 8px 24px rgb(0 0 0 / 45%);
      display: flex;
      gap: 12px;
      left: 16px;
      padding: 12px 16px;
      position: absolute;
      right: 16px;
      z-index: 10;
    }
    .text { display: flex; flex: 1; flex-direction: column; gap: 2px; }
    small { color: var(--app-text-muted); }
  `,
})
export class UpdateBannerComponent implements OnInit {
  readonly updates = inject(UpdateService);

  ngOnInit(): void { void this.updates.start(); }
}
