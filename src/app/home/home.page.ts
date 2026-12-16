import { Component } from '@angular/core';
import { IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';

import { buildInfo } from '../../environments/build-info';

@Component({
  selector: 'app-home',
  imports: [IonContent, IonHeader, IonTitle, IonToolbar],
  template: `
    <ion-header>
      <ion-toolbar><ion-title>Music</ion-title></ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <p>Ambiente pronto. O app começa aqui.</p>
      <p class="version">Versão {{ build.version }} ({{ build.commit }})</p>
    </ion-content>
  `,
  styles: `.version { color: var(--app-text-muted); font-size: 13px; }`,
})
export class HomePage {
  readonly build = buildInfo;
}
