// Listens to a guitar part and estimates which effects are on it: drive, echo, room and movement.
// These are estimates from sound alone, so every reading carries how sure it is.
import { fft } from '../mix/spectrum';

export type Sure = 'likely' | 'possible';
export interface ToneRead {
  drive: number; // 0 clean … 1 fuzz
  sections: (number | null)[]; // drive in each song section; null when the guitar rests
  bright: number; // Hz, centre of the tone
  squash: number; // 0..1, how even the picking is
  width: number; // 0 mono … 1 wide
  delay: { ms: number; level: number; sure: Sure } | null;
  reverb: { seconds: number; sure: Sure } | null;
  move: { kind: 'tremolo' | 'chorus'; rate: number; depth: number; sure: Sure } | null;
  active: number; // share of the song where it plays
}

const FR = 1024; // analysis hop at ~22 kHz

function halve(x: Float32Array): Float32Array {
  // Short symmetric low-pass, then drop every second sample.
  const h = [-0.0315, 0, 0.2816, 0.4998, 0.2816, 0, -0.0315];
  const out = new Float32Array(x.length >> 1);
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let k = -3; k <= 3; k++) s += h[k + 3] * (x[2 * i + k] ?? 0);
    out[i] = s;
  }
  return out;
}

const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

export function readTone(L: Float32Array, R: Float32Array, srIn: number, beat: number, sections: { start: number; end: number }[]): ToneRead {
  let l = L, r = R, sr = srIn;
  while (sr > 30000) {
    r = R === L ? halve(l) : halve(r);
    l = R === L ? r : halve(l);
    sr /= 2;
  }
  const n = l.length;
  const m = new Float32Array(n);
  let mm = 0, ss = 0;
  for (let i = 0; i < n; i++) {
    m[i] = (l[i] + r[i]) / 2;
    const s = (l[i] - r[i]) / 2;
    mm += m[i] * m[i];
    ss += s * s;
  }
  const width = clamp((ss / (mm + ss || 1)) * 2);

  // ---------- Frame features ----------
  const N = 2048;
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const re = new Float64Array(N), im = new Float64Array(N);
  const F = Math.max(0, Math.floor((n - N) / FR));
  const rms = new Float32Array(F);
  for (let f = 0; f < F; f++) {
    let e = 0;
    for (let i = 0; i < N; i++) e += m[f * FR + i] ** 2;
    rms[f] = Math.sqrt(e / N);
  }
  const loud = [...rms].sort((a, b) => a - b)[Math.floor(F * 0.95)] || 0;
  const on = (f: number) => loud > 1e-4 && rms[f] > loud * 0.1;
  const drive = new Float32Array(F).fill(-1);
  const cents: number[] = [];
  const hz = sr / N;
  const band = (a: number, b: number) => [Math.max(1, Math.round(a / hz)), Math.min(N / 2 - 1, Math.round(b / hz))];
  const [lo0, lo1] = band(80, 900), [hi0, hi1] = band(1500, 5000);
  for (let f = 0; f < F; f++) {
    if (!on(f)) continue;
    let pk = 0;
    for (let i = 0; i < N; i++) {
      const v = m[f * FR + i];
      pk = Math.max(pk, Math.abs(v));
      re[i] = v * win[i];
      im[i] = 0;
    }
    fft(re, im);
    let low = 0, high = 0, logs = 0, cs = 0, tot = 0;
    for (let k = 1; k < N / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      if (k >= lo0 && k <= lo1) low += p;
      if (k >= hi0 && k <= hi1) {
        high += p;
        logs += Math.log(p + 1e-12);
      }
      cs += k * hz * p;
      tot += p;
    }
    const flat = Math.exp(logs / (hi1 - hi0 + 1)) / (high / (hi1 - hi0 + 1) + 1e-12);
    const crest = 20 * Math.log10(pk / (rms[f] + 1e-9));
    const lift = 10 * Math.log10((high + 1e-12) / (low + 1e-12)); // energy in the bite range against the body
    // Clipping flattens peaks (low crest) and fills the space between harmonics with new ones.
    const z = DRIVE.w0 + DRIVE.crest * crest + DRIVE.lift * lift + DRIVE.flat * Math.log10(flat + 1e-6);
    drive[f] = clamp(z);
    cents.push(cs / (tot || 1));
  }
  const all = [...drive].filter((v) => v >= 0);
  const inRange = (a: number, b: number) => {
    const v = [...drive.slice(Math.floor((a * sr) / FR), Math.ceil((b * sr) / FR))].filter((x) => x >= 0);
    return v.length >= 8 ? med(v) : null;
  };

  return {
    drive: med(all),
    sections: sections.map((s) => inRange(s.start, s.end)),
    bright: med(cents),
    squash: squash(rms, on),
    width,
    delay: findEcho(m, sr, beat),
    reverb: findRoom(m, sr),
    move: findMovement(m, l, r, sr, beat, width),
    active: F ? all.length / F : 0,
  };
}

// Fitted on plucked-string parts sent through known amounts of clipping (see scripts/test-studio.ts).
export const DRIVE = { w0: 1.052, crest: -0.0756, lift: -0.0017, flat: 0.0379 };

function squash(rms: Float32Array, on: (f: number) => boolean): number {
  // How far notes fall after the pick: compressed parts barely drop.
  const drops: number[] = [];
  for (let f = 2; f + 8 < rms.length; f++) {
    if (!on(f) || rms[f] < rms[f - 1] * 1.25 || rms[f] < rms[f + 1] * 0.98) continue;
    let end = f + 1;
    while (end < f + 8 && rms[end + 1] <= rms[end] * 1.02) end++;
    if (end - f >= 4) drops.push((20 * Math.log10(rms[f] / (rms[end] + 1e-6))) / (end - f));
  }
  return drops.length > 4 ? clamp(1 - med(drops) / 1.6) : 0.4;
}

/** Echoes are exact copies of the wave, so they leave a sharp spike in the averaged cepstrum. */
function findEcho(m: Float32Array, sr: number, beat: number): ToneRead['delay'] {
  const N = 1 << 17; // about 6 s
  if (m.length < N) return null;
  const acc = new Float64Array(N);
  const re = new Float64Array(N), im = new Float64Array(N);
  const hop = Math.max(N >> 1, Math.floor((m.length - N) / 14));
  let segs = 0;
  for (let s = 0; s + N <= m.length; s += hop) {
    let e = 0;
    for (let i = 0; i < N; i++) {
      // Difference first: evens out the spectrum so high detail counts.
      re[i] = (m[s + i] - (m[s + i - 1] ?? 0)) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      im[i] = 0;
      e += re[i] * re[i];
    }
    if (e < 1e-4) continue;
    fft(re, im);
    const top = Math.round((5500 / sr) * N), low = Math.round((120 / sr) * N);
    let mean = 0;
    for (let k = 0; k < N; k++) {
      const kk = k <= N / 2 ? k : N - k;
      const p = re[k] * re[k] + im[k] * im[k];
      const v = kk >= low && kk <= top ? Math.log(p + 1e-9) : 0;
      re[k] = v;
      im[k] = 0;
      mean += v;
    }
    const cnt = 2 * (top - low + 1);
    mean /= cnt;
    for (let k = 0; k < N; k++) {
      const kk = k <= N / 2 ? k : N - k;
      if (kk >= low && kk <= top) re[k] -= mean;
    }
    fft(re, im, true);
    for (let k = 0; k < N / 2; k++) acc[k] += re[k] / cnt;
    segs++;
  }
  if (!segs) return null;
  for (let k = 0; k < N / 2; k++) acc[k] /= segs;
  const a = Math.round(0.075 * sr), b = Math.round(1.1 * sr);
  const val = (k: number) => acc[k] + 0.5 * (acc[k - 1] + acc[k + 1]);
  // Judge each spike against its own neighbourhood: held notes leave broad ripples, an echo leaves one sharp line.
  const pre = new Float64Array(N / 2 + 1);
  for (let k = 0; k < N / 2; k++) pre[k + 1] = pre[k] + acc[k] * acc[k];
  const far = Math.round(0.02 * sr), gap = Math.round(0.0012 * sr);
  const score = (k: number) => {
    const lo = Math.max(1, k - far), hi = Math.min(N / 2 - 1, k + far);
    const e = pre[hi] - pre[lo] - (pre[k + gap] - pre[k - gap]);
    return val(k) / (Math.sqrt(e / (hi - lo - 2 * gap)) * 1.22 + 1e-12);
  };
  let best = a, z = 0;
  for (let k = a; k < b; k++) {
    if (acc[k] < acc[k - 1] || acc[k] < acc[k + 1]) continue;
    const q = score(k);
    if (q > z) {
      z = q;
      best = k;
    }
  }
  if (z < 25) return null; // known echoes score 65 and up, dry parts 12 and below
  // Repeats: the second echo sits at twice the time.
  const ms = (best / sr) * 1000;
  // A loop or a very steady player also repeats, but on whole beats.
  const beats = beat > 0 ? best / sr / beat : 0.33;
  const onBeat = beats > 0.9 && Math.abs(beats - Math.round(beats)) < 0.012;
  return { ms: Math.round(ms), level: clamp(val(best) * 1.1, 0.1, 0.9), sure: z > 45 && !onBeat ? 'likely' : 'possible' };
}

/** After a note stops, a dry guitar's high end is gone at once; a room keeps it falling slowly. */
function findRoom(m: Float32Array, sr: number): ToneRead['reverb'] {
  const H = Math.round(sr * 0.01);
  const k1 = 1 - Math.exp((-2 * Math.PI * 1800) / sr);
  let a = 0, b = 0;
  const env = new Float32Array(Math.floor(m.length / H));
  for (let f = 0, i = 0; f < env.length; f++) {
    let e = 0;
    for (let j = 0; j < H; j++, i++) {
      a += k1 * (m[i] - a);
      const x = m[i] - a;
      b += k1 * (x - b);
      const y = x - b;
      e += y * y;
    }
    env[f] = 10 * Math.log10(e / H + 1e-12);
  }
  const top = [...env].sort((x, y) => x - y)[Math.floor(env.length * 0.95)] ?? -120;
  const times: number[] = [];
  for (let f = 3; f + 12 < env.length; f++) {
    // Start of a fall: well above the floor and about to drop for at least 120 ms.
    if (env[f] < top - 24 || env[f] < env[f - 1]) continue;
    let e = f, up = 0;
    while (e + 1 < env.length && e - f < 90 && up < 2) {
      up = env[e + 1] > env[e] + 1.2 ? up + 1 : 0;
      if (env[e + 1] > env[f]) break;
      e++;
    }
    if (e - f < 14 || env[f] - env[e] < 12) continue;
    // Slope of the later part, where the room is all that is left.
    const s = f + Math.floor((e - f) * 0.45);
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    const c = e - s + 1;
    for (let i = s; i <= e; i++) {
      sx += i; sy += env[i]; sxx += i * i; sxy += i * env[i];
    }
    const slope = (c * sxy - sx * sy) / (c * sxx - sx * sx);
    if (slope < -0.05) times.push(-60 / (slope * 100));
    f = e;
  }
  if (times.length < 4) return null;
  const t = med(times);
  return t > 0.9 ? { seconds: Math.round(Math.min(6, t) * 10) / 10, sure: t > 1.5 ? 'likely' : 'possible' } : null;
}

function findMovement(m: Float32Array, l: Float32Array, r: Float32Array, sr: number, beat: number, width: number): ToneRead['move'] {
  // Tremolo: the loudness itself swings like a sine, 2 to 10 times a second.
  const H = Math.round(sr / 100);
  const n = Math.floor(m.length / H);
  const env = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    let e = 0;
    for (let j = 0; j < H; j++) e += m[f * H + j] ** 2;
    env[f] = Math.log(Math.sqrt(e / H) + 1e-4);
  }
  const N = 1024;
  const acc = new Float64Array(N / 2);
  let segs = 0;
  for (let s = 0; s + N <= n; s += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    let mean = 0;
    for (let i = 0; i < N; i++) mean += env[s + i] / N;
    if (mean < -7) continue;
    for (let i = 0; i < N; i++) re[i] = (env[s + i] - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    for (let k = 0; k < N / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    segs++;
  }
  if (segs) {
    const hz = 100 / N;
    let best = 0, tot = 0;
    const a = Math.round(2.2 / hz), b = Math.round(10 / hz);
    for (let k = a; k < b; k++) {
      tot += acc[k];
      if (!best || acc[k] > acc[best]) best = k;
    }
    let near = 0;
    for (let k = best - 2; k <= best + 2; k++) near += acc[k];
    const rate = best * hz;
    const depth = clamp(Math.sqrt((near / segs) * 2) / (N * 0.306) * 1.0);
    // Strumming also pulses, but on the beat grid.
    const step = beat > 0 ? rate * (beat / 4) : 0;
    const grid = [0.25, 0.5, 0.75, 1].some((g) => Math.abs(step - g) < 0.02);
    const share = near / (tot || 1);
    // A steady wobble is one narrow line; picking and strumming smear over many rates.
    let side = 0, cnt = 0;
    for (let k = Math.max(2, best - 16); k <= best + 16; k++) if (Math.abs(k - best) > 3) {
      side += acc[k];
      cnt++;
    }
    const line = near / 5 / (side / cnt + 1e-12);
    if (line > 5 && share > 0.25 && depth > 0.12 && !grid) return { kind: 'tremolo', rate: Math.round(rate * 10) / 10, depth, sure: line > 8 ? 'likely' : 'possible' };
  }
  // Chorus: both sides carry the same part, but slightly out of step all the time.
  if (width > 0.12) {
    let lr = 0, ll = 0, rr = 0;
    for (let i = 0; i < l.length; i++) {
      lr += l[i] * r[i];
      ll += l[i] * l[i];
      rr += r[i] * r[i];
    }
    const c = lr / Math.sqrt(ll * rr || 1);
    if (c > 0.15 && c < 0.88) return { kind: 'chorus', rate: 0.8, depth: clamp(width), sure: 'possible' };
  }
  return null;
}
