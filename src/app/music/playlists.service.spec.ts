import { TestBed } from '@angular/core/testing';
import { Preferences } from '@capacitor/preferences';

import { searchable } from './format';
import { LibraryService } from './library.service';
import type { Track } from './music.plugin';
import { PlaylistsService } from './playlists.service';

function song(id: string, title: string, change: Partial<Track> = {}): Track {
  return {
    id, title, kind: 'audio', artist: 'Band', album: 'Album', albumId: '1', trackNumber: 0, durationMs: 200_000, path: `/Music/${title}.mp3`,
    folder: 'Music', addedAt: 0, width: 0, height: 0, ...change,
  };
}

async function phoneWith(...tracks: Track[]): Promise<void> {
  const library = TestBed.inject(LibraryService);
  library.fetchTracks = async () => tracks;
  await library.load();
}

describe('playlists and library', () => {
  let playlists: PlaylistsService;
  let library: LibraryService;

  beforeEach(async () => {
    await Preferences.clear();
    playlists = TestBed.inject(PlaylistsService);
    library = TestBed.inject(LibraryService);
    await playlists.start();
  });

  it('keeps favorites and playlists after a restart', async () => {
    await phoneWith(song('a1', 'One'), song('a2', 'Two'));
    playlists.toggleFavorite(library.get('a2')!);
    playlists.create('Trip', [library.get('a1')!]);

    TestBed.resetTestingModule();
    await phoneWith(song('a1', 'One'), song('a2', 'Two'));
    const reopened = TestBed.inject(PlaylistsService);
    await reopened.start();
    expect(reopened.favorites().map(track => track.title)).toEqual(['Two']);
    expect(reopened.resolve(reopened.playlists()[0].items).map(track => track.title)).toEqual(['One']);
  });

  it('follows the file when Android gives new ids', async () => {
    await phoneWith(song('a1', 'One'), song('a2', 'Two'));
    playlists.toggleFavorite(library.get('a1')!);
    await phoneWith(song('a1', 'Two'), song('a9', 'One'));
    expect(playlists.favorites().map(track => track.id)).toEqual(['a9']);
    playlists.toggleFavorite(library.get('a9')!);
    expect(playlists.favorites()).toEqual([]);
  });

  it('follows a moved file, but not another file that took its id', async () => {
    await phoneWith(song('a1', 'One'));
    playlists.toggleFavorite(library.get('a1')!);
    await phoneWith(song('a1', 'One', { path: '/Download/One.mp3' }));
    expect(playlists.favorites()).toHaveLength(1);
    await phoneWith(song('a1', 'Stranger'));
    expect(playlists.favorites()).toEqual([]);
  });

  it('keeps missing files in the playlist until they come back', async () => {
    await phoneWith(song('a1', 'One'));
    const { id } = playlists.create('Trip', [library.get('a1')!]);
    await phoneWith(song('a2', 'Two'));
    playlists.add(id, [library.get('a2')!]);
    expect(playlists.resolve(playlists.get(id)!.items).map(track => track.title)).toEqual(['Two']);
    await phoneWith(song('a1', 'One'), song('a2', 'Two'));
    expect(playlists.resolve(playlists.get(id)!.items).map(track => track.title)).toEqual(['One', 'Two']);
  });

  it('does not add the same track twice', async () => {
    await phoneWith(song('a1', 'One'));
    const { id } = playlists.create('Trip', [library.get('a1')!]);
    playlists.add(id, [library.get('a1')!]);
    expect(playlists.get(id)!.items).toHaveLength(1);
  });

  it('hides short audio and unwanted folders, never short videos', async () => {
    await phoneWith(
      song('a1', 'Voice note', { durationMs: 5000 }), song('a2', 'Song'), song('a3', 'Memo', { path: '/Recordings/Memo.mp3', folder: 'Recordings' }),
      song('v1', 'Clip', { kind: 'video', durationMs: 5000 }),
    );
    library.toggleFolder('/Recordings');
    expect(library.tracks().map(track => track.title)).toEqual(['Clip', 'Song']);
    library.toggleFolder('/Recordings');
    library.updateSettings({ hideShort: false });
    expect(library.tracks()).toHaveLength(4);
  });

  it('orders an album by track number', async () => {
    await phoneWith(song('a1', 'B', { trackNumber: 1 }), song('a2', 'A', { trackNumber: 2 }));
    expect(library.albums()[0].tracks.map(track => track.title)).toEqual(['B', 'A']);
  });

  it('searches without accents', () => expect(searchable('Canção')).toBe('cancao'));
});
