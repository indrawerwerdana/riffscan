// Song form: what each part plays, how it functions in the key, and how full it is.
import type { Analysis, Bar, ChordSeg, Song, StemName } from '../types';
import { STEM_NAMES } from '../types';
import { chordGrid, getBars } from './structure';
import { isMinorish, mod12, type Key } from './theory';

export type Role = 'home' | 'away' | 'tension' | 'borrowed';
const NUM: Record<Key['mode'], string[]> = {
  major: ['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'],
  minor: ['I', '♭II', 'II', 'III', '♯III', 'IV', '♯IV', 'V', 'VI', '♯VI', 'VII', '♯VII'],
};
const SUFFIX: Partial<Record<ChordSeg['quality'], string>> = { '7': '7', maj7: 'maj7', m7: '7', sus2: 'sus2', sus4: 'sus4', dim: '°', aug: '+' };

export function numeral(c: ChordSeg, key: Key): string {
  if (c.root < 0) return '–';
  const n = NUM[key.mode][mod12(c.root - key.tonic)];
  return (isMinorish(c.quality) ? n.toLowerCase() : n) + (SUFFIX[c.quality] ?? '');
}

export function role(c: ChordSeg, key: Key): Role {
  const d = mod12(c.root - key.tonic), minor = isMinorish(c.quality);
  const inKey = key.mode === 'major' ? [[0, 5, 7], [2, 4, 9, 11]] : [[3, 8, 10, 7], [0, 5, 7, 2]];
  if (!inKey[minor ? 1 : 0].includes(d) && !(d === 7 && !minor)) return 'borrowed';
  if (key.mode === 'major') return d === 0 || d === 9 || d === 4 ? 'home' : d === 7 || d === 11 ? 'tension' : 'away';
  return d === 0 || d === 3 ? 'home' : d === 7 || d === 10 || d === 2 ? 'tension' : 'away';
}

const NAMED: [RegExp, string][] = [
  [/^I V vi IV$|^V vi IV I$|^vi IV I V$|^IV I V vi$/, 'The four-chord pop loop'],
  [/^I vi IV V$/, 'The 1950s doo-wop turn'],
  [/^I IV V( IV)?$|^I IV I V$/, 'Three-chord rock and roll'],
  [/^I ♭VII IV( I)?$/, 'Classic rock with a borrowed ♭VII'],
  [/^ii7? V7? I(maj7)?$/, 'The jazz ii–V–I'],
  [/^i VI III VII$|^VI III VII i$/, 'The minor four-chord loop'],
  [/^i VII VI (V|VII)7?$/, 'The descending minor (Andalusian) line'],
  [/^i VII$|^i VII i$/, 'A two-chord minor vamp'],
  [/^I IV$/, 'A two-chord gospel sway'],
];

export interface Part {
  label: string;
  letter: string;
  start: number;
  end: number;
  bars: number;
  cycle: { chords: ChordSeg[] }[]; // one repeat of the progression, bar by bar
  repeats: number;
  named?: string;
  energy: number; // 0..1 against the loudest part
  stems?: Record<StemName, number>; // 0..1 presence
  same?: number; // index of the earlier part it repeats
}

const mean = (x: ArrayLike<number>, a: number, b: number, D: number) => {
  const i0 = Math.floor((a / D) * x.length), i1 = Math.max(i0 + 1, Math.floor((b / D) * x.length));
  let s = 0;
  for (let i = i0; i < i1 && i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / (i1 - i0));
};

export function readForm(song: Song, a: Analysis = song.analysis): { parts: Part[]; bars: Bar[]; map: string } {
  const bars = getBars(a);
  const grid = chordGrid(a, bars);
  const sig = (i: number) => grid[i].map((c) => `${c.root}${c.quality}`).join(' ');
  const loud = a.sections.map((s) => mean(a.peaks, s.start, s.end, a.duration));
  const top = Math.max(...loud, 1e-6);
  const parts: Part[] = a.sections.map((s, i) => {
    const idx = bars.map((b, k) => ((b.start + b.end) / 2 >= s.start && (b.start + b.end) / 2 < s.end && b.index >= 0 ? k : -1)).filter((k) => k >= 0);
    // The shortest loop that explains most of the part.
    let len = idx.length;
    for (const p of [1, 2, 3, 4, 6, 8, 12]) {
      if (p * 2 > idx.length) break;
      let hit = 0;
      for (let k = p; k < idx.length; k++) if (sig(idx[k]) === sig(idx[k - p])) hit++;
      if (hit / (idx.length - p) >= 0.72) {
        len = p;
        break;
      }
    }
    const cycle = idx.slice(0, Math.min(len, 16)).map((k) => ({ chords: grid[k] }));
    const seq = cycle.flatMap((b) => b.chords).filter((c) => c.root >= 0).map((c) => numeral(c, a.key)).filter((n, k, all) => n !== all[k - 1]).join(' ');
    const plain = seq.replace(/7|maj/g, '');
    const same = a.sections.findIndex((o, k) => k < i && o.letter === s.letter);
    return {
      label: s.label, letter: s.letter, start: s.start, end: s.end, bars: idx.length, cycle,
      repeats: len ? Math.max(1, Math.round(idx.length / len)) : 1,
      named: isTwelveBar(cycle, a.key) ? 'A twelve-bar blues' : NAMED.find(([re]) => re.test(seq) || re.test(plain))?.[1],
      energy: loud[i] / top,
      same: same >= 0 ? same : undefined,
      stems: song.stems ? (Object.fromEntries(STEM_NAMES.map((n) => {
        const p = song.stems!.peaks[n] ?? [];
        const all = a.sections.map((o) => mean(p, o.start, o.end, a.duration));
        return [n, all[i] / Math.max(...all, 1e-6)];
      })) as Record<StemName, number>) : undefined,
    };
  });
  return { parts, bars, map: parts.map((p) => p.letter || p.label[0]).join(' ') };
}

function isTwelveBar(cycle: { chords: ChordSeg[] }[], key: Key) {
  if (cycle.length !== 12) return false;
  const want = [0, 0, 0, 0, 5, 5, 0, 0, 7, 5, 0, 0];
  return cycle.filter((b, i) => b.chords[0].root >= 0 && mod12(b.chords[0].root - key.tonic) === want[i]).length >= 10;
}
