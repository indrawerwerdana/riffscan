// The pedal collection: what each one is, how it looks and what its knobs mean. Knob positions run 0..1.
import type { ToneRead } from '../tone/analyze';

export type Kind = 'wah' | 'comp' | 'fuzz' | 'over' | 'dist' | 'gate' | 'eq' | 'phaser' | 'chorus' | 'flanger' | 'trem' | 'delay' | 'reverb';
export interface Knob {
  id: string;
  label: string;
  def: number;
  show: (v: number) => string;
  steps?: string[]; // a switch with named positions, spread evenly over 0..1
  extra?: boolean; // the real pedal has no such control, so it is only in the side panel
}
export interface PedalDef {
  kind: Kind;
  name: string;
  group: 'Dynamics' | 'Drive' | 'Tone' | 'Movement' | 'Space';
  shape: 'compact' | 'screamer' | 'box' | 'big' | 'medium' | 'wah';
  color: string;
  ink: string; // printed text
  finish: 'gloss' | 'bumpy' | 'sparkle' | 'steel' | 'crinkle';
  knobs: Knob[];
  about: string;
  model: string; // the real pedal its looks are based on
  size: [number, number]; // width and depth of that pedal in millimetres, as listed on pedalplayground.com
}

export const lin = (a: number, b: number) => (v: number) => a + (b - a) * v;
export const exp = (a: number, b: number) => (v: number) => a * Math.pow(b / a, v);
const inv = (a: number, b: number) => (x: number) => Math.max(0, Math.min(1, Math.log(x / a) / Math.log(b / a)));
export const TIME = exp(60, 1200), RATE = exp(0.1, 8), TREM = exp(1.5, 12), ROOM = exp(0.4, 8);
const ten = (v: number) => (v * 10).toFixed(1);
const ms = (v: number) => `${Math.round(v)} ms`;
const hz = (v: number) => (v < 1000 ? `${v < 10 ? v.toFixed(1) : Math.round(v)} Hz` : `${(v / 1000).toFixed(1)} kHz`);
const sdb = (v: number) => `${v > 0.05 ? '+' : v < -0.05 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;
const k = (id: string, label: string, def: number, show: Knob['show'] = ten): Knob => ({ id, label, def, show });
const extra = (x: Knob): Knob => ({ ...x, extra: true });
export const stepOf = (steps: string[], v: number) => Math.round(Math.max(0, Math.min(1, v)) * (steps.length - 1));
const pick = (id: string, label: string, steps: string[], at = 0): Knob => ({ id, label, def: at / (steps.length - 1), steps, show: (v) => steps[stepOf(steps, v)] });
/** Moves a value to the nearest position the control can really stand in. */
export const snap = (x: Knob, v: number) => (x.steps ? stepOf(x.steps, v) / (x.steps.length - 1) : v);
export const ROOMS = ['Room', 'Hall', 'Plate', 'Spring'];
export const EQ_BANDS = [100, 200, 400, 800, 1600, 3200, 6400];
export const EQ_DB = lin(-15, 15);

export const PEDALS: Record<Kind, PedalDef> = {
  wah: { kind: 'wah', name: 'Wah', group: 'Tone', shape: 'wah', color: '#1b1b1d', ink: '#d8d8dc', finish: 'crinkle', about: 'A filter that sweeps like a voice saying “wah”. Rock the treadle, or let your picking move it.', model: 'Dunlop Cry Baby GCB95', size: [102, 254], knobs: [k('pos', 'Treadle', 0.45, (v) => (v < 0.15 ? 'Heel' : v > 0.85 ? 'Toe' : `${Math.round(v * 100)}%`)), extra(k('auto', 'Touch', 0.35)), extra(k('q', 'Focus', 0.55))] },
  comp: { kind: 'comp', name: 'Compressor', group: 'Dynamics', shape: 'box', color: '#d5202b', ink: '#1a0506', finish: 'bumpy', about: 'Evens out loud and soft notes, and lets them ring longer.', model: 'MXR Dyna Comp', size: [68, 114], knobs: [k('level', 'Output', 0.5), k('sus', 'Sensitivity', 0.5)] },
  fuzz: { kind: 'fuzz', name: 'Fuzz', group: 'Drive', shape: 'big', color: '#c4c5c9', ink: '#141416', finish: 'steel', about: 'The oldest and roughest drive. Squares the wave until notes buzz and bloom.', model: 'Electro-Harmonix Big Muff Pi', size: [140, 178], knobs: [k('level', 'Volume', 0.45), k('tone', 'Tone', 0.5), k('gain', 'Sustain', 0.7)] },
  over: { kind: 'over', name: 'Overdrive', group: 'Drive', shape: 'screamer', color: '#5cb531', ink: '#1f4a12', finish: 'gloss', about: 'Soft clipping with a mid push. Sounds like an amp working hard, and reacts to your picking.', model: 'Ibanez TS9 Tube Screamer', size: [76, 124], knobs: [k('gain', 'Drive', 0.4), k('tone', 'Tone', 0.5), k('level', 'Level', 0.55)] },
  dist: { kind: 'dist', name: 'Distortion', group: 'Drive', shape: 'compact', color: '#f26a05', ink: '#1a0d04', finish: 'gloss', about: 'Hard clipping. Thick and even, whether you pick softly or not.', model: 'Boss DS-1', size: [73, 130], knobs: [k('tone', 'Tone', 0.45), k('level', 'Level', 0.5), k('gain', 'Dist', 0.6)] },
  gate: { kind: 'gate', name: 'Noise gate', group: 'Dynamics', shape: 'compact', color: '#dcdbe0', ink: '#1b1b20', finish: 'gloss', about: 'Closes when you stop playing, so high gain stays silent between riffs. Mute mode silences everything, for tuning.', model: 'Boss NS-2', size: [73, 130], knobs: [k('thr', 'Threshold', 0.35), k('decay', 'Decay', 0.3), pick('mode', 'Mode', ['Reduction', 'Mute'])] },
  eq: { kind: 'eq', name: 'Graphic EQ', group: 'Tone', shape: 'compact', color: '#d6c29a', ink: '#2a1d12', finish: 'gloss', about: 'Seven volume sliders for seven parts of your sound, plus an overall level.', model: 'Boss GE-7', size: [73, 130], knobs: [...EQ_BANDS.map((f) => k(`b${f}`, f < 1000 ? String(f) : `${f / 1000}k`, 0.5, (v) => sdb(EQ_DB(v)))), k('level', 'Level', 0.5, (v) => sdb(EQ_DB(v)))] },
  phaser: { kind: 'phaser', name: 'Phaser', group: 'Movement', shape: 'box', color: '#fb7505', ink: '#1d1105', finish: 'gloss', about: 'Moving notches that make the sound swirl.', model: 'MXR Phase 90', size: [68, 114], knobs: [k('rate', 'Speed', 0.35, (v) => hz(RATE(v))), extra(k('depth', 'Depth', 0.7))] },
  chorus: { kind: 'chorus', name: 'Chorus', group: 'Movement', shape: 'compact', color: '#5cb8d8', ink: '#0b1a20', finish: 'gloss', about: 'A second copy that drifts slightly in time and pitch, so one guitar sounds like two.', model: 'Boss CE-2', size: [73, 130], knobs: [k('rate', 'Rate', 0.4, (v) => hz(RATE(v))), k('depth', 'Depth', 0.5), extra(k('mix', 'Mix', 0.5))] },
  flanger: { kind: 'flanger', name: 'Flanger', group: 'Movement', shape: 'medium', color: '#19c572', ink: '#0c0c0e', finish: 'gloss', about: 'A very short, moving echo fed back on itself. The jet-plane whoosh. Filter matrix stops the movement and leaves a fixed, hollow tone.', model: 'Electro-Harmonix Deluxe Electric Mistress', size: [106, 121], knobs: [k('fb', 'Color', 0.55), k('depth', 'Range', 0.6), k('rate', 'Rate', 0.2, (v) => hz(RATE(v))), pick('matrix', 'Filter matrix', ['Off', 'On'])] },
  trem: { kind: 'trem', name: 'Tremolo', group: 'Movement', shape: 'compact', color: '#1d7d6d', ink: '#f3e3a3', finish: 'gloss', about: 'Turns the volume up and down in a steady pulse.', model: 'Boss TR-2', size: [73, 130], knobs: [k('rate', 'Rate', 0.5, (v) => hz(TREM(v))), k('wave', 'Wave', 0.2, (v) => (v < 0.3 ? 'Smooth' : v > 0.7 ? 'Chop' : 'Round')), k('depth', 'Depth', 0.6)] },
  delay: { kind: 'delay', name: 'Delay', group: 'Space', shape: 'box', color: '#17480f', ink: '#f2f5ee', finish: 'sparkle', about: 'Repeats what you play. Short for slap-back, long for wide echoes. Mod makes the echoes drift, like worn tape.', model: 'MXR Carbon Copy', size: [68, 114], knobs: [k('time', 'Delay', 0.62, (v) => ms(TIME(v))), k('mix', 'Mix', 0.35), k('fb', 'Regen', 0.35), pick('mod', 'Mod', ['Off', 'On'])] },
  reverb: { kind: 'reverb', name: 'Reverb', group: 'Space', shape: 'compact', color: '#2e2e31', ink: '#e9e9ee', finish: 'sparkle', about: 'Puts the guitar in a room, a hall, or the metal plates and springs old studios and amps used.', model: 'Boss RV-6', size: [73, 130], knobs: [k('mix', 'Level', 0.35), k('tone', 'Tone', 0.5), k('time', 'Time', 0.45, (v) => `${ROOM(v).toFixed(1)} s`), pick('mode', 'Type', ROOMS, 1)] },
};

/** The order most players start from: filters and dynamics, then drive, then movement, then space. */
export const ORDER: Kind[] = ['wah', 'comp', 'fuzz', 'over', 'dist', 'gate', 'eq', 'phaser', 'chorus', 'flanger', 'trem', 'delay', 'reverb'];

export interface PedalState {
  uid: string;
  kind: Kind;
  on: boolean;
  v: Record<string, number>;
}
let n = 0;
export function makePedal(kind: Kind, v: Record<string, number> = {}, on = true): PedalState {
  return { uid: `${kind}-${Date.now().toString(36)}-${n++}`, kind, on, v: { ...Object.fromEntries(PEDALS[kind].knobs.map((x) => [x.id, x.def])), ...v } };
}

/** Friendly notes about an unusual order. Unusual is allowed: these only explain what it does. */
export function orderNotes(chain: PedalState[]): string[] {
  const at = (ks: Kind[]) => chain.map((p, i) => (ks.includes(p.kind) ? i : -1)).filter((i) => i >= 0);
  const drive = at(['fuzz', 'over', 'dist']), space = at(['delay', 'reverb']), out: string[] = [];
  if (drive.length && space.some((i) => i < Math.max(...drive))) out.push('An echo or reverb before the drive gets distorted too. Great for a wall of sound, messy for clear riffs.');
  const wah = at(['wah']), gate = at(['gate']);
  if (wah.length && drive.length && wah[0] > drive[0]) out.push('Wah after the drive sweeps harder, more like a synth. Before the drive it sounds more vocal.');
  if (gate.length && drive.length && gate[0] < Math.min(...drive)) out.push('A gate works best after the drive, where the noise is made.');
  const rev = at(['reverb']), del = at(['delay']);
  if (rev.length && del.length && rev[0] < del[0]) out.push('Reverb before delay repeats the whole room. The other way round keeps echoes clearer.');
  return out;
}

export interface Suggestion {
  pedal: PedalState;
  why: string;
  sure: 'likely' | 'possible';
}
/** Turns what the ear heard into a pedal chain with knob positions. */
export function suggestChain(t: ToneRead): Suggestion[] {
  const out: Suggestion[] = [];
  const add = (kind: Kind, v: Record<string, number>, why: string, sure: Suggestion['sure'] = 'likely') => out.push({ pedal: makePedal(kind, v), why, sure });
  const bright = Math.max(0.2, Math.min(0.8, inv(300, 3000)(Math.max(300, t.bright))));
  const played = t.sections.filter((x): x is number => x != null);
  const peak = Math.max(t.drive, ...played);
  if (t.squash > 0.72 && peak < 0.45) add('comp', { sus: Math.min(0.8, t.squash * 0.8) }, 'Notes hold an even level after the pick', 'possible');
  if (peak >= 0.82) add('fuzz', { gain: 0.75, tone: bright }, 'The wave is almost square, with very little pick attack left', 'possible');
  else if (peak >= 0.58) add('dist', { gain: Math.min(0.9, (peak - 0.35) * 1.6), tone: bright }, 'Strong, even clipping');
  else if (peak >= 0.27) add('over', { gain: Math.max(0.15, (peak - 0.2) * 1.9), tone: bright }, 'Soft clipping that still follows the picking');
  if (peak >= 0.66) add('gate', { thr: 0.3 }, 'Keeps this much gain quiet between notes', 'possible');
  if (t.move?.kind === 'tremolo') add('trem', { rate: inv(1.5, 12)(t.move.rate), depth: Math.max(0.3, t.move.depth) }, `The volume pulses ${t.move.rate} times a second`, t.move.sure);
  if (t.move?.kind === 'chorus') add('chorus', { depth: 0.35 + t.move.depth * 0.4 }, 'Left and right drift apart. This could also be two guitar takes', 'possible');
  if (t.delay) add('delay', { time: inv(60, 1200)(t.delay.ms), mix: Math.max(0.2, Math.min(0.6, t.delay.level * 0.7)), fb: 0.3 }, `An echo returns after ${t.delay.ms} ms`, t.delay.sure);
  if (t.reverb) add('reverb', { time: inv(0.4, 8)(t.reverb.seconds), mix: Math.min(0.55, 0.2 + t.reverb.seconds * 0.07) }, `Notes fade over about ${t.reverb.seconds} s`, t.reverb.sure);
  return out;
}
