import type { Routes } from '@angular/router';

export const routes: Routes = [
  { path: 'home', loadComponent: () => import('./pages/home.page').then(m => m.HomePage) },
  { path: 'search', loadComponent: () => import('./pages/search.page').then(m => m.SearchPage) },
  { path: 'library', loadComponent: () => import('./pages/library.page').then(m => m.LibraryPage) },
  { path: 'profile', loadComponent: () => import('./pages/profile.page').then(m => m.ProfilePage) },
  { path: 'collection/:kind/:id', loadComponent: () => import('./pages/collection.page').then(m => m.CollectionPage) },
  { path: 'playlist/:id/add', loadComponent: () => import('./pages/add-tracks.page').then(m => m.AddTracksPage) },
  { path: '**', redirectTo: 'home' },
];
