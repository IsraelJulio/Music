import { Component } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';

import { UpdateBannerComponent } from './core/update-banner.component';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, UpdateBannerComponent],
  template: `
    <ion-app>
      <ion-router-outlet />
      <app-update-banner />
    </ion-app>
  `,
})
export class AppComponent {}
