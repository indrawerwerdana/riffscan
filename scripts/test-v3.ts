// Checks for the v3 engines: the live pitch shifter and play-along scoring. Run: npm run test:v3
import { CHUNK, Halver, NoteListener, type PlayedNote } from '../src/lib/practice/listen';
import { Take, type Target } from '../src/lib/practice/score';
import { PitchShifter, PITCH_LATENCY, semitonesToRatio } from '../src/lib/dsp/pitchshift';

let failed = 0;
const check = (name: string, ok: boolean, detail: string) => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name} — ${detail}`);
};
const sr = 44100;

function shift(x: Float32Array, semis: number | ((t: number) => number), y = x) {
  const p = new PitchShifter();
  const L = new Float32Array(x.length), R = new Float32Array(x.length);
  for (let i = 0; i + 128 <= x.length; i += 128) {
    p.setRatio(semitonesToRatio(typeof semis === 'number' ? semis : semis(i / sr)));
    p.process(x.subarray(i, i + 128), y.subarray(i, i + 128), L.subarray(i, i + 128), R.subarray(i, i + 128));
  }
  return { L, R };
}
/** Strength of one frequency in a Hann-windowed slice. */
function level(x: Float32Array, f: number, from: number, len: number) {
  let a = 0, b = 0, w = 0;
  for (let i = 0; i < len; i++) {
    const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / len);
    a += x[from + i] * h * Math.cos((2 * Math.PI * f * i) / sr);
    b += x[from + i] * h * Math.sin((2 * Math.PI * f * i) / sr);
    w += h;
  }
  return (2 * Math.hypot(a, b)) / w;
}
const peakHz = (x: Float32Array, around: number) => {
  let best = 0, at = 0;
  for (let c = -60; c <= 60; c += 1) {
    const f = around * Math.pow(2, c / 1200);
    const v = level(x, f, sr, sr);
    if (v > best) { best = v; at = c; }
  }
  return { cents: at, amp: best };
};
const tone = (secs: number, fs: number[], amp = 0.2) => Float32Array.from({ length: Math.floor(secs * sr) }, (_, i) => fs.reduce((s, f) => s + amp * Math.sin((2 * Math.PI * f * i) / sr), 0));

console.log('\nPitch shifter');
{
  const chord = [82.41, 164.81, 207.65, 246.94, 329.63]; // E major
  const x = tone(3, chord, 0.15);
  for (const n of [-6, -2, -1, 0, 1, 2, 6]) {
    const { L } = shift(x, n);
    const r = semitonesToRatio(n);
    const got = chord.map((f) => peakHz(L, f * r));
    const worst = Math.max(...got.map((g) => Math.abs(g.cents)));
    const amps = got.map((g) => 20 * Math.log10(g.amp / 0.15));
    check(`chord ${n > 0 ? '+' : ''}${n}`, worst <= 4 && Math.min(...amps) > -2 && Math.max(...amps) < 2, `worst pitch error ${worst} cents, level ${Math.min(...amps).toFixed(2)}…${Math.max(...amps).toFixed(2)} dB`);
  }
}
{
  // Timing: a short burst must come out exactly PITCH_LATENCY later at every ratio.
  const x = new Float32Array(sr * 2);
  const at = sr;
  for (let i = 0; i < 2000; i++) x[at + i] = 0.8 * Math.sin((2 * Math.PI * 660 * i) / sr) * Math.exp(-i / 500);
  const centre = (v: Float32Array) => { let s = 0, w = 0; v.forEach((q, i) => { s += q * q * i; w += q * q; }); return s / w; };
  const c0 = centre(x);
  for (const n of [-6, -3, 0, 3, 6]) {
    const { L } = shift(x, n);
    const err = ((centre(L) - c0 - PITCH_LATENCY) / sr) * 1000;
    check(`timing ${n > 0 ? '+' : ''}${n}`, Math.abs(err) < 8, `${err.toFixed(2)} ms from the expected delay`);
  }
}
{
  // Aliasing: a 19 kHz tone moved up 6 semitones would land above Nyquist and must vanish.
  const { L } = shift(tone(3, [19000], 0.3), 6);
  let e = 0;
  for (let i = sr; i < 2 * sr; i++) e += L[i] * L[i];
  const db = 10 * Math.log10(e / sr / 0.045 + 1e-12);
  check('no fold-back noise', db < -40, `${db.toFixed(0)} dB left of a 19 kHz tone at +6`);
}
{
  // Stereo: left-only stays left-only; changing the shift mid-song never clicks or drops out.
  const x = tone(3, [220, 277.18, 329.63], 0.2);
  const { L, R } = shift(x, 3, new Float32Array(x.length));
  const rms = (v: Float32Array, a = sr, b = 2 * sr) => Math.sqrt(v.subarray(a, b).reduce((s, q) => s + q * q, 0) / (b - a));
  check('stereo image', rms(R) < rms(L) * 0.001, `right channel ${(20 * Math.log10(rms(R) / rms(L) + 1e-9)).toFixed(0)} dB below left`);
  const live = shift(x, (t) => (t < 1 ? 2 : t < 2 ? -4 : 5)).L;
  let jump = 0, quiet = 1;
  for (let i = sr / 2; i < live.length - 128; i++) jump = Math.max(jump, Math.abs(live[i] - live[i - 1]));
  for (let i = sr / 2; i < live.length - 4096; i += 1024) quiet = Math.min(quiet, rms(live, i, i + 4096));
  check('live changes', jump < 0.12 && quiet > 0.08, `largest step ${jump.toFixed(3)}, quietest moment ${quiet.toFixed(3)} rms`);
  const t0 = performance.now();
  shift(tone(20, [220, 330], 0.2), 4);
  const load = (performance.now() - t0) / 20000;
  check('speed', load < 0.15, `uses ${(load * 100).toFixed(1)}% of one core in real time`);
}

// ---------- Listening and scoring ----------
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
/** Plucked string: bright attack, decaying harmonics, slightly weak fundamental like a real bass. */
function pluck(out: Float32Array, t0: number, midi: number, len = 0.45, amp = 0.25) {
  const s0 = Math.floor(t0 * sr), n = Math.floor(len * sr);
  for (let i = 0; i < n && s0 + i < out.length; i++) {
    const t = i / sr;
    const env = Math.min(1, t / 0.004) * Math.exp(-t * 3.5) * Math.min(1, (len - t) / 0.02);
    let v = 0;
    for (let h = 1; h <= 6; h++) v += (Math.sin(2 * Math.PI * hz(midi) * h * t + h) / h) * (h === 1 ? 0.7 : 1);
    out[s0 + i] += amp * env * v;
  }
}
function listen(x: Float32Array) {
  const ear = new NoteListener(sr / 2);
  const half = new Halver();
  const notes: PlayedNote[] = [];
  const frames: { t: number; midi: number }[] = [];
  let buf = new Float32Array(CHUNK), n = 0;
  for (let i = 0; i + 128 <= x.length; i += 128) {
    half.push(x.subarray(i, i + 128), (v) => {
      buf[n++] = v;
      if (n === CHUNK) {
        const r = ear.push(buf, (i + 128) / sr);
        notes.push(...r.notes);
        if (r.reading.midi != null) frames.push({ t: r.reading.t, midi: r.reading.midi });
        buf = new Float32Array(CHUNK);
        n = 0;
      }
    });
  }
  return { notes, frames };
}
/** Runs a performance through the ear and the scorer, in time order. */
function perform(targets: Target[], play: (o: Float32Array) => void, mode: 'forgiving' | 'strict' = 'forgiving') {
  const end = targets[targets.length - 1].t + 2;
  const x = new Float32Array(Math.ceil(end * sr));
  let seed = 7;
  for (let i = 0; i < x.length; i++) x[i] = (((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5) * 0.002;
  play(x);
  const { notes, frames } = listen(x);
  const take = new Take(targets, mode);
  take.startAt(0);
  let i = 0;
  for (const f of frames) {
    while (i < notes.length && notes[i].t < f.t) { take.note(notes[i].t, notes[i].midi); i++; }
    take.hear(f.t, f.midi);
    take.advance(f.t);
  }
  while (i < notes.length) { take.note(notes[i].t, notes[i].midi); i++; }
  take.advance(end + 5);
  return { take, notes, s: take.summary() };
}

console.log('\nPlay-along');
{
  const line = [28, 28, 31, 33, 35, 33, 31, 28, 40, 43, 45, 47, 28, 35, 40, 28]; // bass, low E upwards
  const targets: Target[] = line.map((midi, i) => ({ t: 1 + i * 0.5, midi, section: i < 8 ? 0 : 1 }));
  const clean = perform(targets, (o) => targets.forEach((g) => pluck(o, g.t, g.midi)), 'strict');
  const worst = Math.max(...targets.map((g) => Math.min(...clean.notes.map((n) => Math.abs(n.t - g.t))))) * 1000;
  check('clean bass take, strict', clean.s.score >= 95, `score ${clean.s.score}, ${clean.notes.length} notes heard for ${targets.length} played, attack error up to ${worst.toFixed(0)} ms`);
  const late = perform(targets, (o) => targets.forEach((g) => pluck(o, g.t + 0.06, g.midi)));
  check('60 ms late', late.s.lean === 'late' && Math.abs(late.s.leanMs - 60) < 20, `reported ${late.s.lean} by ${late.s.leanMs} ms, score ${late.s.score}`);
  const sloppy = perform(targets, (o) => targets.forEach((g) => pluck(o, g.t + 0.2, g.midi)));
  check('200 ms late is off the beat', sloppy.s.right >= 90 && sloppy.s.onBeat <= 20, `right notes ${sloppy.s.right}%, on the beat ${sloppy.s.onBeat}%`);
  const wrong = perform(targets, (o) => targets.forEach((g, i) => pluck(o, g.t, i < 8 ? g.midi : g.midi + 1)));
  check('wrong notes in part 2', wrong.s.weakest === 1 && wrong.s.sections[0].pct >= 95 && wrong.s.sections[1].pct <= 15, `part 1 ${wrong.s.sections[0].pct}%, part 2 ${wrong.s.sections[1].pct}%`);
  const silent = perform(targets, () => {});
  check('silence scores zero', silent.s.score === 0 && silent.s.judged === targets.length, `score ${silent.s.score}, ${silent.s.judged} missed`);
  const octave = targets.map((g) => ({ ...g, midi: g.midi + 12 }));
  const f = perform(octave, (o) => targets.forEach((g) => pluck(o, g.t, g.midi)));
  const st = perform(octave, (o) => targets.forEach((g) => pluck(o, g.t, g.midi)), 'strict');
  check('octave rule', f.s.score >= 95 && st.s.score <= 30, `an octave low scores ${f.s.score} forgiving, ${st.s.score} strict`);
  const riff = [52, 55, 57, 59, 62, 64, 67, 64, 62, 59, 57, 55];
  const fast: Target[] = riff.map((midi, i) => ({ t: 1 + i * 0.25, midi, section: 0 }));
  const g = perform(fast, (o) => fast.forEach((q) => pluck(o, q.t, q.midi, 0.24)));
  check('guitar riff, 8ths at 120', g.s.score >= 90, `score ${g.s.score}`);
  const again = new Take(targets, 'forgiving');
  again.startAt(1);
  again.note(1, 28);
  again.advance(3);
  again.startAt(1);
  check('looping replays notes', again.states[0] === 'next' && again.summary().judged > 1, `${again.summary().judged} notes kept from the first pass`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exitCode = failed ? 1 : 0;