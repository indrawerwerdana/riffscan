// How the instrument is tuned for a song. Drives tab positions, chord shapes and stage reminders.
import { noteName } from './theory';

export interface SongTuning {
  id: string;
  name: string;
  guitar: number[]; // low to high, midi
  bass: number[];
  /** Semitones to add to a sounding chord to get the shape you finger. */
  shape: number;
}

const G = [40, 45, 50, 55, 59, 64];
const B = [28, 33, 38, 43];
const down = (x: number[], n: number) => x.map((m) => m - n);

export const SONG_TUNINGS: SongTuning[] = [
  { id: 'standard', name: 'Standard', guitar: G, bass: B, shape: 0 },
  { id: 'dropd', name: 'Drop D', guitar: [38, ...G.slice(1)], bass: [26, ...B.slice(1)], shape: 0 },
  { id: 'halfdown', name: 'E♭ tuning', guitar: down(G, 1), bass: down(B, 1), shape: 1 },
  { id: 'wholedown', name: 'D tuning', guitar: down(G, 2), bass: down(B, 2), shape: 2 },
];

export const tuningOf = (id?: string): SongTuning => SONG_TUNINGS.find((t) => t.id === id) ?? SONG_TUNINGS[0];

/** String names, low to high. The highest guitar string is lower-case, as in printed tab. */
export function stringNames(strings: number[]): string[] {
  return strings.map((m, i) => {
    const n = noteName(m, true);
    return i === 5 ? n.toLowerCase() : n;
  });
}
