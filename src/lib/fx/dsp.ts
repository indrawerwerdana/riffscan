// The pedals the browser has no good building block for. Plain functions, so they can be tested without audio.
export interface Core {
  /** Processes one block in place, left and right. */
  run(l: Float32Array, r: Float32Array): void;
  set(p: Record<string, number>): void;
}
const coef = (sec: number, sr: number) => 1 - Math.exp(-1 / (Math.max(0.0001, sec) * sr));

/** Feed-forward compressor with a soft knee. `sus` 0..1 lowers the threshold and adds make-up gain. */
export class Comp implements Core {
  private env = 0;
  private gain = 1;
  private thr = -30;
  private up = 1;
  private fast: number;
  private slow: number;
  constructor(private sr: number) {
    this.fast = coef(0.004, sr);
    this.slow = coef(0.16, sr);
    this.set({ sus: 0.5 });
  }
  set(p: Record<string, number>) {
    if (p.sus == null) return;
    this.thr = -14 - 30 * p.sus;
    this.up = Math.pow(10, ((-14 - this.thr) * 0.55) / 20);
  }
  run(l: Float32Array, r: Float32Array) {
    const k = coef(0.01, this.sr);
    for (let i = 0; i < l.length; i++) {
      const x = Math.max(Math.abs(l[i]), Math.abs(r[i]));
      this.env += (x > this.env ? k * 4 : k * 0.5) * (x - this.env);
      const over = 20 * Math.log10(this.env + 1e-6) - this.thr;
      // 5:1 above the threshold, easing in over 8 dB.
      const cut = over <= -4 ? 0 : over >= 4 ? over * 0.8 : ((over + 4) * (over + 4) * 0.8) / 16;
      const want = Math.pow(10, -cut / 20);
      this.gain += (want < this.gain ? this.fast : this.slow) * (want - this.gain);
      l[i] *= this.gain * this.up;
      r[i] *= this.gain * this.up;
    }
  }
}

/** Noise gate: opens in a millisecond, waits, then closes over `decay` seconds. */
export class Gate implements Core {
  private env = 0;
  private gain = 0;
  private open = false;
  private hold = 0;
  private thr = 0.01;
  private close = 0.001;
  private mute = false;
  constructor(private sr: number) {}
  set(p: Record<string, number>) {
    if (p.thr != null) this.thr = Math.pow(10, (-70 + 50 * p.thr) / 20);
    if (p.decay != null) this.close = coef(0.012 * Math.pow(40, p.decay), this.sr);
    if (p.mode != null) this.mute = p.mode > 0.5;
  }
  run(l: Float32Array, r: Float32Array) {
    const up = coef(0.0008, this.sr), fall = coef(0.015, this.sr);
    for (let i = 0; i < l.length; i++) {
      const x = Math.max(Math.abs(l[i]), Math.abs(r[i]));
      this.env = x > this.env ? x : this.env + fall * (x - this.env);
      if (this.env > this.thr) {
        this.open = true;
        this.hold = this.sr * 0.03;
      } else if (this.env < this.thr * 0.6 && --this.hold < 0) this.open = false; // lower closing point, so it doesn't chatter
      const open = this.open && !this.mute;
      this.gain += (open ? up : this.mute ? fall : this.close) * ((open ? 1 : 0) - this.gain);
      l[i] *= this.gain;
      r[i] *= this.gain;
    }
  }
}

/** Flanger: a moving delay under 10 ms with feedback. Browser delay nodes can't feed back this fast. */
export class Flanger implements Core {
  private buf = [new Float32Array(2048), new Float32Array(2048)];
  private w = 0;
  private ph = 0;
  private rate = 0.3;
  private depth = 0.6;
  private fb = 0.5;
  private d = 0.6;
  private f = 0.5;
  private hold = 0; // 1 stops the sweep halfway, so only the hollow tone is left
  private h = 0;
  constructor(private sr: number) {}
  set(p: Record<string, number>) {
    if (p.rate != null) this.rate = p.rate;
    if (p.depth != null) this.depth = p.depth;
    if (p.fb != null) this.fb = p.fb * 0.88;
    if (p.matrix != null) this.hold = p.matrix > 0.5 ? 1 : 0;
  }
  run(l: Float32Array, r: Float32Array) {
    const chans = [l, r];
    const slide = coef(0.03, this.sr);
    for (let i = 0; i < l.length; i++) {
      this.d += slide * (this.depth - this.d);
      this.f += slide * (this.fb - this.f);
      this.ph = (this.ph + this.rate / this.sr) % 1;
      this.h += slide * (this.hold - this.h);
      const tri = (1 - Math.abs(this.ph * 2 - 1)) * (1 - this.h) + 0.5 * this.h; // 0..1..0
      const back = this.sr * 0.0006 * Math.pow(1 + 13 * this.d, tri); // sweeps evenly by ear, 0.6 ms up to 8.4 ms
      const at = this.w - back, j = Math.floor(at), t = at - j;
      for (let c = 0; c < 2; c++) {
        const b = this.buf[c];
        const wet = b[j & 2047] * (1 - t) + b[(j + 1) & 2047] * t;
        const x = chans[c][i];
        b[this.w & 2047] = x + wet * this.f;
        chans[c][i] = (x + wet) * 0.7;
      }
      this.w++;
    }
  }
}
export const CORES = { comp: Comp, gate: Gate, flanger: Flanger };
export type CoreKind = keyof typeof CORES;
