import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { IonIcon, NavController } from '@ionic/angular';
import { filter, map } from 'rxjs';

const TABS = [
  { path: '/home', label: 'Home', icon: 'home' },
  { path: '/search', label: 'Search', icon: 'search' },
  { path: '/library', label: 'Your Library', icon: 'library' },
  { path: '/profile', label: 'Profile', icon: 'person' },
] as const;

@Component({
  selector: 'app-tab-bar',
  imports: [IonIcon],
  template: `
    <nav>
      @for (tab of tabs; track tab.path) {
        <button type="button" [class.selected]="tab.path === selected()" [attr.aria-current]="tab.path === selected() ? 'page' : null" (click)="open(tab.path)">
          <ion-icon [name]="tab.path === selected() ? tab.icon : tab.icon + '-outline'" />{{ tab.label }}
        </button>
      }
    </nav>
  `,
  styles: `
    nav { background: #0d0916; border-top: 1px solid var(--app-border); display: flex; padding: 6px 6px calc(6px + var(--ion-safe-area-bottom)); }
    button { align-items: center; color: var(--app-text-muted); display: flex; flex: 1; flex-direction: column; font-size: 11px; gap: 4px; justify-content: center; min-height: 52px; }
    ion-icon { font-size: 23px; }
    .selected { color: var(--app-accent-soft); font-weight: 600; }
    .selected ion-icon { color: var(--app-accent); }
  `,
})
export class TabBarComponent {
  private readonly nav = inject(NavController);
  private readonly url = toSignal(
    inject(Router).events.pipe(filter(event => event instanceof NavigationEnd), map(event => event.urlAfterRedirects)),
    { initialValue: '/home' },
  );
  readonly tabs = TABS;
  /** Playlists, artists and albums belong to the library. */
  readonly selected = computed(() => TABS.find(tab => this.url().startsWith(tab.path))?.path ?? '/library');

  open(path: string): void { void this.nav.navigateRoot(path, { animated: false }); }
}
