// Checks the tuner, the mix and tone readings, the pedals and the gear list against known answers.
import { TunerEar } from '../src/lib/dsp/ear';
import { parseGear } from '../src/lib/ai/gear';
import { Comp, Flanger, Gate, type Core } from '../src/lib/fx/dsp';
import { makePedal, ORDER, orderNotes, PEDALS } from '../src/lib/fx/pedals';
import { RIGS } from '../src/lib/fx/presets';
import { pluck } from '../src/lib/fx/riffs';
import { deals } from '../src/lib/gear/shop';
import { readMix, readTrack, versusTarget } from '../src/lib/mix/analyze';
import { readTone } from '../src/lib/tone/analyze';

// `node test-studio.mjs tuner|mix|tone` runs one group.
// Without a name, every group runs in its own process at the same time.
const GROUPS = ['tuner', 'mix', 'drive', 'echo', 'space', 'pedals'];
const only = process.argv.find((a) => GROUPS.includes(a)) ?? (process.argv.includes('--fit') ? 'fit' : undefined);
if (!only) {
  const { spawn } = await import('node:child_process');
  const codes = await Promise.all(GROUPS.map((g) => new Promise<number>((done) => {
    const c = spawn(process.execPath, [process.argv[1], g]);
    let text = '';
    c.stdout.on('data', (d) => (text += d));
    c.stderr.on('data', (d) => (text += d));
    c.on('close', (code) => {
      console.log(text.trimEnd());
      done(code ?? 1);
    });
  })));
  process.exitCode = codes.some(Boolean) ? 1 : 0; // process.exit() can freeze Node while it is still tidying up
}
const run = (g: string) => only === g;
let bad = 0;
const ok = (name: string, pass: boolean, got: string) => {
  if (!pass) bad++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} — ${got}`);
};
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

// ---------- Tuner ----------
const SR = 24000;
/** A string with a chosen amount of fundamental, real-world stiffness, noise and hum. */
function string(midi: number, o: { amp?: number; fund?: number; noise?: number; hum?: number; stiff?: number; dur?: number } = {}) {
  const { amp = 0.1, fund = 1, noise = 0, hum = 0, stiff = 0.00004, dur = 1.6 } = o;
  const f = 440 * 2 ** ((midi - 69) / 12);
  const x = new Float32Array(SR * dur);
  for (let h = 1; h <= 14 && h * f < SR * 0.45; h++) {
    const a = (h === 1 ? fund : 1) * h ** -0.9 * Math.abs(Math.sin(Math.PI * h * 0.19));
    const fh = h * f * Math.sqrt(1 + stiff * h * h);
    for (let i = 0; i < x.length; i++) x[i] += amp * a * Math.exp((-i / SR) * (0.7 + 0.25 * h)) * Math.sin((2 * Math.PI * fh * i) / SR + h);
  }
  for (let i = 0; i < x.length; i++) x[i] += noise * rnd() + hum * Math.sin((2 * Math.PI * 50 * i) / SR);
  return x;
}
function listen(x: Float32Array, near: number[] = [], ear = new TunerEar(SR)) {
  let last: number | null = null, first = -1;
  for (let i = 0; i + 1024 <= x.length; i += 1024) {
    const h = ear.push(x.subarray(i, i + 1024), near);
    if (h.midi != null) {
      last = h.midi;
      if (first < 0) first = (i + 1024) / SR;
    }
  }
  return { midi: last, first };
}
const GTR = [40, 45, 50, 55, 59, 64], BASS = [23, 28, 33, 38, 43], UKE = [67, 60, 64, 69];
const sets: [string, number[]][] = [['guitar', GTR], ['5-string bass', BASS], ['ukulele', UKE], ['violin', [55, 62, 69, 76]]];
if (run('tuner')) for (const [name, set] of sets) {
  let worst = 0, slow = 0;
  for (const m of set) for (const off of [-0.31, -0.04, 0, 0.12, 0.38]) {
    const r = listen(string(m + off, { stiff: 0 }), set);
    worst = Math.max(worst, r.midi == null ? 99 : Math.abs(r.midi - m - off) * 100);
    slow = Math.max(slow, r.first);
  }
  ok(`tuner: ${name}, flat and sharp`, worst < 1.5 && slow < 0.35, `worst ${worst.toFixed(2)} cents, first reading ${(slow * 1000).toFixed(0)} ms`);
}
if (run('tuner')) {
  const r = GTR.map((m) => listen(string(m, { amp: 0.0022, noise: 0.00012 }), GTR));
  ok('tuner: very quiet laptop mic (the old tuner ignored this)', r.every((v, i) => v.midi != null && Math.abs(v.midi - GTR[i]) < 0.05), r.map((v) => v.midi?.toFixed(2) ?? '—').join(' '));
  const t = [...GTR, ...BASS].map((m, i) => listen(string(m, { fund: 0.03, noise: 0.0005 }), i < 6 ? GTR : BASS));
  ok('tuner: phone mic with almost no bass', t.every((v, i) => v.midi != null && Math.abs(v.midi - [...GTR, ...BASS][i]) < 0.08), t.map((v) => v.midi?.toFixed(2) ?? '—').join(' '));
  const h = GTR.map((m) => listen(string(m, { amp: 0.03, hum: 0.002, noise: 0.0006 }), GTR));
  ok('tuner: mains hum and hiss', h.every((v, i) => v.midi != null && Math.abs(v.midi - GTR[i]) < 0.08), h.map((v) => v.midi?.toFixed(2) ?? '—').join(' '));
  const n = new Float32Array(SR * 2).map(() => 0.002 * rnd());
  ok('tuner: stays silent on room noise', listen(n, GTR).midi == null, String(listen(n, GTR).midi));
  const ear = new TunerEar(SR);
  const change = [40, 64, 45].map((m) => listen(string(m, { dur: 0.7 }), GTR, ear).midi ?? 0);
  ok('tuner: follows a change of string', change.every((v, i) => Math.abs(v - [40, 64, 45][i]) < 0.05), change.map((v) => v.toFixed(2)).join(' '));
  const a = listen(string(69 + 12 * Math.log2(432 / 440)), [69], new TunerEar(SR, 432)).midi;
  ok('tuner: 432 Hz reference', a != null && Math.abs(a - 69) < 0.02, String(a?.toFixed(3)));
}

// ---------- Mix ----------
const FS = 48000;
const sine = (f: number, db: number, sec = 12, ph = 0) => Float32Array.from({ length: FS * sec }, (_, i) => 10 ** (db / 20) * Math.sin((2 * Math.PI * f * i) / FS + ph));
if (run('mix')) {
  const s = sine(997, -23);
  const r = readMix(s, s.slice(), FS);
  ok('mix: 1 kHz at −23 dBFS stereo reads −23 LUFS (EBU case)', Math.abs(r.lufs + 23) < 0.1, r.lufs.toFixed(2));
  ok('mix: mono signal has no width', r.width < 0.001 && r.corr > 0.999, `${r.width.toFixed(3)} / ${r.corr.toFixed(3)}`);
  // EBU gating case: −36, −23, −36.
  const g = new Float32Array(FS * 80);
  for (let i = 0; i < g.length; i++) g[i] = 10 ** ((i < 10 * FS || i >= 70 * FS ? -36 : -23) / 20) * Math.sin((2 * Math.PI * 997 * i) / FS);
  const rg = readMix(g, g.slice(), FS);
  ok('mix: quiet intro and outro are gated (EBU case)', Math.abs(rg.lufs + 23) < 0.15, rg.lufs.toFixed(2));
  const lr = new Float32Array(FS * 40);
  for (let i = 0; i < lr.length; i++) lr[i] = 10 ** ((i < 20 * FS ? -20 : -30) / 20) * Math.sin((2 * Math.PI * 997 * i) / FS);
  const rl = readMix(lr, lr.slice(), FS);
  ok('mix: loudness range of a 10 dB step (EBU case)', Math.abs(rl.lra - 10) < 1, rl.lra.toFixed(2));
  const tp = sine(FS / 4, -6, 2, Math.PI / 4);
  ok('mix: true peak between samples', Math.abs(readMix(tp, tp.slice(), FS).peak + 6) < 0.25, readMix(tp, tp.slice(), FS).peak.toFixed(2));
  const wide = Float32Array.from({ length: FS * 6 }, () => 0.2 * rnd()), wide2 = Float32Array.from({ length: FS * 6 }, () => 0.2 * rnd());
  const rw = readMix(wide, wide2, FS);
  ok('mix: unrelated channels read as wide', rw.width > 0.95, rw.width.toFixed(2));
  ok('mix: hard clipping is noticed', readMix(sine(220, 3, 3).map((v) => Math.max(-0.99, Math.min(0.99, v))), sine(220, -6, 3), FS).clipped > 100, 'counted');
  const p = readTrack(sine(300, -20, 4), sine(300, -32, 4), FS);
  ok('mix: left-heavy part shows its side', p.pan < -0.7, p.pan.toFixed(2));
  // White noise is far too bright against a master.
  const v = versusTarget(rw.bands);
  ok('mix: white noise reads as thin and bright', v[25] > 6 && v[6] < -4, `${v[6].toFixed(1)} dB at 100 Hz, ${v[25].toFixed(1)} dB at 8 kHz`);
}

// ---------- Tone ----------
const T = 44100;
/** A longer part with changing notes, so repeats are not sample-exact. */
function part(kind: 'pick' | 'strum' | 'stab', sec = 24) {
  const x = new Float32Array(T * sec);
  const scale = [40, 43, 45, 47, 50, 52, 55, 57, 59, 62, 64, 67];
  let t = 0.1, n = 1;
  while (t < sec - 1.2) {
    const root = Math.floor(((rnd() + 1) / 2) * 6);
    if (kind === 'pick') {
      pluck(x, T, t, scale[root + Math.floor(((rnd() + 1) / 2) * 6)], 0.55, 0.4 + 0.1 * rnd(), n++);
      t += [0.28, 0.41, 0.55][Math.floor(((rnd() + 1) / 2) * 3)];
    } else {
      const d = kind === 'stab' ? 0.14 : 0.62;
      for (const [i, s] of [0, 7, 12, 16].entries()) pluck(x, T, t + i * 0.009, scale[root] + s, d, 0.25, n++);
      t += kind === 'stab' ? 0.95 + 0.2 * rnd() : 0.66 + 0.05 * rnd();
    }
  }
  return x;
}
const clip = (x: Float32Array, g: number) => {
  // Pre high-pass, clip, then a speaker-like low-pass.
  const y = new Float32Array(x.length);
  let h = 0, a = 0, b = 0;
  for (let i = 0; i < x.length; i++) {
    h += 0.01 * (x[i] - h);
    const v = g <= 1 ? x[i] : Math.tanh(g * (x[i] - h)) / Math.max(1, Math.min(g, 4) * 0.5);
    a += 0.5 * (v - a);
    b += 0.5 * (a - b);
    y[i] = b * 0.6;
  }
  return y;
};
const mono = (x: Float32Array, beat = 0.5) => readTone(x, x, T, beat, [{ start: 0, end: x.length / T }]);
if (process.argv.includes('--fit')) {
  // Prints frame features for fitting the drive scale.
  const { fft } = await import('../src/lib/mix/spectrum');
  const rows: number[][] = [];
  const goal: Record<number, number> = { 1: 0.05, 2.5: 0.25, 6: 0.45, 15: 0.62, 40: 0.78, 200: 0.95 };
  for (const kind of ['pick', 'strum'] as const) for (const base of [part(kind, 14), part(kind, 14)]) for (const g of [1, 2.5, 6, 15, 40, 200]) {
    const y = clip(base, g);
    let x = new Float32Array(y.length >> 1);
    for (let i = 0; i < x.length; i++) x[i] = (y[2 * i] + y[2 * i + 1]) / 2;
    const N = 2048, re = new Float64Array(N), im = new Float64Array(N), hz = 22050 / N;
    const fs: number[][] = [];
    for (let s = 0; s + N < x.length; s += 4096) {
      let pk = 0, e = 0;
      for (let i = 0; i < N; i++) { const v = x[s + i]; pk = Math.max(pk, Math.abs(v)); e += v * v; re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
      if (Math.sqrt(e / N) < 0.004) continue;
      fft(re, im);
      let low = 0, high = 0, logs = 0, c = 0;
      for (let k = 1; k < N / 2; k++) { const p = re[k] ** 2 + im[k] ** 2, f = k * hz; if (f >= 80 && f <= 900) low += p; if (f >= 1500 && f <= 5000) { high += p; logs += Math.log(p + 1e-12); c++; } }
      fs.push([1, 20 * Math.log10(pk / Math.sqrt(e / N)), 10 * Math.log10((high + 1e-12) / (low + 1e-12)), Math.log10(Math.exp(logs / c) / (high / c + 1e-12) + 1e-6)]);
    }
    const md = [0, 1, 2, 3].map((j) => [...fs.map((r) => r[j])].sort((a, b) => a - b)[fs.length >> 1]);
    console.log(kind, g, md.map((v) => v.toFixed(2)).join('  '));
    rows.push(...fs.map((r) => [...r, goal[g]]));
  }
  // Least squares with a little ridge.
  const A = Array.from({ length: 4 }, () => new Array(5).fill(0));
  for (const r of rows) for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) A[i][j] += r[i] * r[j]; A[i][4] += r[i] * r[4]; }
  for (let i = 0; i < 4; i++) A[i][i] += 1;
  for (let i = 0; i < 4; i++) { const p = A[i][i]; for (let j = i; j < 5; j++) A[i][j] /= p; for (let k = 0; k < 4; k++) if (k !== i) { const f = A[k][i]; for (let j = i; j < 5; j++) A[k][j] -= f * A[i][j]; } }
  console.log('weights', A.map((r) => r[4].toFixed(4)).join(' '));
  process.exit(0);
}
if (run('drive')) {
  const g = [1, 2.5, 6, 15, 40, 200];
  for (const kind of ['pick', 'strum'] as const) {
    const d = g.map((k) => mono(clip(part(kind, 16), k)).drive);
    const inc = d.every((v, i) => i === 0 || v > d[i - 1] - 0.03);
    ok(`tone: drive rises with gain (${kind})`, inc && d[0] < 0.25 && d[4] > 0.6, d.map((v) => v.toFixed(2)).join(' '));
  }
}
if (run('echo')) {
  const echo = (x: Float32Array, ms: number, fb: number, mix: number) => {
    const y = new Float32Array(x), d = Math.round((ms / 1000) * T);
    const w = new Float32Array(x.length);
    let lp = 0;
    for (let i = 0; i < x.length; i++) {
      const v = i >= d ? w[i - d] : 0;
      lp += 0.45 * (v - lp);
      w[i] = x[i] + lp * fb;
      y[i] += lp * mix;
    }
    return y;
  };
  for (const [ms, k] of [[330, 'pick'], [420, 'strum'], [110, 'pick'], [640, 'stab']] as const) {
    const r = mono(clip(echo(part(k), ms, 0.35, 0.5), 2.5)).delay;
    ok(`tone: finds a ${ms} ms echo (${k})`, !!r && Math.abs(r.ms - ms) < 6, r ? `${r.ms} ms, ${r.sure}` : 'none');
  }
  const dry = (['pick', 'strum', 'stab'] as const).map((k) => mono(clip(part(k), 2.5)).delay);
  ok('tone: no echo invented on dry parts', dry.every((d) => !d), dry.map((d) => (d ? `${d.ms} ${d.sure}` : 'none')).join(', '));
}
if (run('space')) {
  const room = (x: Float32Array, rt: number, mix: number) => {
    const y = new Float32Array(x);
    for (const [d, s] of [[1557, 1], [1617, -1], [1491, 1], [1422, -1], [1277, 1], [1356, -1], [1188, 1], [1116, -1]]) {
      const b = new Float32Array(d);
      const g2 = 10 ** ((-3 * d) / T / rt);
      let lp = 0;
      for (let i = 0; i < x.length; i++) {
        const v = b[i % d];
        lp += 0.75 * (v - lp);
        b[i % d] = x[i] + lp * g2;
        y[i] += v * mix * s * 0.35;
      }
    }
    return y;
  };
  const wet = (['stab', 'pick'] as const).map((k) => mono(clip(room(part(k), 2.6, 0.7), 1)).reverb);
  ok('tone: hears a big room', !!wet[0], wet.map((v) => (v ? `${v.seconds}s ${v.sure}` : 'none')).join(', '));
  const dryRoom = (['stab', 'pick'] as const).map((k) => mono(clip(part(k), 1)).reverb);
  ok('tone: no room on a dry muted part', !dryRoom[0], dryRoom.map((v) => (v ? `${v.seconds}s ${v.sure}` : 'none')).join(', '));
  const trem = mono(clip(part('strum').map((v, i) => v * (1 - 0.6 * (0.5 + 0.5 * Math.sin((2 * Math.PI * 5.3 * i) / T)))), 1), 0.66).move;
  ok('tone: finds a 5.3 Hz tremolo', trem?.kind === 'tremolo' && Math.abs(trem.rate - 5.3) < 0.25, trem ? `${trem.kind} ${trem.rate} Hz, depth ${trem.depth.toFixed(2)}` : 'none');
  const still = (['pick', 'strum'] as const).map((k) => mono(clip(part(k), 1), 0.66).move);
  ok('tone: no movement invented on plain parts', still.every((v) => !v), still.map((v) => (v ? `${v.kind} ${v.rate}` : 'none')).join(', '));
}
if (run('pedals')) {
  const N = 48000;
  const sine = (amp: number, f = 220, sec = 1) => Float32Array.from({ length: Math.round(N * sec) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / N));
  const through = (c: Core, x: Float32Array) => {
    const l = x.slice(), r = x.slice();
    for (let i = 0; i < l.length; i += 128) c.run(l.subarray(i, i + 128), r.subarray(i, i + 128));
    return l;
  };
  const db = (x: Float32Array, a = 0.5) => { let e = 0; const from = Math.floor(x.length * a); for (let i = from; i < x.length; i++) e += x[i] * x[i]; return 10 * Math.log10(e / (x.length - from) + 1e-12); };

  const comp = (amp: number) => { const c = new Comp(N); c.set({ sus: 0.6 }); return db(through(c, sine(amp))); };
  const loud = comp(0.5), soft = comp(0.05);
  ok('compressor evens out playing', loud - soft < 10 && loud - soft > 0, `20 dB apart going in, ${(loud - soft).toFixed(1)} dB coming out`);

  const gate = () => { const g = new Gate(N); g.set({ thr: 0.4, decay: 0.2 }); return g; };
  const hiss = Float32Array.from({ length: N }, () => rnd() * 0.0008);
  ok('gate silences hiss', db(through(gate(), hiss)) < db(hiss) - 40, `${(db(through(gate(), hiss)) - db(hiss)).toFixed(0)} dB`);
  ok('gate leaves notes alone', Math.abs(db(through(gate(), sine(0.2))) - db(sine(0.2))) < 0.1, `${(db(through(gate(), sine(0.2))) - db(sine(0.2))).toFixed(2)} dB`);

  const worst = Math.max(...[0, 0.5, 1].map((fb) => { const f = new Flanger(N); f.set({ rate: 2, depth: 1, fb }); return through(f, sine(0.3, 440, 4)).reduce((m, v) => Math.max(m, Math.abs(v)), 0); }));
  ok('flanger stays under control at full feedback', worst < 4 && Number.isFinite(worst), `peak ${worst.toFixed(2)} from 0.30`);

  ok('every pedal has a place in the order', Object.keys(PEDALS).length === ORDER.length && ORDER.every((k) => PEDALS[k]), `${ORDER.length} pedals`);
  const good = orderNotes(ORDER.map((k) => makePedal(k)));
  const odd = orderNotes([makePedal('reverb'), makePedal('fuzz')]);
  ok('order advice', !good.length && odd.length > 0, `usual order: ${good.length} notes, reverb into fuzz: ${odd.length}`);

  const names = RIGS.every((r) => r.kinds.length && r.make().every((p) => p.kind in PEDALS));
  ok('musician boards all load', names && RIGS.length === 8, `${RIGS.length} boards`);
  const cheap = deals({}).flatMap((d) => d.cheaper.map((c) => [d.item.usd, c.usd]));
  ok('cheaper picks really are cheaper', cheap.length > 15 && cheap.every(([a, b]) => b < a), `${cheap.length} pairs`);
  ok('budget in the question is used', deals({ text: 'fuzz under $50' }).every((d) => d.item.usd <= 50 || d.cheaper.every((c) => c.usd <= 50)) && deals({ text: 'fuzz under $50' }).length > 0, deals({ text: 'fuzz under $50' }).map((d) => d.cheaper.map((c) => c.name)).join());
  const evil = parseGear('ok {"summary":"x【1†L1】","picks":[{"name":"A","price":5,"why":"y","url":"javascript:alert(1)"},]}');
  ok('web answers are cleaned', evil.summary === 'x' && evil.picks[0].url === undefined && evil.picks[0].price === '5', JSON.stringify(evil));
}
if (only) {
  console.log(`${only}: ${bad ? `${bad} failed` : 'all passed'}`);
  process.exitCode = bad ? 1 : 0;
}
