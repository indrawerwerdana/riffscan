// Real-time stereo pitch shifter: phase vocoder with identity phase locking + windowed-sinc resampling.
// Pitch changes, duration does not. Delay is constant (`latency`) for every ratio, so other
// buses (drums, metronome, the on-screen cursor) can be lined up with it exactly.
//
// Kept free of browser APIs so scripts/test-v3.ts can measure it in Node.

const N = 4096;
const HOP = N / 4;
const RING = N * 8; // power of two
const MASK = RING - 1;
const TAPS = 24;
const PHASES = 256;
export const MAX_SHIFT = 6; // semitones, each way
/** Worst case of N/2·(1 + 1/ratio) for −6 semitones, plus one render block. Multiple of 128. */
export const PITCH_LATENCY = 5248;

export const semitonesToRatio = (n: number) => Math.pow(2, n / 12);

interface Segment {
  x: number; // input-time centre of the frame
  u: number; // stretched-time centre of the frame
  ratio: number;
}

export class PitchShifter {
  readonly latency = PITCH_LATENCY;
  private ratio = 1;
  private inL = new Float32Array(RING);
  private inR = new Float32Array(RING);
  private outL = new Float32Array(RING);
  private outR = new Float32Array(RING);
  private norm = new Float32Array(RING);
  private re = new Float64Array(N);
  private im = new Float64Array(N);
  private cos = new Float64Array(N / 2);
  private sin = new Float64Array(N / 2);
  private rev = new Uint32Array(N);
  private win = new Float64Array(N);
  private mag = new Float64Array(N / 2 + 1);
  private lastMag = new Float64Array(N / 2 + 1);
  private phL = new Float64Array(N / 2 + 1);
  private phR = new Float64Array(N / 2 + 1);
  private rot = new Float64Array(N / 2 + 1);
  private rotNext = new Float64Array(N / 2 + 1);
  private sinc = new Float32Array((PHASES + 1) * TAPS);
  private sincRatio = 0;
  private t = 0; // input samples received
  private a = 0; // next frame's analysis start (fractional)
  private lastA = 0; // previous frame's integer start
  private s = 0; // next frame's synthesis start (integer)
  private lastHs = 0;
  private first = true;
  private cleared = 0; // output ring is zeroed up to here
  private segs: Segment[] = [];

  constructor(ratio = 1) {
    for (let i = 0; i < N / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / N);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / N);
    }
    const bits = Math.log2(N);
    for (let i = 0; i < N; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r = (r << 1) | ((i >> b) & 1);
      this.rev[i] = r;
      this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    }
    this.cleared = RING;
    this.setRatio(ratio);
  }

  setRatio(r: number) {
    const lim = semitonesToRatio(MAX_SHIFT) + 1e-6;
    this.ratio = Math.max(1 / lim, Math.min(lim, r));
  }

  /** Low-pass at the new Nyquist when shifting up, so nothing folds back as a whistle. */
  private buildSinc(ratio: number) {
    this.sincRatio = ratio;
    const fc = Math.min(1, 1 / ratio) * 0.94;
    const half = TAPS / 2;
    for (let p = 0; p <= PHASES; p++) {
      const frac = p / PHASES;
      let sum = 0;
      for (let i = 0; i < TAPS; i++) {
        const d = i - half + 1 - frac;
        const x = Math.PI * d * fc;
        const w = Math.abs(d) >= half ? 0 : 0.42 + 0.5 * Math.cos((Math.PI * d) / half) + 0.08 * Math.cos((2 * Math.PI * d) / half);
        const v = (Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x) * w;
        this.sinc[p * TAPS + i] = v;
        sum += v;
      }
      for (let i = 0; i < TAPS; i++) this.sinc[p * TAPS + i] /= sum;
    }
  }

  private fft(inverse: boolean) {
    const { re, im, cos, sin } = this;
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1;
      const step = N / size;
      for (let i = 0; i < N; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const p = i + j;
          const q = p + half;
          const c = cos[k];
          const s = inverse ? -sin[k] : sin[k];
          const tr = re[q] * c - im[q] * s;
          const ti = re[q] * s + im[q] * c;
          re[q] = re[p] - tr;
          im[q] = im[p] - ti;
          re[p] += tr;
          im[p] += ti;
        }
      }
    }
  }

  private frame() {
    const { re, im, rev, win, mag, lastMag, phL, phR, rot, rotNext } = this;
    const a = Math.round(this.a);
    // Left and right share one complex FFT (left = real part, right = imaginary part).
    for (let i = 0; i < N; i++) {
      const w = win[i];
      const idx = (a + i) & MASK;
      const neg = a + i < 0;
      re[rev[i]] = neg ? 0 : this.inL[idx] * w;
      im[rev[i]] = neg ? 0 : this.inR[idx] * w;
    }
    this.fft(false);

    const H = N / 2;
    const ha = a - this.lastA;
    const hs = this.lastHs;
    let flux = 0, high = 1e-9, all = 1e-9;
    const nl = this.rotTmpL, nr = this.rotTmpR, ml = this.magL, mr = this.magR;
    for (let k = 0; k <= H; k++) {
      const m = k === 0 ? 0 : N - k;
      const lr = (re[k] + re[m]) / 2, li = (im[k] - im[m]) / 2;
      const rr = (im[k] + im[m]) / 2, ri = (re[m] - re[k]) / 2;
      ml[k] = lr * lr + li * li;
      mr[k] = rr * rr + ri * ri;
      nl[k] = Math.atan2(li, lr);
      nr[k] = Math.atan2(ri, rr);
      const v = Math.sqrt(ml[k] + mr[k]);
      mag[k] = v;
      all += v;
      if (k > 60) {
        high += v;
        if (v > lastMag[k]) flux += v - lastMag[k];
      }
    }
    // A sharp attack: restart from the true phases so drums and plucks stay crisp.
    // The second test ignores passages where the high bins hold nothing but leakage.
    const attack = flux / high > 0.55 && high / all > 0.05;

    if (this.first || attack || this.ratio === 1) {
      rotNext.fill(0);
    } else {
      // Each spectral peak drags its neighbourhood along with one shared rotation.
      let start = 0;
      let prevPeak = -1;
      const paint = (peak: number, from: number, to: number) => {
        const useL = ml[peak] >= mr[peak];
        const dphi = useL ? nl[peak] - phL[peak] : nr[peak] - phR[peak];
        const w0 = (2 * Math.PI * peak) / N;
        let dev = dphi - w0 * ha;
        dev -= 2 * Math.PI * Math.round(dev / (2 * Math.PI));
        const omega = w0 + dev / ha;
        const r = rot[peak] + (hs - ha) * omega;
        const wrapped = r - 2 * Math.PI * Math.round(r / (2 * Math.PI));
        for (let k = from; k < to; k++) rotNext[k] = wrapped;
      };
      for (let k = 2; k <= H - 2; k++) {
        const v = mag[k];
        if (v > mag[k - 1] && v > mag[k - 2] && v >= mag[k + 1] && v >= mag[k + 2]) {
          if (prevPeak >= 0) {
            // Border at the quietest bin between two peaks.
            let lo = prevPeak, best = Infinity;
            for (let q = prevPeak + 1; q < k; q++) if (mag[q] < best) { best = mag[q]; lo = q; }
            paint(prevPeak, start, lo);
            start = lo;
          }
          prevPeak = k;
        }
      }
      if (prevPeak >= 0) paint(prevPeak, start, H + 1);
      else rotNext.fill(0);
    }
    for (let k = 0; k <= H; k++) {
      phL[k] = nl[k];
      phR[k] = nr[k];
      lastMag[k] = mag[k];
      rot[k] = rotNext[k];
    }

    // Rotate both halves of the packed spectrum, then invert (bit-reversed copy first).
    const tr = this.tmpRe, ti = this.tmpIm;
    for (let k = 0; k <= H; k++) {
      const edge = k === 0 || k === H;
      const c = edge ? 1 : Math.cos(rot[k]);
      const s = edge ? 0 : Math.sin(rot[k]);
      tr[k] = re[k] * c - im[k] * s;
      ti[k] = re[k] * s + im[k] * c;
      if (!edge) {
        const m = N - k;
        tr[m] = re[m] * c + im[m] * s;
        ti[m] = im[m] * c - re[m] * s;
      }
    }
    for (let i = 0; i < N; i++) {
      re[rev[i]] = tr[i];
      im[rev[i]] = ti[i];
    }
    this.fft(true);

    const s0 = this.s;
    while (this.cleared < s0 + N) {
      const i = this.cleared & MASK;
      this.outL[i] = this.outR[i] = this.norm[i] = 0;
      this.cleared++;
    }
    for (let i = 0; i < N; i++) {
      const o = (s0 + i) & MASK;
      const w = win[i];
      this.outL[o] += (re[i] / N) * w;
      this.outR[o] += (im[i] / N) * w;
      this.norm[o] += w * w;
    }
    this.segs.push({ x: this.a + N / 2, u: s0 + N / 2, ratio: this.ratio });

    // Next frame: neither hop may exceed N/4.
    const hsNext = this.ratio >= 1 ? HOP : Math.round(HOP * this.ratio);
    this.lastA = a;
    this.lastHs = hsNext;
    this.a += hsNext / this.ratio;
    this.s += hsNext;
    this.first = false;
  }

  private rotTmpL = new Float64Array(N / 2 + 1);
  private rotTmpR = new Float64Array(N / 2 + 1);
  private magL = new Float64Array(N / 2 + 1);
  private magR = new Float64Array(N / 2 + 1);
  private tmpRe = new Float64Array(N);
  private tmpIm = new Float64Array(N);

  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array) {
    const n = inL.length;
    for (let i = 0; i < n; i++) {
      const k = (this.t + i) & MASK;
      this.inL[k] = inL[i];
      this.inR[k] = inR[i];
    }
    const t0 = this.t;
    this.t += n;
    while (Math.round(this.a) + N <= this.t) this.frame();

    const segs = this.segs;
    for (let i = 0; i < n; i++) {
      const x = t0 + i - this.latency;
      while (segs.length > 1 && segs[1].x <= x) segs.shift();
      const g = segs[0];
      if (!g || x < g.x - N / 2) {
        outL[i] = outR[i] = 0;
        continue;
      }
      if (g.ratio !== this.sincRatio) this.buildSinc(g.ratio);
      const u = g.u + (x - g.x) * g.ratio;
      const base = Math.floor(u);
      const phase = Math.round((u - base) * PHASES) * TAPS;
      let l = 0, r = 0;
      for (let k = 0; k < TAPS; k++) {
        const pos = base + k - TAPS / 2 + 1;
        if (pos < 0) continue;
        const o = pos & MASK;
        const c = this.sinc[phase + k] / Math.max(0.1, this.norm[o]);
        l += this.outL[o] * c;
        r += this.outR[o] * c;
      }
      outL[i] = l;
      outR[i] = r;
    }
  }
}
