// Boards to start from: a few common sounds, and rigs that published interviews and guides describe.
import catalog from '../gear/catalog.json';
import { makePedal, type Kind, type PedalState } from './pedals';

const KIND: Record<string, Kind> = { compressor: 'comp', overdrive: 'over', distortion: 'dist', fuzz: 'fuzz', wah: 'wah', gate: 'gate', eq: 'eq', phaser: 'phaser', chorus: 'chorus', flanger: 'flanger', tremolo: 'trem', delay: 'delay', reverb: 'reverb' };
export const kindOf = (name: string): Kind | undefined => KIND[name];

export interface Preset {
  id: string;
  name: string;
  sub: string;
  note: string;
  src?: string;
  kinds: Kind[];
  make: () => PedalState[];
}
type Setup = [Kind, Record<string, number>?, boolean?][];
const start = (id: string, name: string, note: string, setup: Setup): Preset => ({ id, name, sub: 'Starting point', note, kinds: setup.map(([k]) => k), make: () => setup.map(([k, v, on]) => makePedal(k, v, on ?? true)) });

export const STARTERS: Preset[] = [
  start('clean', 'Clean and wide', 'For picked chords and arpeggios.', [['comp', { sus: 0.4 }], ['chorus', { depth: 0.4, mix: 0.45 }], ['delay', { time: 0.6, mix: 0.25, fb: 0.25 }], ['reverb', { mix: 0.35, time: 0.45 }]]),
  start('lead', 'Singing lead', 'Long notes that cut through a band.', [['comp', { sus: 0.45 }], ['over', { gain: 0.62, tone: 0.55 }], ['delay', { time: 0.65, mix: 0.3, fb: 0.3 }], ['reverb', { mix: 0.25, time: 0.4 }]]),
  start('heavy', 'Tight and heavy', 'Low riffs with silent gaps.', [['over', { gain: 0.15, tone: 0.65, level: 0.65 }], ['dist', { gain: 0.7, tone: 0.5 }], ['gate', { thr: 0.42, decay: 0.15 }], ['eq', { b100: 0.6, b400: 0.38, b3200: 0.6 }]]),
  start('dream', 'Dream wash', 'Slow chords that melt into each other.', [['fuzz', { gain: 0.35, tone: 0.4, level: 0.4 }], ['trem', { rate: 0.45, depth: 0.35 }], ['delay', { time: 0.75, mix: 0.45, fb: 0.5 }], ['reverb', { mix: 0.6, time: 0.75, tone: 0.45 }]]),
];

// Settings only where the source states them. Everything else starts at the pedal's own default.
const STATED: Record<string, Partial<Record<Kind, Record<string, number>>>> = {
  'summers-walking-on-the-moon': { delay: { time: Math.log(330 / 60) / Math.log(20), fb: 0.06 } },
};
export const RIGS: Preset[] = catalog.rigs.map((r) => {
  const kinds = r.chain.map(kindOf).filter((k): k is Kind => !!k);
  return { id: r.id, name: r.artist, sub: r.song, note: r.note, src: r.src, kinds, make: () => kinds.map((k) => makePedal(k, STATED[r.id]?.[k] ?? {})) };
});
