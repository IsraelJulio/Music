import { Injectable, inject, signal } from '@angular/core';
import { ActionSheetController, AlertController, NavController, ToastController, type ActionSheetButton } from '@ionic/angular';

import type { Track } from '../music/music.plugin';
import { PlayerService } from '../music/player.service';
import { PlaylistsService, type Playlist } from '../music/playlists.service';

@Injectable({ providedIn: 'root' })
export class MenuService {
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly nav = inject(NavController);
  private readonly player = inject(PlayerService);
  private readonly playlists = inject(PlaylistsService);

  readonly nowPlayingOpen = signal(false);
  /** Open menus and prompts. The native video is drawn above the page and would cover them. */
  readonly openCount = signal(0);

  async track(track: Track, playlistId?: string): Promise<void> {
    const favorite = this.playlists.isFavorite(track);
    await this.sheet(track.title, [
      { text: 'Play next', icon: 'play-skip-forward', handler: () => { this.player.playNext([track]); void this.toast('Plays next'); } },
      { text: 'Add to queue', icon: 'list-outline', handler: () => { this.player.addToQueue([track]); void this.toast('Added to the queue'); } },
      { text: favorite ? 'Remove from favorites' : 'Add to favorites', icon: favorite ? 'heart' : 'heart-outline', handler: () => this.playlists.toggleFavorite(track) },
      { text: 'Add to playlist', icon: 'add-circle-outline', handler: () => void this.pickPlaylist([track]) },
      ...(playlistId ? [{ text: 'Remove from this playlist', icon: 'trash-outline', handler: () => this.playlists.remove(playlistId, track) }] : []),
      // Android fills a video's album with its folder; artists and albums list songs only.
      ...(track.kind === 'audio' && track.artist ? [{ text: 'Go to artist', icon: 'mic-outline', handler: () => this.open('artist', track.artist) }] : []),
      ...(track.kind === 'audio' && track.album ? [{ text: 'Go to album', icon: 'albums-outline', handler: () => this.open('album', track.albumId) }] : []),
    ]);
  }

  async pickPlaylist(tracks: readonly Track[]): Promise<void> {
    await this.sheet('Add to playlist', [
      { text: 'New playlist', icon: 'add', handler: () => void this.createPlaylist(tracks) },
      ...this.playlists.playlists().map(playlist => ({
        text: playlist.name, icon: 'musical-notes',
        handler: () => { this.playlists.add(playlist.id, tracks); void this.toast(`Added to ${playlist.name}`); },
      })),
    ]);
  }

  async playlist(playlist: Playlist): Promise<void> {
    await this.sheet(playlist.name, [
      { text: 'Add songs', icon: 'add-circle-outline', handler: () => void this.nav.navigateForward(['/playlist', playlist.id, 'add']) },
      { text: 'Rename', icon: 'pencil-outline', handler: () => void this.askName('Rename playlist', playlist.name, name => this.playlists.rename(playlist.id, name)) },
      { text: 'Delete playlist', icon: 'trash-outline', handler: () => void this.confirmDelete(playlist) },
    ]);
  }

  /** Opens the new playlist, unless it was created to receive tracks from somewhere else. */
  async createPlaylist(tracks: readonly Track[] = []): Promise<void> {
    await this.askName('New playlist', '', name => {
      const playlist = this.playlists.create(name, tracks);
      if (tracks.length) void this.toast(`Added to ${name}`);
      else this.open('playlist', playlist.id);
    });
  }

  async sleepTimer(): Promise<void> {
    await this.sheet('Sleep timer', [
      ...[15, 30, 45, 60, 90].map(minutes => ({
        text: `${minutes} minutes`, icon: 'moon-outline',
        handler: () => { this.player.setSleepTimer(minutes); void this.toast(`Playback stops in ${minutes} minutes`); },
      })),
      ...(this.player.state().sleepAt ? [{ text: 'Turn off timer', icon: 'close-outline', handler: () => this.player.setSleepTimer(0) }] : []),
    ]);
  }

  async toast(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 1800, position: 'top' });
    await toast.present();
  }

  private open(kind: string, id: string): void {
    this.nowPlayingOpen.set(false);
    void this.nav.navigateForward(['/collection', kind, id]);
  }

  private async confirmDelete(playlist: Playlist): Promise<void> {
    await this.show(await this.alerts.create({
      header: `Delete ${playlist.name}?`,
      message: 'Your songs and videos stay on the phone.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', handler: () => { this.playlists.delete(playlist.id); void this.nav.navigateRoot('/library', { animated: false }); } },
      ],
    }));
  }

  private async askName(header: string, value: string, done: (name: string) => void): Promise<void> {
    const alert = await this.alerts.create({
      header,
      inputs: [{ name: 'name', type: 'text', placeholder: 'Playlist name', value, attributes: { maxlength: 60 } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (data: { name: string }) => {
            const name = data.name.trim();
            if (!name) return false;
            done(name);
            return true;
          },
        },
      ],
    });
    await this.show(alert);
    alert.querySelector('input')?.focus();
  }

  private async sheet(header: string, buttons: ActionSheetButton[]): Promise<void> {
    await this.show(await this.sheets.create({ header, buttons }));
  }

  private async show(overlay: HTMLIonActionSheetElement | HTMLIonAlertElement): Promise<void> {
    this.openCount.update(count => count + 1);
    void overlay.onDidDismiss().then(() => this.openCount.update(count => count - 1));
    await overlay.present();
  }
}
