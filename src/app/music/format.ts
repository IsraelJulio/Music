import type { Track } from './music.plugin';

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

export function countLabel(tracks: readonly Track[]): string {
  const videos = tracks.filter(track => track.kind === 'video').length;
  const songs = tracks.length - videos;
  const parts = [];
  if (songs || !videos) parts.push(`${songs} ${songs === 1 ? 'song' : 'songs'}`);
  if (videos) parts.push(`${videos} ${videos === 1 ? 'video' : 'videos'}`);
  return parts.join(', ');
}

export function artistLabel(track: Track): string {
  return track.artist || (track.kind === 'video' ? track.folder : 'Unknown artist');
}

/** Lower case without accents, so "cancao" finds "Canção". */
export function searchable(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export function directoryOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

/** A stable cover for files without artwork: the same album always gets the same colors. */
export function coverGradient(seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  const hue = 215 + Math.abs(hash) % 130;
  return `linear-gradient(145deg, hsl(${hue} 75% 56%), hsl(${hue + 45} 70% 24%))`;
}
