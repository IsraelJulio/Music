import { Component, effect, inject, viewChild } from '@angular/core';
import { App } from '@capacitor/app';
import { IonApp, IonRouterOutlet, NavController, Platform } from '@ionic/angular';

import { UpdateBannerComponent } from './core/update-banner.component';
import { UpdateService } from './core/update.service';
import { LibraryService } from './music/library.service';
import { Music } from './music/music.plugin';
import { PlayerService } from './music/player.service';
import { MenuService } from './ui/menu.service';
import { MiniPlayerComponent } from './ui/mini-player.component';
import { NowPlayingComponent } from './ui/now-playing.component';
import { TabBarComponent } from './ui/tab-bar.component';
import { WelcomeComponent } from './ui/welcome.component';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, UpdateBannerComponent, MiniPlayerComponent, NowPlayingComponent, TabBarComponent, WelcomeComponent],
  template: `
    <ion-app>
      @if (library.status() === 'needsAccess') {
        <app-welcome />
        <app-update-banner />
      } @else if (library.status() !== 'starting') {
        <div class="pages"><ion-router-outlet /></div>
        <app-update-banner />
        <app-mini-player />
        <app-tab-bar />
        <app-now-playing />
      }
    </ion-app>
  `,
  styles: `
    ion-app { display: flex; flex-direction: column; }
    .pages { flex: 1; min-height: 0; position: relative; }
    app-welcome { flex: 1; min-height: 0; }
  `,
})
export class AppComponent {
  readonly library = inject(LibraryService);
  private readonly player = inject(PlayerService);
  private readonly menu = inject(MenuService);
  private readonly nav = inject(NavController);
  private readonly outlet = viewChild(IonRouterOutlet);

  constructor() {
    void this.library.start().catch(error => console.error('[library]', error));
    void this.player.start().catch(error => console.error('[player]', error));
    void inject(UpdateService).start();
    this.handleBackButton(inject(Platform));

    effect(() => {
      const failed = this.player.failed();
      if (!failed) return;
      void this.menu.toast(`Could not play ${failed.title}`);
      this.player.failed.set(null);
    });
  }

  /** Closes what is on top: menus (Ionic, 100), full screen and Now Playing (90), pages (Ionic, 0), and then leaves without stopping the music. */
  private handleBackButton(platform: Platform): void {
    // Ionic only hears the button while the App plugin has a listener.
    void App.addListener('backButton', () => undefined);
    platform.backButton.subscribeWithPriority(90, next => {
      if (this.player.fullscreen()) void Music.exitFullscreen();
      else if (this.menu.nowPlayingOpen()) this.menu.nowPlayingOpen.set(false);
      else next();
    });
    platform.backButton.subscribeWithPriority(-1, () => {
      // Ionic calls this one even when it has just started going back a page.
      if (this.outlet()?.canGoBack()) return;
      if (location.pathname === '/home') void App.minimizeApp();
      else void this.nav.navigateRoot('/home', { animated: false });
    });
  }
}
