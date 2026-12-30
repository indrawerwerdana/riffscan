// The playable part of a song (guitar or bass) as tab positions with exact times.
import type { Bar, NoteEvent, Song } from '../types';
import { bassLine, buildTab, type TabNote } from './structure';
import { tuningOf } from './tunings';

export type Part = 'guitar' | 'bass';

/** Shift notes, lifting any that fall off the lowest string by an octave so they stay playable. */
const move = (notes: NoteEvent[], n: number, low: number) => (n ? notes.map((x) => ({ ...x, p: x.p + n < low ? x.p + n + 12 : x.p + n })) : notes);

/** Tab for one part, or null while the notes have not been transcribed. `shift` follows transposed audio. */
export function partTab(song: Song, bars: Bar[], part: Part, shift = 0): TabNote[][] | null {
  const tn = tuningOf(song.tuning);
  const strings = part === 'guitar' ? tn.guitar : tn.bass;
  const low = strings[0];
  if (song.stemNotes) {
    if (part === 'guitar') return song.stemNotes.other ? buildTab(move(song.stemNotes.other, shift, low), bars, strings, [low, 88], 3, 0.25) : null;
    return song.stemNotes.bass ? buildTab(move(bassLine(song.stemNotes.bass), shift, low), bars, strings, [low, 60], 1, 0.15) : null;
  }
  if (!song.notes) return null;
  if (part === 'guitar') return buildTab(move(song.notes.filter((n) => n.p >= 48), shift, low), bars, strings, [low, 88], 3, 0.28);
  return buildTab(move(bassLine(song.notes), shift, low), bars, strings, [low, 60], 1, 0.2);
}

export interface PlayGroup {
  t: number;
  d: number;
  midi: number; // lowest note: the one that is scored
  section: number;
  notes: TabNote[];
}

/** Notes struck together become one thing to play. */
export function playGroups(song: Song, tab: TabNote[][]): PlayGroup[] {
  const out: PlayGroup[] = [];
  const secs = song.analysis.sections;
  for (const n of tab.flat().sort((a, b) => a.t - b.t || a.p - b.p)) {
    const g = out[out.length - 1];
    if (g && n.t - g.t < 0.045) {
      g.notes.push(n);
      g.midi = Math.min(g.midi, n.p);
      g.d = Math.max(g.d, n.d);
      continue;
    }
    const section = Math.max(0, secs.findIndex((s) => n.t >= s.start - 0.05 && n.t < s.end - 0.05));
    out.push({ t: n.t, d: n.d, midi: n.p, section, notes: [n] });
  }
  return out;
}
