// The tuner's ear: finds the pitch of one ringing string, also from quiet laptop and phone microphones.
// Pure code (no browser APIs) so it can be tested in Node.

import { fft } from '../mix/spectrum';

const WINDOW = 4096; // at half the microphone rate: about 170 ms, enough for a low B on a bass

export interface Heard {
  /** Fractional midi note, or null when nothing clear is ringing. */
  midi: number | null;
  /** 0..1, for the level meter. */
  level: number;
  /** 0..1, how sure the ear is. */
  clarity: number;
}

export class TunerEar {
  private ring = new Float32Array(WINDOW);
  private re = new Float64Array(WINDOW * 2);
  private im = new Float64Array(WINDOW * 2);
  private filled = 0;
  private hp = { x1: 0, y1: 0 };
  private hum: { b: number; r: number; g: number; x1: number; x2: number; y1: number; y2: number }[];
  private recent: number[] = [];
  private floor = 0.0004;
  private last: number | null = null;
  private quiet = 0;

  constructor(private sr: number, private a4 = 440) {
    // Narrow notches for mains hum (50 and 60 Hz) and its strongest overtones.
    this.hum = [50, 60, 100, 120].map((f) => {
      const r = 1 - (Math.PI * (f < 80 ? 5 : 1.6)) / sr;
      const b = -2 * Math.cos((2 * Math.PI * f) / sr);
      return { b, r, g: (1 + b * r + r * r) / (2 + b), x1: 0, x2: 0, y1: 0, y2: 0 };
    });
  }

  setA4(a4: number) {
    this.a4 = a4;
    this.reset();
  }
  reset() {
    this.recent = [];
    this.last = null;
  }

  /** Feed a chunk of samples (any length up to the window). `near` are the notes the player is likely tuning. */
  push(x: Float32Array, near: number[] = []): Heard {
    // Remove mains hum offset and rumble below about 20 Hz.
    const k = 1 - (2 * Math.PI * 18) / this.sr;
    const n = Math.min(x.length, WINDOW);
    this.ring.copyWithin(0, n);
    let e = 0;
    for (let i = 0; i < n; i++) {
      const v = x[x.length - n + i];
      const y = v - this.hp.x1 + k * this.hp.y1;
      this.hp.x1 = v;
      this.hp.y1 = y;
      let z = y;
      for (const h of this.hum) {
        const o = h.g * (z + h.b * h.x1 + h.x2) - h.b * h.r * h.y1 - h.r * h.r * h.y2;
        h.x2 = h.x1; h.x1 = z; h.y2 = h.y1; h.y1 = o;
        z = o;
      }
      this.ring[WINDOW - n + i] = z;
      e += z * z;
    }
    this.filled = Math.min(WINDOW, this.filled + n);
    const rms = Math.sqrt(e / n);
    // The room's own noise level, learned as we go: falls fast, rises slowly.
    this.floor += (rms - this.floor) * (rms < this.floor ? 0.3 : 0.002);
    this.floor = Math.max(0.00004, Math.min(0.01, this.floor));
    const level = Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-7) + 72) / 60));

    const found = this.filled >= WINDOW / 2 && rms > Math.max(0.00012, this.floor * 1.6) ? this.pitch(near) : null;
    if (!found) {
      if (++this.quiet > 12) this.reset();
      return { midi: null, level, clarity: 0 };
    }
    this.quiet = 0;
    let midi = found.midi;
    // A new string starts fresh; the same string is steadied with a short median and a light average.
    if (this.recent.length && Math.abs(midi - this.recent[this.recent.length - 1]) > 0.7) this.recent = [];
    this.recent.push(midi);
    if (this.recent.length > 7) this.recent.shift();
    if (this.recent.length < 2) return { midi: this.last, level, clarity: found.clarity };
    const s = [...this.recent].sort((a, b) => a - b);
    midi = s[s.length >> 1];
    if (this.last != null && Math.abs(this.last - midi) < 0.7) midi = this.last + (midi - this.last) * 0.45;
    this.last = midi;
    return { midi, level, clarity: found.clarity };
  }

  private pitch(near: number[]): { midi: number; clarity: number } | null {
    const x = this.ring;
    const { sr } = this;
    const tMax = Math.min(WINDOW >> 1, Math.floor(sr / 27));
    const tMin = Math.max(2, Math.floor(sr / 1500));
    // Normalised autocorrelation (McLeod): 1 means the wave repeats perfectly at this lag.
    const n = new Float32Array(tMax + 2);
    // Autocorrelation by FFT: the same sums as multiplying the wave with itself at every lag, far cheaper.
    const { re, im } = this;
    re.fill(0);
    im.fill(0);
    re.set(x);
    fft(re, im);
    for (let k = 0; k < re.length; k++) {
      re[k] = (re[k] * re[k] + im[k] * im[k]) / re.length;
      im[k] = 0;
    }
    fft(re, im, true);
    let sq = 0;
    for (let i = 0; i < WINDOW; i++) sq += 2 * x[i] * x[i];
    if (sq < 1e-9) return null;
    for (let t = 1; t <= tMax + 1; t++) {
      sq -= x[t - 1] * x[t - 1] + x[WINDOW - t] * x[WINDOW - t];
      n[t] = sq > 0 ? (2 * re[t]) / sq : 0;
    }
    // One best peak per positive hump, ignoring the first hump around lag zero.
    const peaks: { t: number; v: number }[] = [];
    let t = 1;
    while (t < tMax && n[t] > 0) t++;
    let best: { t: number; v: number } | null = null;
    for (; t <= tMax; t++) {
      if (n[t] <= 0) {
        if (best) peaks.push(best);
        best = null;
      } else if (t >= tMin && n[t] >= n[t - 1] && n[t] >= n[t + 1] && (!best || n[t] > best.v)) best = { t, v: n[t] };
    }
    if (best) peaks.push(best);
    if (!peaks.length) return null;
    const top = Math.max(...peaks.map((p) => p.v));
    if (top < 0.6) return null;
    // The first peak nearly as good as the best is the period.
    let pick = peaks.find((p) => p.v >= top * 0.9)!;
    // Small speakers and mics lose the low fundamental, which reads an octave high. If the string we expect is
    // an octave (or an octave and a fifth) below and that lag also repeats well, trust the string.
    const midiOf = (lag: number) => 69 + 12 * Math.log2(sr / lag / this.a4);
    if (near.length) {
      const off = (lag: number) => Math.min(...near.map((m) => Math.abs(m - midiOf(lag))));
      if (off(pick.t) > 1.5) {
        const alt = peaks.filter((p) => p.v >= top * 0.86 && off(p.t) < 1.2).sort((a, b) => b.v - a.v)[0];
        if (alt) pick = alt;
      }
    }
    // Refine on a late multiple of the period: ten periods away, a tiny pitch error is ten times easier to see.
    const fine = (lag: number) => {
      const i = Math.round(lag);
      const a = n[i - 1], b = n[i], c = n[i + 1];
      const den = a - 2 * b + c;
      return den < 0 ? i + (0.5 * (a - c)) / den : i;
    };
    let period = fine(pick.t);
    for (let m = 2; m * period < tMax - 2; m++) {
      const guess = m * period;
      const w = Math.max(1, Math.min(3, Math.round(period * 0.12)));
      let bi = Math.round(guess);
      for (let j = Math.round(guess) - w; j <= Math.round(guess) + w; j++) if (n[j] > n[bi]) bi = j;
      if (n[bi] < pick.v * 0.93 || n[bi] < n[bi - 1] || n[bi] < n[bi + 1]) break;
      period = fine(bi) / m;
    }
    return { midi: midiOf(period), clarity: pick.v };
  }
}
