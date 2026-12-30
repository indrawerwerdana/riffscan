// Turns a microphone signal into played notes: when each one started and what pitch it was.
// Pure code (no browser APIs) so it can be tested in Node.
import { yin } from '../dsp/yin';

export const CHUNK = 512; // samples per chunk, at half the original rate
const WINDOW = 2048;
const SUB = 64;

/** Low-pass + drop every second sample. */
export class Halver {
  private static taps = (() => {
    const n = 23, mid = 11;
    const h = Array.from({ length: n }, (_, i) => {
      const d = i - mid;
      const s = d === 0 ? 0.46 : Math.sin(Math.PI * 0.46 * d) / (Math.PI * d);
      return s * (0.54 + 0.46 * Math.cos((Math.PI * d) / mid));
    });
    const sum = h.reduce((a, b) => a + b, 0);
    return h.map((v) => v / sum);
  })();
  private hist = new Float32Array(32);
  private w = 0;
  push(x: Float32Array, out: (v: number) => void) {
    const h = Halver.taps;
    for (let i = 0; i < x.length; i++) {
      this.hist[this.w & 31] = x[i];
      if (this.w & 1) {
        let s = 0;
        for (let k = 0; k < h.length; k++) s += h[k] * this.hist[(this.w - k) & 31];
        out(s);
      }
      this.w++;
    }
  }
}

export interface Reading {
  t: number; // time at the centre of the analysed window
  midi: number | null; // fractional
  level: number; // 0..1
}
export interface PlayedNote {
  t: number; // when the string was struck
  midi: number;
}

export class NoteListener {
  private ring = new Float32Array(WINDOW);
  private slow = 0.002; // running loudness, for spotting attacks
  private quietUntil = 0;
  private pending: { t: number; got: number[] } | null = null;
  private current: number | null = null; // note now sounding
  private drift: { midi: number; n: number; t: number } | null = null;
  /** Attack times only, for latency calibration. */
  onAttack?: (t: number) => void;

  constructor(private sr: number, private a4 = 440) {}

  /** `tEnd` is the clock time of the chunk's last sample. */
  push(x: Float32Array, tEnd: number): { reading: Reading; notes: PlayedNote[] } {
    const notes: PlayedNote[] = [];
    this.ring.copyWithin(0, x.length);
    this.ring.set(x, WINDOW - x.length);

    // Attacks: loudness jumps clearly above where it has been.
    let peak = 0;
    for (let i = 0; i + SUB <= x.length; i += SUB) {
      let e = 0;
      for (let k = 0; k < SUB; k++) e += x[i + k] * x[i + k];
      const rms = Math.sqrt(e / SUB);
      peak = Math.max(peak, rms);
      const t = tEnd - (x.length - i) / this.sr;
      if (rms > 0.012 && rms > this.slow * 1.8 && t > this.quietUntil) {
        this.quietUntil = t + 0.07;
        this.pending = { t, got: [] };
        this.onAttack?.(t);
      }
      // Rises quickly, falls slowly, so the wobble of a low note is not an attack.
      this.slow += (rms - this.slow) * (rms > this.slow ? 0.35 : 0.06);
    }

    const r = yin(this.ring, this.sr, 0.15);
    const ok = r && r.clarity > 0.8 && r.hz > 25 && r.hz < 1400;
    const midi = ok ? 69 + 12 * Math.log2(r.hz / this.a4) : null;
    const reading: Reading = { t: tEnd - WINDOW / 2 / this.sr, midi, level: Math.min(1, peak * 5) };

    if (this.pending) {
      const age = tEnd - this.pending.t;
      // Wait until most of the window holds the new note.
      if (midi != null && age > 0.055) {
        const g = this.pending.got;
        g.push(midi);
        const a = g[g.length - 1], b = g[g.length - 2];
        if (b != null && Math.abs(a - b) < 0.35) {
          notes.push({ t: this.pending.t, midi: (a + b) / 2 });
          this.current = (a + b) / 2;
          this.pending = null;
          this.drift = null;
        }
      }
      if (this.pending && age > 0.32) this.pending = null;
    } else if (midi != null) {
      // Hammer-ons and slides: a new steady pitch without a new attack.
      if (this.current != null && Math.abs(midi - this.current) > 0.8) {
        if (this.drift && Math.abs(this.drift.midi - midi) < 0.3) {
          if (++this.drift.n >= 3) {
            notes.push({ t: this.drift.t, midi });
            this.current = midi;
            this.drift = null;
          }
        } else this.drift = { midi, n: 1, t: reading.t };
      } else this.drift = null;
      if (this.current == null) this.current = midi;
    }
    return { reading, notes };
  }
}
