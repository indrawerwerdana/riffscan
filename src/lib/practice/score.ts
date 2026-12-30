// Play-along scoring: compares played notes with the song's part. Pure code, tested in Node.

export type NoteState = 'next' | 'hit' | 'off' | 'miss' | 'skip';

export interface Target {
  t: number; // song time, seconds
  midi: number; // for a chord, its lowest note
  section: number;
}
export interface Tally {
  hit: number;
  off: number;
  miss: number;
}
export interface SectionScore {
  section: number;
  pct: number;
  judged: number;
}
export interface Summary {
  judged: number;
  score: number; // 0..100
  right: number; // % of notes with the right pitch
  onBeat: number; // % of right notes that were on time
  lean: 'early' | 'late' | 'steady';
  leanMs: number;
  sections: SectionScore[];
  weakest: number | null; // section index
}

/** Real-time tolerances in seconds. */
export const WINDOWS = {
  forgiving: { hit: 0.12, off: 0.3 },
  strict: { hit: 0.07, off: 0.18 },
} as const;
export type Strictness = keyof typeof WINDOWS;

const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);
const add = (x: Tally) => x.hit + x.off + x.miss;
const points = (x: Tally) => x.hit + x.off * 0.5;

export class Take {
  states: NoteState[];
  private seen: number[]; // forgiving mode: how often the right pitch was heard in time
  private timed: boolean[];
  private tallies = new Map<number, Tally>();
  private offsets: number[] = [];
  private from = 0; // first target that is not settled yet

  /** `rate` is the playback speed: at 50% the same finger slip covers half as much song time. */
  constructor(readonly targets: Target[], readonly mode: Strictness, readonly rate = 1) {
    this.states = targets.map(() => 'next');
    this.seen = targets.map(() => 0);
    this.timed = targets.map(() => false);
  }

  private get hitWin() {
    return WINDOWS[this.mode].hit * this.rate;
  }
  private get offWin() {
    return WINDOWS[this.mode].off * this.rate;
  }

  private matches(midi: number, target: number) {
    const d = midi - target;
    if (this.mode === 'strict') return Math.abs(d) < 0.5;
    return Math.abs(d - 12 * Math.round(d / 12)) < 0.6; // any octave
  }

  /** (Re)start from a point in the song: later notes become playable again. */
  startAt(t: number) {
    this.from = this.targets.findIndex((x) => x.t >= t - 0.02);
    if (this.from < 0) this.from = this.targets.length;
    for (let i = 0; i < this.targets.length; i++) {
      if (i >= this.from) {
        this.states[i] = 'next';
        this.seen[i] = 0;
        this.timed[i] = false;
      } else if (this.states[i] === 'next') this.states[i] = 'skip';
    }
  }

  private settle(i: number, s: 'hit' | 'off' | 'miss') {
    this.states[i] = s;
    const k = this.targets[i].section;
    const y = this.tallies.get(k) ?? { hit: 0, off: 0, miss: 0 };
    y[s]++;
    this.tallies.set(k, y);
  }

  /** A string was struck at song time `t`. */
  note(t: number, midi: number) {
    let best = -1;
    for (let i = this.from; i < this.targets.length; i++) {
      const dt = t - this.targets[i].t;
      if (dt < -this.offWin) break;
      if (dt > this.offWin || !this.matches(midi, this.targets[i].midi)) continue;
      const open = this.states[i] === 'next' || (this.states[i] === 'hit' && !this.timed[i]);
      if (open && (best < 0 || Math.abs(dt) < Math.abs(t - this.targets[best].t))) best = i;
    }
    if (best < 0) return;
    const dt = t - this.targets[best].t;
    if (this.states[best] === 'next') this.settle(best, Math.abs(dt) <= this.hitWin ? 'hit' : 'off');
    this.timed[best] = true;
    this.offsets.push(dt / this.rate);
  }

  /** The pitch being heard at song time `t` (forgiving mode accepts held and repeated notes). */
  hear(t: number, midi: number) {
    if (this.mode === 'strict') return;
    for (let i = this.from; i < this.targets.length; i++) {
      const dt = t - this.targets[i].t;
      if (dt < 0) break;
      if (this.states[i] !== 'next' || dt > this.hitWin * 1.5 || !this.matches(midi, this.targets[i].midi)) continue;
      if (++this.seen[i] >= 2) this.settle(i, 'hit');
    }
  }

  /** Song time has moved on: whatever is too far behind was missed. */
  advance(t: number) {
    const grace = this.offWin + 0.22 * this.rate; // detection needs a moment
    while (this.from < this.targets.length && this.targets[this.from].t < t - grace) {
      if (this.states[this.from] === 'next') this.settle(this.from, 'miss');
      this.from++;
    }
  }

  summary(): Summary {
    const all: Tally = { hit: 0, off: 0, miss: 0 };
    const sections: SectionScore[] = [];
    for (const [section, y] of [...this.tallies].sort((a, b) => a[0] - b[0])) {
      all.hit += y.hit;
      all.off += y.off;
      all.miss += y.miss;
      sections.push({ section, judged: add(y), pct: Math.round((100 * points(y)) / add(y)) });
    }
    const judged = add(all);
    const right = all.hit + all.off;
    const mid = [...this.offsets].sort((a, b) => a - b)[this.offsets.length >> 1] ?? 0;
    const low = sections.length > 1 ? sections.reduce((a, b) => (b.pct < a.pct ? b : a)) : null;
    return {
      judged,
      score: judged ? Math.round((100 * points(all)) / judged) : 0,
      right: pct(right, judged),
      onBeat: pct(all.hit, right),
      lean: this.offsets.length < 4 || Math.abs(mid) < 0.025 ? 'steady' : mid > 0 ? 'late' : 'early',
      leanMs: Math.round(mid * 1000),
      sections,
      weakest: low && low.pct < 90 ? low.section : null,
    };
  }
}
