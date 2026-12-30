// Short dry guitar parts, played by a plucked-string model, so pedals can be tried without a guitar.
export type RiffId = 'arpeggio' | 'chords' | 'riff';
export const RIFFS: { id: RiffId; name: string }[] = [
  { id: 'arpeggio', name: 'Clean picking' },
  { id: 'chords', name: 'Open chords' },
  { id: 'riff', name: 'Low riff' },
];

/** Adds one plucked string to `out` (Karplus-Strong with a tuned delay and a pick position). */
export function pluck(out: Float32Array, sr: number, t: number, midi: number, dur: number, amp = 0.5, seed = 1) {
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const period = sr / f - 0.5; // the averaging filter adds half a sample
  const N = Math.floor(period);
  const frac = period - N;
  const buf = new Float32Array(N + 1);
  let r = (seed * 9301 + 49297) % 233280;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280) * 2 - 1;
  let lp = 0;
  const raw = Float32Array.from({ length: N + 1 }, () => (lp += 0.55 * (rnd() - lp)));
  const mean = raw.reduce((s, v) => s + v, 0) / raw.length;
  const pick = Math.max(1, Math.round(N * 0.17));
  for (let i = 0; i <= N; i++) buf[i] = raw[i] - mean - (raw[(i + N + 1 - pick) % (N + 1)] - mean) * 0.9;
  const loss = Math.pow(0.001, 1 / (f * (midi < 50 ? 7 : midi < 62 ? 5 : 3.5)));
  const start = Math.round(t * sr), len = Math.min(out.length - start, Math.round((dur + 0.08) * sr));
  const hold = Math.round(dur * sr);
  let p = 0, prev = 0, ap = 0, apx = 0;
  for (let i = 0; i < len; i++) {
    const x = buf[p];
    const y = loss * 0.5 * (x + prev);
    prev = x;
    // First-order allpass for the fractional part of the delay.
    const c = (1 - frac) / (1 + frac);
    const z = c * y + apx - c * ap;
    apx = y;
    ap = z;
    buf[p] = z;
    p = (p + 1) % N;
    const release = i > hold ? Math.exp((-(i - hold) / sr) * 60) : 1;
    out[start + i] += x * amp * release;
  }
}

/** Two or four bars at a fixed tempo; loops cleanly. */
export function renderRiff(id: RiffId, sr: number): Float32Array<ArrayBuffer> {
  const bpm = id === 'riff' ? 112 : id === 'chords' ? 92 : 84;
  const beat = 60 / bpm;
  const out = new Float32Array(Math.round(beat * 16 * sr));
  let n = 1;
  if (id === 'arpeggio') {
    const shapes = [[45, 52, 57, 60, 64, 60, 57, 52], [41, 53, 57, 60, 65, 60, 57, 53], [48, 55, 60, 64, 67, 64, 60, 55], [43, 50, 55, 59, 67, 59, 55, 50]];
    shapes.forEach((s, b) => s.forEach((m, i) => pluck(out, sr, (b * 4 + i / 2) * beat, m, beat * 1.4, i ? 0.42 : 0.55, n++)));
  } else if (id === 'chords') {
    const shapes = [[40, 47, 52, 55, 59, 64], [43, 47, 50, 55, 59, 67], [50, 57, 62, 66], [45, 52, 57, 61, 64]];
    const hits = [0, 1.5, 2, 3, 3.5];
    shapes.forEach((s, b) => hits.forEach((h, k) => {
      const order = k % 2 ? [...s].reverse().slice(0, 4) : s;
      const next = hits[k + 1] ?? 4;
      order.forEach((m, i) => pluck(out, sr, (b * 4 + h) * beat + i * 0.012, m, (next - h) * beat, (k ? 0.24 : 0.32), n++));
    }));
  } else {
    const line: [number, number, number][] = [[40, 0, 0.5], [40, 0.5, 0.5], [43, 1, 0.5], [45, 1.5, 1], [40, 2.5, 0.5], [46, 3, 0.5], [45, 3.5, 0.5]];
    for (let b = 0; b < 4; b++) line.forEach(([m, t, d]) => {
      const up = b === 3 ? 3 : 0;
      pluck(out, sr, (b * 4 + t) * beat, m + up, d * beat * 0.92, 0.5, n++);
      pluck(out, sr, (b * 4 + t) * beat + 0.004, m + up + 7, d * beat * 0.92, 0.36, n++);
    });
  }
  let m = 0;
  for (const v of out) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= 0.5 / (m || 1);
  return out;
}
