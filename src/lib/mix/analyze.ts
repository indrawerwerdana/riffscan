// Reads a recording the way a mix engineer would: loudness, peaks, tone balance, width and dynamics.
// Loudness follows ITU-R BS.1770-4 / EBU R128. Pure code so it runs in a worker and in Node tests.
import { fftPower } from './spectrum';

export const BANDS = Array.from({ length: 30 }, (_, i) => 25 * Math.pow(2, i / 3)); // 25 Hz … 20 kHz, third octaves

export interface TrackRead {
  lufs: number; // integrated loudness
  peak: number; // true peak, dBTP
  crest: number; // peak to average, dB
  width: number; // 0 = mono, 1 = very wide
  pan: number; // −1 left … 1 right
  corr: number; // −1 … 1
  bands: number[]; // dB per third octave, loudest = 0
  main: [number, number]; // Hz range that carries most of the energy
}
/** True when a separated track holds next to nothing, only leftovers from the other instruments. */
export const barelyThere = (all: Record<string, { lufs: number }>, name: string) => {
  const at = all[name]?.lufs ?? -Infinity;
  return at < -60 || at < Math.max(...Object.values(all).map((x) => x.lufs)) - 30;
};

export interface MixRead extends TrackRead {
  lra: number; // loudness range, LU
  shortMax: number; // loudest 3 seconds
  curve: number[]; // loudness every second (3 s window)
  clipped: number; // runs of flattened samples
  lowWidth: number; // width below 120 Hz
  tilt: number; // dB per octave between 100 Hz and 8 kHz
}

type Coef = [number, number, number, number, number];
function kCoefs(sr: number): [Coef, Coef] {
  // Analogue prototypes of the two K-weighting filters, so any sample rate works.
  let K = Math.tan((Math.PI * 1681.974450955533) / sr);
  const Vh = Math.pow(10, 3.999843853973347 / 20), Vb = Math.pow(Vh, 0.4996667741545416), Q = 0.7071752369554196;
  let a0 = 1 + K / Q + K * K;
  const shelf: Coef = [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  K = Math.tan((Math.PI * 38.13547087602444) / sr);
  const Q2 = 0.5003270373238773;
  a0 = 1 + K / Q2 + K * K;
  return [shelf, [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q2 + K * K) / a0]];
}

/** Mean square of each 100 ms step after K-weighting. */
function kSteps(x: Float32Array, sr: number): Float64Array {
  const [a, b] = kCoefs(sr);
  const step = Math.round(sr / 10);
  const out = new Float64Array(Math.floor(x.length / step));
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
  for (let s = 0, i = 0; s < out.length; s++) {
    let e = 0;
    for (const end = i + step; i < end; i++) {
      const v = x[i];
      const y = a[0] * v + a[1] * x1 + a[2] * x2 - a[3] * y1 - a[4] * y2;
      const z = b[0] * y + b[1] * y1 + b[2] * y2 - b[3] * z1 - b[4] * z2;
      x2 = x1; x1 = v; y2 = y1; y1 = y; z2 = z1; z1 = z;
      e += z * z;
    }
    out[s] = e / step;
  }
  return out;
}

const db = (p: number) => 10 * Math.log10(Math.max(p, 1e-12));
const lufsOf = (p: number) => -0.691 + db(p);
const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

function blocks(steps: Float64Array, len: number): number[] {
  const out: number[] = [];
  let s = 0;
  for (let i = 0; i < steps.length; i++) {
    s += steps[i];
    if (i >= len) s -= steps[i - len];
    if (i >= len - 1) out.push(Math.max(0, s / len));
  }
  return out;
}

export function integrated(steps: Float64Array): number {
  const b = blocks(steps, 4).filter((p) => lufsOf(p) > -70);
  if (!b.length) return -70;
  const gate = lufsOf(avg(b)) - 10;
  const g = b.filter((p) => lufsOf(p) > gate);
  return g.length ? lufsOf(avg(g)) : -70;
}

/** Highest level between samples, found by 4× interpolation near loud samples. */
export function truePeak(x: Float32Array): number {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m === 0) return 0;
  const N = 12;
  const taps = [0.25, 0.5, 0.75].map((f) => Array.from({ length: 2 * N }, (_, k) => {
    const d = k - N + 1 - f;
    return (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.5 + 0.5 * Math.cos((Math.PI * d) / N));
  }));
  let best = m;
  const near = m * 0.72;
  for (let i = N; i < x.length - N; i++) {
    if (Math.abs(x[i]) < near && Math.abs(x[i + 1]) < near) continue;
    for (const h of taps) {
      let s = 0;
      for (let k = 0; k < 2 * N; k++) s += h[k] * x[i - N + 1 + k];
      if (s > best) best = s;
      else if (-s > best) best = -s;
    }
  }
  return best;
}

export function readTrack(L: Float32Array, R: Float32Array, sr: number): TrackRead & { steps: Float64Array } {
  const n = L.length;
  const kl = kSteps(L, sr), kr = R === L ? kl : kSteps(R, sr);
  const steps = kl.map((v, i) => v + kr[i]);
  let ll = 0, rr = 0, lr = 0;
  for (let i = 0; i < n; i++) {
    ll += L[i] * L[i];
    rr += R[i] * R[i];
    lr += L[i] * R[i];
  }
  const peak = Math.max(truePeak(L), R === L ? 0 : truePeak(R));
  const mid = (ll + rr + 2 * lr) / 4, side = Math.max(0, (ll + rr - 2 * lr) / 4);
  const pow = fftPower(L, R, sr, BANDS);
  const top = Math.max(...pow, 1e-12);
  const bands = pow.map((p) => Math.max(-60, db(p / top)));
  const total = pow.reduce((s, v) => s + v, 0) || 1;
  const at = (share: number) => {
    let s = 0;
    for (let i = 0; i < pow.length; i++) if ((s += pow[i]) >= share * total) return BANDS[i];
    return BANDS[BANDS.length - 1];
  };
  return {
    steps,
    lufs: integrated(steps),
    peak: 20 * Math.log10(Math.max(peak, 1e-6)),
    crest: 20 * Math.log10(Math.max(peak, 1e-6)) - db((ll + rr) / (2 * n || 1)),
    width: Math.min(1, side / (mid + side || 1) * 2),
    pan: ll + rr > 0 ? (rr - ll) / (rr + ll) : 0,
    corr: ll * rr > 0 ? lr / Math.sqrt(ll * rr) : 1,
    bands,
    main: [at(0.15), at(0.85)],
  };
}

export function readMix(L: Float32Array, R: Float32Array, sr: number): MixRead {
  const { steps, ...t } = readTrack(L, R, sr);
  // Loudness range (EBU Tech 3342): 3 s windows, gated, 10th to 95th percentile.
  const st = blocks(steps, 30);
  const abs = st.filter((p) => lufsOf(p) > -70);
  const g = abs.length ? lufsOf(avg(abs)) - 20 : -70;
  const v = abs.map(lufsOf).filter((l) => l > g).sort((a, b) => a - b);
  const q = (p: number) => v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))] ?? -70;
  const curve: number[] = [];
  for (let i = 0; i < steps.length; i += 10) {
    const a = Math.max(0, i - 15), b = Math.min(steps.length, i + 15);
    let s = 0;
    for (let k = a; k < b; k++) s += steps[k];
    curve.push(Math.max(-60, lufsOf(s / (b - a || 1))));
  }
  // Flattened tops: three or more equal samples at the very top.
  let top = 0;
  for (let i = 0; i < L.length; i++) top = Math.max(top, Math.abs(L[i]), Math.abs(R[i]));
  let clipped = 0;
  for (const x of [L, R]) {
    let run = 0;
    for (let i = 0; i < x.length; i++) {
      if (top > 0.5 && Math.abs(x[i]) > top * 0.9995) run++;
      else {
        if (run >= 3) clipped++;
        run = 0;
      }
    }
  }
  // Width of the low end only.
  const a = 1 - Math.exp((-2 * Math.PI * 120) / sr);
  let l1 = 0, l2 = 0, r1 = 0, r2 = 0, m = 0, s = 0;
  for (let i = 0; i < L.length; i++) {
    l1 += a * (L[i] - l1); l2 += a * (l1 - l2);
    r1 += a * (R[i] - r1); r2 += a * (r1 - r2);
    m += (l2 + r2) ** 2;
    s += (l2 - r2) ** 2;
  }
  // Slope of the tone balance.
  let sx = 0, sy = 0, sxx = 0, sxy = 0, k = 0;
  BANDS.forEach((f, i) => {
    if (f < 100 || f > 8200) return;
    const x = Math.log2(f);
    sx += x; sy += t.bands[i]; sxx += x * x; sxy += x * t.bands[i]; k++;
  });
  return {
    ...t,
    lra: v.length > 1 ? q(0.95) - q(0.1) : 0,
    shortMax: st.length ? lufsOf(Math.max(...st)) : t.lufs,
    curve,
    clipped,
    lowWidth: Math.min(1, (s / (m + s || 1)) * 2),
    tilt: (k * sxy - sx * sy) / (k * sxx - sx * sx || 1),
  };
}

/** Third-octave shape of a typical released rock or pop master: full lows, then an even fall towards the highs. */
export const TARGET = BANDS.map((f) => (f < 60 ? -12 * Math.log2(60 / f) * 0.8 : f < 110 ? 0 : f < 5000 ? -2 * Math.log2(f / 110) : -2 * Math.log2(5000 / 110) - 4 * Math.log2(f / 5000)));

/** Mix bands minus target, lined up on the average between 80 Hz and 8 kHz. */
export function versusTarget(bands: number[]): number[] {
  const use = BANDS.map((f, i) => (f >= 80 && f <= 8000 ? i : -1)).filter((i) => i >= 0);
  const off = avg(use.map((i) => bands[i] - TARGET[i]));
  return bands.map((b, i) => b - TARGET[i] - off);
}
