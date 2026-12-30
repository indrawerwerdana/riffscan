// Builds the pedalboard as sound: guitar in, each pedal in order, then an optional amp and speaker.
import { EQ_BANDS, EQ_DB, exp, RATE, ROOM, ROOMS, stepOf, TIME, TREM, type Kind, type PedalState } from './pedals';
import type { CoreKind } from './dsp';
import worklet from './pedal.worklet.ts?worker&url';

type Ctx = BaseAudioContext;
interface Unit {
  in: GainNode;
  out: GainNode;
  set: (id: string, v: number, now?: boolean) => void;
  on: (on: boolean, now?: boolean) => void;
  end: () => void;
}
const loaded = new WeakSet<Ctx>();
export async function loadRack(ctx: Ctx) {
  if (loaded.has(ctx)) return;
  await ctx.audioWorklet.addModule(worklet);
  loaded.add(ctx);
}

const LEVEL = exp(0.12, 4.2); // about 0.7 at 12 o'clock
const curve = (f: (x: number) => number) => Float32Array.from({ length: 4097 }, (_, i) => f((i / 4096) * 2 - 1));
const SOFT = curve((x) => (x >= 0 ? Math.tanh(3 * x) : Math.tanh(2.5 * x) * 0.92)); // slightly uneven, like a tube
const HARD = curve((x) => (4 * x) / Math.pow(1 + Math.pow(Math.abs(4 * x), 6), 1 / 6));
const FUZZ = curve((x) => Math.tanh(6 * x + 0.35) - Math.tanh(0.35));
const RECT = curve(Math.abs);
const AMP = curve((x) => Math.tanh(1.6 * x) / 1.25);

/**
 * A room made of decaying noise. Highs die sooner than lows, as they do in a real space.
 * A room has early, clear reflections. A plate is bright and dense from the first moment. A spring boings: each echo starts high and slides down.
 */
export function roomImpulse(ctx: Ctx, seconds: number, tone: number, type = 'Hall'): AudioBuffer {
  const room = type === 'Room', plate = type === 'Plate', spring = type === 'Spring';
  const sr = ctx.sampleRate, T = Math.min(8, seconds) * (room ? 0.55 : 1), pre = Math.round(sr * (plate ? 0.001 : room ? 0.004 : 0.012)), len = pre + Math.round(sr * T * 1.05) + Math.round(sr * 0.05);
  const b = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let seed = 1234567 + c * 7654321, lp = 0;
    for (let i = pre; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) | 0;
      const t = (i - pre) / sr;
      const bright = Math.min(0.95, (0.08 + 0.75 * tone * tone + 0.12 * tone) * (plate ? 1.6 : 1));
      const a = bright * Math.exp((-t / T) * (plate ? 1.1 : 1.8)) + 0.03;
      lp += a * (seed / 2147483648 - lp);
      d[i] = lp * Math.exp((-6.9 * t) / T) * Math.min(1, t / (plate ? 0.001 : 0.006) + 0.15) * (spring ? 0.35 : 1);
    }
    const early = room ? [[7, 0.9], [11, -0.75], [16, 0.65], [22, -0.5], [29, 0.4], [37, -0.3]] : plate || spring ? [] : [[17, 0.5], [23, -0.4], [31, 0.34], [41, -0.26]];
    for (const [ms, g] of early) d[Math.min(len - 1, Math.round(((ms + c * 2.3) / 1000) * sr))] += g * 0.25;
    if (spring) {
      // Two springs of slightly different length, each sending chirps back and forth until they die away.
      for (const [gap, level] of [[0.037 + c * 0.002, 0.16], [0.046 - c * 0.002, 0.13]]) {
        for (let n = 1; n * gap < T; n++) {
          const from = pre + Math.round(n * gap * sr), long = Math.min(0.06, 0.012 + n * 0.005), g = (n % 2 ? 1 : -1) * level * Math.exp((-6.9 * n * gap) / T) / Math.sqrt(1 + n * 0.4);
          let ph = 0;
          for (let i = 0; i < long * sr && from + i < len; i++) {
            const q = i / (long * sr);
            ph += (2 * Math.PI * ((1800 + 2600 * tone) * Math.pow(0.07, q))) / sr;
            d[from + i] += g * Math.sin(ph) * Math.sin(Math.PI * q);
          }
        }
      }
    }
  }
  return b;
}

/** Shared shell: a clean path and an effect path, with a short fade between them. */
function shell(ctx: Ctx, trails = false) {
  const input = ctx.createGain(), out = ctx.createGain(), dry = ctx.createGain(), send = ctx.createGain(), wet = ctx.createGain();
  input.connect(dry).connect(out);
  input.connect(send);
  wet.connect(out);
  const nodes: AudioNode[] = [input, out, dry, send, wet];
  const go = (p: AudioParam, v: number, now?: boolean) => (now ? (p.value = v) : p.setTargetAtTime(v, ctx.currentTime, 0.008));
  return {
    in: input, out, send, wet, dry, nodes,
    add: <T extends AudioNode>(x: T) => (nodes.push(x), x),
    go,
    // Echo and reverb keep ringing after they are switched off, so only what goes in is cut.
    on: (on: boolean, now?: boolean) => {
      go(send.gain, on ? 1 : 0, now);
      if (!trails) {
        go(wet.gain, on ? 1 : 0, now);
        go(dry.gain, on ? 0 : 1, now);
      }
    },
  };
}

function filter(ctx: Ctx, type: BiquadFilterType, f: number, q = 0.707, gain = 0) {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  b.gain.value = gain;
  return b;
}
const gainOf = (ctx: Ctx, g: number) => {
  const n = ctx.createGain();
  n.gain.value = g;
  return n;
};
function shaper(ctx: Ctx, c: Float32Array<ArrayBuffer>) {
  const s = ctx.createWaveShaper();
  s.curve = c;
  s.oversample = '4x'; // keeps harsh digital overtones out
  return s;
}
function lfo(ctx: Ctx, type: OscillatorType, rate: number) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = rate;
  o.start();
  return o;
}

function build(ctx: Ctx, kind: Kind): Unit {
  const s = shell(ctx, kind === 'delay' || kind === 'reverb');
  const oscs: OscillatorNode[] = [];
  const osc = (t: OscillatorType, r: number) => {
    const o = s.add(lfo(ctx, t, r));
    oscs.push(o);
    return o;
  };
  let set: Unit['set'] = () => {};
  let extra = () => {};
  const go = s.go;
  const core = (k: CoreKind, v: Record<string, number>, map: Record<string, (v: number) => number>, after?: (id: string, v: number, now?: boolean) => void) => {
    const n = s.add(new AudioWorkletNode(ctx, 'riffscan-pedal', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { kind: k, v } }));
    s.send.connect(n);
    extra = () => n.port.postMessage(null);
    set = (id, x, now) => (map[id] ? n.port.postMessage({ [id]: map[id](x) }) : after?.(id, x, now));
    return n;
  };

  if (kind === 'wah') {
    const bp = s.add(filter(ctx, 'bandpass', 800, 4)), up = s.add(gainOf(ctx, 2.6)), low = s.add(filter(ctx, 'lowpass', 260)), lowG = s.add(gainOf(ctx, 0.35));
    const rect = s.add(ctx.createWaveShaper()), smooth = s.add(filter(ctx, 'lowpass', 9, 0.5)), amt = s.add(gainOf(ctx, 0));
    rect.curve = RECT;
    s.send.connect(bp).connect(up).connect(s.wet);
    s.send.connect(low).connect(lowG).connect(s.wet);
    s.send.connect(rect).connect(smooth).connect(amt).connect(bp.detune);
    set = (id, v, now) => {
      if (id === 'pos') go(bp.frequency, exp(330, 2300)(v), now);
      if (id === 'q') { go(bp.Q, 2 + 7 * v, now); go(up.gain, 2.2 + 1.8 * v, now); }
      if (id === 'auto') go(amt.gain, v * 11000, now);
    };
  } else if (kind === 'comp') {
    const lv = s.add(gainOf(ctx, 1));
    core('comp', {}, { sus: (v) => v }, (id, v, now) => id === 'level' && go(lv.gain, LEVEL(v) * 2.1, now)).connect(lv).connect(s.wet);
  } else if (kind === 'gate') {
    core('gate', {}, { thr: (v) => v, decay: (v) => v, mode: (v) => v }).connect(s.wet);
  } else if (kind === 'flanger') {
    core('flanger', {}, { rate: RATE, depth: (v) => v, fb: (v) => v, matrix: (v) => v }).connect(s.wet);
  } else if (kind === 'over') {
    // Only what is above the low mids gets driven; the clean lows are added back. That gives the mid push.
    const hp = s.add(filter(ctx, 'highpass', 620, 0.4)), pre = s.add(gainOf(ctx, 10)), clip = s.add(shaper(ctx, SOFT)), body = s.add(gainOf(ctx, 0.55)), sum = s.add(gainOf(ctx, 1)), dc = s.add(filter(ctx, 'highpass', 40)), lp = s.add(filter(ctx, 'lowpass', 2000, 0.6)), lv = s.add(gainOf(ctx, 1));
    s.send.connect(hp).connect(pre).connect(clip).connect(sum);
    s.send.connect(body).connect(sum);
    sum.connect(dc).connect(lp).connect(lv).connect(s.wet);
    let g = 0.4, l = 0.55;
    const level = (now?: boolean) => go(lv.gain, LEVEL(l) * 0.31 * Math.pow(0.4, g), now);
    set = (id, v, now) => {
      if (id === 'gain') { g = v; go(pre.gain, exp(1.6, 60)(v), now); level(now); }
      if (id === 'tone') go(lp.frequency, exp(850, 6500)(v), now);
      if (id === 'level') { l = v; level(now); }
    };
  } else if (kind === 'dist' || kind === 'fuzz') {
    const fuzz = kind === 'fuzz';
    const hp = s.add(filter(ctx, 'highpass', fuzz ? 45 : 95)), pre = s.add(gainOf(ctx, 40)), clip = s.add(shaper(ctx, fuzz ? FUZZ : HARD)), dc = s.add(filter(ctx, 'highpass', 35));
    const lo = s.add(filter(ctx, 'lowpass', fuzz ? 420 : 520, 0.5)), hi = s.add(filter(ctx, 'highpass', fuzz ? 1400 : 900, 0.5)), loG = s.add(gainOf(ctx, 0.5)), hiG = s.add(gainOf(ctx, 0.5)), top = s.add(filter(ctx, 'lowpass', fuzz ? 5200 : 6200, 0.6)), lv = s.add(gainOf(ctx, 1));
    s.send.connect(hp).connect(pre).connect(clip).connect(dc);
    dc.connect(lo).connect(loG).connect(top);
    dc.connect(hi).connect(hiG).connect(top);
    top.connect(lv).connect(s.wet);
    let g = 0.6, l = 0.5;
    const level = (now?: boolean) => go(lv.gain, LEVEL(l) * (fuzz ? 0.3 : 0.28) * Math.pow(0.6, g), now);
    set = (id, v, now) => {
      if (id === 'gain') { g = v; go(pre.gain, fuzz ? exp(6, 220)(v) : exp(3, 120)(v), now); level(now); }
      if (id === 'tone') { go(loG.gain, 1.25 * (1 - v) + 0.12, now); go(hiG.gain, 1.5 * v + 0.08, now); }
      if (id === 'level') { l = v; level(now); }
    };
  } else if (kind === 'eq') {
    const f = EQ_BANDS.map((hz) => s.add(filter(ctx, 'peaking', hz, 1.2))), lv = s.add(gainOf(ctx, 1));
    [...f, lv, s.wet].reduce<AudioNode>((a, b) => a.connect(b), s.send);
    set = (id, v, now) => {
      if (id === 'level') go(lv.gain, Math.pow(10, EQ_DB(v) / 20), now);
      else go(f[EQ_BANDS.indexOf(+id.slice(1))].gain, EQ_DB(v), now);
    };
  } else if (kind === 'phaser') {
    const o = osc('triangle', 0.4), dep = s.add(gainOf(ctx, 1500)), sum = s.add(gainOf(ctx, 0.72));
    o.connect(dep);
    let last: AudioNode = s.send;
    for (let i = 0; i < 4; i++) {
      const a = s.add(filter(ctx, 'allpass', 620, 0.6));
      dep.connect(a.detune);
      last = last.connect(a);
    }
    last.connect(sum);
    s.send.connect(sum);
    sum.connect(s.wet);
    set = (id, v, now) => (id === 'rate' ? go(o.frequency, RATE(v), now) : go(dep.gain, 400 + 2000 * v, now));
  } else if (kind === 'chorus') {
    const o = osc('sine', 0.8), dry = s.add(gainOf(ctx, 0.8)), wetG = s.add(gainOf(ctx, 0.5)), deps: GainNode[] = [], tones = s.add(filter(ctx, 'lowpass', 6500));
    s.send.connect(dry).connect(s.wet);
    s.send.connect(tones);
    [-1, 1].forEach((side) => {
      const d = s.add(ctx.createDelay(0.05)), g = s.add(gainOf(ctx, 0.002 * side)), p = s.add(ctx.createStereoPanner());
      d.delayTime.value = 0.011 + side * 0.0012;
      p.pan.value = side * 0.75;
      o.connect(g).connect(d.delayTime);
      tones.connect(d).connect(p).connect(wetG);
      deps.push(g);
    });
    wetG.connect(s.wet);
    let r = 0.4, dp = 0.5;
    // Faster sweeps need less travel for the same amount of pitch drift.
    const depth = (now?: boolean) => deps.forEach((g, i) => go(g.gain, (i ? 1 : -1) * Math.min(0.0055, (0.0004 + 0.0036 * dp) / Math.sqrt(Math.max(0.35, RATE(r)))), now));
    set = (id, v, now) => {
      if (id === 'rate') { r = v; go(o.frequency, RATE(v), now); depth(now); }
      if (id === 'depth') { dp = v; depth(now); }
      if (id === 'mix') { go(wetG.gain, 1.05 * v, now); go(dry.gain, 1 - 0.35 * v, now); }
    };
  } else if (kind === 'trem') {
    const o = osc('sine', 4), shape = s.add(ctx.createWaveShaper()), dep = s.add(gainOf(ctx, 0.3)), g = s.add(gainOf(ctx, 0.7));
    o.connect(shape).connect(dep).connect(g.gain);
    s.send.connect(g).connect(s.wet);
    set = (id, v, now) => {
      if (id === 'rate') go(o.frequency, TREM(v), now);
      if (id === 'wave') { const k = 0.3 + 9 * v * v; shape.curve = curve((x) => Math.tanh(k * x) / Math.tanh(k)); }
      if (id === 'depth') { go(dep.gain, v / 2, now); go(g.gain, 1.12 - v / 2, now); }
    };
  } else if (kind === 'delay') {
    const d = s.add(ctx.createDelay(2)), lp = s.add(filter(ctx, 'lowpass', 3200, 0.5)), hp = s.add(filter(ctx, 'highpass', 130, 0.5)), fb = s.add(gainOf(ctx, 0.3)), mix = s.add(gainOf(ctx, 0.4));
    s.send.connect(d).connect(lp).connect(hp).connect(mix).connect(s.wet);
    hp.connect(fb).connect(d);
    const drift = osc('sine', 0.7), far = s.add(gainOf(ctx, 0));
    drift.connect(far).connect(d.delayTime);
    set = (id, v, now) => {
      if (id === 'mod') go(far.gain, v > 0.5 ? 0.0014 : 0, now);
      if (id === 'time') now ? (d.delayTime.value = TIME(v) / 1000) : d.delayTime.setTargetAtTime(TIME(v) / 1000, ctx.currentTime, 0.06); // glides in pitch, like turning a real one
      if (id === 'mix') go(mix.gain, 1.1 * v, now);
      if (id === 'fb') go(fb.gain, 0.92 * v, now);
    };
  } else {
    const mix = s.add(gainOf(ctx, 0.4));
    mix.connect(s.wet);
    let conv: ConvolverNode | null = null, fade: GainNode | null = null, tone = 0.5, time = 0.45, mode = 1, timer = 0;
    const make = () => {
      const c = ctx.createConvolver(), g = ctx.createGain();
      c.buffer = roomImpulse(ctx, ROOM(time), tone, ROOMS[mode]);
      s.send.connect(c).connect(g).connect(mix);
      if (conv && fade) {
        // The old room fades out while the new one takes over.
        const oc = conv, of = fade;
        g.gain.value = 0;
        g.gain.setTargetAtTime(1, ctx.currentTime, 0.04);
        of.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        setTimeout(() => { s.send.disconnect(oc); oc.disconnect(); of.disconnect(); }, 600);
      }
      conv = c;
      fade = g;
    };
    set = (id, v, now) => {
      if (id === 'mix') return go(mix.gain, 1.7 * v, now);
      if (id === 'tone') tone = v;
      if (id === 'time') time = v;
      if (id === 'mode') mode = stepOf(ROOMS, v);
      clearTimeout(timer);
      if (now) { conv?.disconnect(); if (conv) s.send.disconnect(conv); conv = null; make(); } else timer = window.setTimeout(make, 140);
    };
    extra = () => { clearTimeout(timer); conv?.disconnect(); fade?.disconnect(); };
  }
  return { in: s.in, out: s.out, set, on: s.on, end: () => { extra(); oscs.forEach((o) => o.stop()); s.nodes.forEach((x) => x.disconnect()); } };
}

/** A clean-to-crunchy amp and a 12-inch speaker. Without the speaker, drive pedals sound fizzy. */
function ampOf(ctx: Ctx) {
  const input = gainOf(ctx, 1.5), clip = shaper(ctx, AMP);
  const chain = [input, filter(ctx, 'highpass', 70), filter(ctx, 'peaking', 480, 0.8, -3.5), clip, filter(ctx, 'highpass', 75, 0.9), filter(ctx, 'peaking', 115, 1.2, 3), filter(ctx, 'peaking', 2600, 1.1, 4.5), filter(ctx, 'lowpass', 4600, 0.9), filter(ctx, 'lowpass', 5600, 0.6), gainOf(ctx, 0.9)];
  chain.slice(1).reduce<AudioNode>((a, b) => a.connect(b), chain[0]);
  return { in: input, out: chain[chain.length - 1], end: () => chain.forEach((x) => x.disconnect()) };
}

export class Rack {
  readonly input: GainNode;
  readonly output: GainNode;
  private units = new Map<string, Unit>();
  private amp: ReturnType<typeof ampOf>;
  private order: string | null = null; // null until something is connected, so an empty board still passes sound
  private vals = new Map<string, string>();

  /** Call loadRack(ctx) first. */
  constructor(private ctx: Ctx) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.amp = ampOf(ctx);
  }

  /** Brings the sound in line with the board. Only what changed is touched, so turning a knob never clicks. */
  update(chain: PedalState[], amp: boolean) {
    const live = new Set(chain.map((p) => p.uid));
    const gone: Unit[] = [];
    this.units.forEach((u, id) => {
      if (live.has(id)) return;
      gone.push(u);
      this.units.delete(id);
      this.vals.delete(id);
    });
    for (const p of chain) {
      let u = this.units.get(p.uid);
      const fresh = !u;
      if (!u) this.units.set(p.uid, (u = build(this.ctx, p.kind)));
      const was = this.vals.has(p.uid) ? (JSON.parse(this.vals.get(p.uid)!) as PedalState) : null;
      for (const [id, v] of Object.entries(p.v)) if (was?.v[id] !== v) u.set(id, v, fresh);
      if (was?.on !== p.on) u.on(p.on, fresh);
      this.vals.set(p.uid, JSON.stringify(p));
    }
    const order = chain.map((p) => p.uid).join('|') + (amp ? '+amp' : '');
    if (order !== this.order) {
      this.order = order;
      this.input.disconnect();
      this.units.forEach((u) => u.out.disconnect());
      this.amp.out.disconnect();
      let last: AudioNode = this.input;
      for (const p of chain) {
        const u = this.units.get(p.uid)!;
        last.connect(u.in);
        last = u.out;
      }
      if (amp) {
        last.connect(this.amp.in);
        last = this.amp.out;
      }
      last.connect(this.output);
    }
    gone.forEach((u) => u.end());
  }

  end() {
    this.units.forEach((u) => u.end());
    this.amp.end();
    this.input.disconnect();
    this.output.disconnect();
  }
}
