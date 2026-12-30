// How each pedal is built. Sizes are in centimetres and follow the real pedals: case, knob positions, switch, light and sockets
// were measured from the photos and dimensions on pedalplayground.com. Everything here is drawn from scratch.
import { PEDALS, stepOf, type Kind, type PedalDef, type PedalState } from '../fx/pedals';
import { ident, move, mul, point, rotX, rotY, rotZ, scale, sub, times, type M4, type V3 } from './math';
import { lathe, roundedBox, type Mesh } from './mesh';

export interface Look {
  color: V3;
  metal: number;
  rough: number;
  pattern?: number; // 1 ribs across, 2 brushed metal, 3 glossy paint, 4 the board, 5 ribs lengthways, 6 metal flakes, 7 bumpy
  bump?: number; // how rough pattern 7 feels
  glow?: number;
}
export interface Part {
  mesh: string;
  look: Look;
  at: M4;
  print?: string; // key of the lettering on its top face
  size?: [number, number]; // width and depth that lettering covers
}
type Cap = 'silver' | 'teeth' | 'glossy' | 'large' | 'slim';
export interface KnobSpot {
  id: string;
  x: number;
  z: number;
  r: number;
  kind: 'knob' | 'slider' | 'treadle' | 'button' | 'flip';
  cap: Cap;
  steps?: string[];
}
export interface Shape {
  w: number;
  d: number;
  h: number; // height of the face the knobs stand on, at the back
  front: number; // and at the front edge
  reach: number; // how high the solid part goes, for pointing at it
  tall: number; // highest point, knobs included
  knobs: KnobSpot[];
  foot: { x: number; y: number; z: number; r: number };
  led: { x: number; z: number; r: number };
  hue: V3; // colour of the light
  back: boolean; // sockets on the back edge instead of the sides
  jack: V3; // the right-hand socket
}

const srgb = (hex: string): V3 => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2)) as V3;
const BLACK: Look = { color: srgb('#111113'), metal: 0, rough: 0.34 };
const MATTE: Look = { color: srgb('#1c1c1e'), metal: 0, rough: 0.55 };
const GLOSSY: Look = { color: srgb('#0a0a0b'), metal: 0, rough: 0.1 };
const RUBBER: Look = { color: srgb('#161618'), metal: 0, rough: 0.8, pattern: 7, bump: 0.12 };
const CHROME: Look = { color: srgb('#dfe2e6'), metal: 1, rough: 0.14 };
const STEEL: Look = { color: srgb('#9a9da3'), metal: 1, rough: 0.35 };
const ALU: Look = { color: srgb('#cfd1d6'), metal: 1, rough: 0.3 };
const GOLD: Look = { color: srgb('#d3b066'), metal: 1, rough: 0.3 };
const WHITE: Look = { color: srgb('#f1f0ea'), metal: 0, rough: 0.45 };
const RED: V3 = [1, 0.1, 0.045], BLUE: V3 = [0.35, 0.62, 1];

// The compact pedal: a low case with the knobs, and a hinged plate over the front two thirds that you step on.
const PLATE = { w: 7.06, d: 8.45, h: 2.45, front: 1.25, y: 1.85, z: 2.1 };
// The screamer: the same idea, but only the metal treadle inside the black frame moves.
const BLOCK = { w: 7, d: 7.9, h: 2.1, front: 1.2, y: 1.8, z: 2.25 };
const WAH = { taper: 0.81, treadZ: 0.33, y: 4.75 };

export const MESHES: Record<string, () => Mesh> = {
  compact: () => roundedBox(6.9, 12.6, 3.8, 0.42, 0.2, 2.6 / 3.8),
  plate: () => roundedBox(PLATE.w, PLATE.d, PLATE.h, 0.42, 0.22, PLATE.front / PLATE.h),
  padRim: () => roundedBox(6.24, 4.28, 0.1, 0.3, 0.05),
  pad: () => roundedBox(5.94, 3.98, 0.24, 0.26, 0.1),
  panel: () => roundedBox(6.3, 4.05, 0.07, 0.16, 0.03),
  slot: () => roundedBox(0.17, 2.8, 0.03, 0.08, 0.01),
  slider: () => roundedBox(0.52, 0.8, 0.6, 0.25, 0.14),
  screamer: () => roundedBox(6.9, 12.4, 3.6, 0.6, 0.3, 2.6 / 3.6),
  block: () => roundedBox(BLOCK.w, BLOCK.d, BLOCK.h, 0.6, 0.32, BLOCK.front / BLOCK.h),
  frame: () => roundedBox(5.6, 6.4, 0.12, 0.34, 0.06),
  badge: () => roundedBox(5.06, 2.4, 0.1, 0.1, 0.03),
  tread: () => roundedBox(4.8, 3.1, 0.34, 0.16, 0.08),
  box: () => roundedBox(6.15, 11.4, 3.1, 0.42, 0.28),
  big: () => roundedBox(14, 17.4, 5.2, 0.26, 0.12, 0.6),
  medium: () => roundedBox(9.9, 12.1, 3.1, 0.55, 0.32),
  wah: () => roundedBox(10.2, 25.4, 3.4, 1.9, 0.5, 2.5 / 3.4, WAH.taper),
  wahTread: () => roundedBox(8.7, 23.5, 0.9, 1.35, 0.32, 1, WAH.taper),
  wahPad: () => roundedBox(7.6, 21.2, 0.24, 0.5, 0.1, 1, WAH.taper),
  post: () => lathe([[0, 0], [0.55, 0], [0.55, 2.4], [0, 2.4]], 20),
  // Knobs, one unit wide. Each family of pedals has its own.
  silver: () => lathe([[1, 0], [1, 0.3], [0.95, 0.42], [0.9, 1.05], [0.84, 1.17], [0.74, 1.21], [0, 1.21]], 40, 12, 0.08),
  teeth: () => lathe([[1, 0], [1, 0.55], [0.96, 0.62], [0.82, 0.64], [0.8, 1.05], [0.74, 1.12], [0, 1.12]], 40, 14, 0.13),
  glossy: () => lathe([[1, 0], [1, 0.24], [0.965, 0.4], [0.93, 0.82], [0.86, 0.98], [0.72, 1.06], [0, 1.08]], 40, 8, 0.075),
  large: () => lathe([[1, 0], [1, 0.16], [0.94, 0.22], [0.91, 0.9], [0.85, 1.0], [0, 1.02]], 40, 26, 0.03),
  slim: () => lathe([[1, 0], [1, 0.45], [0.9, 0.56], [0.82, 1.7], [0.74, 1.84], [0, 1.86]], 40, 14, 0.06),
  cap: () => lathe([[0.6, 0], [0.6, 0.05], [0.54, 0.11], [0, 0.13]], 40),
  mark: () => roundedBox(0.15, 1, 0.05, 0.06, 0.02),
  button: () => lathe([[1, 0], [1, 1], [0.86, 1.25], [0, 1.32]], 28),
  lever: () => lathe([[0.26, 0], [0.2, 0.3], [0.34, 1.5], [0.24, 1.76], [0, 1.8]], 20),
  stomp: () => lathe([[0.86, 0], [0.86, 0.32], [0.8, 0.4], [0.56, 0.42], [0.56, 1.05], [0.52, 1.17], [0.4, 1.24], [0, 1.27]], 36),
  nut: () => lathe([[1.02, 0], [1.02, 0.26], [0.95, 0.32], [0, 0.32]], 6),
  led: () => lathe([[0.27, 0], [0.27, 0.2], [0.22, 0.33], [0.12, 0.41], [0, 0.43]], 20),
  bezel: () => lathe([[0.42, 0], [0.42, 0.13], [0.34, 0.18], [0.28, 0.12]], 24),
  bolt: () => lathe([[0.36, 0], [0.34, 0.08], [0.2, 0.17], [0, 0.19]], 20),
  screw: () => lathe([[0.52, 0], [0.52, 0.42], [0.46, 0.5], [0, 0.5]], 30, 16, 0.08),
  jack: () => lathe([[0.6, 0], [0.6, 0.22], [0.5, 0.26], [0.5, 0.42], [0.34, 0.42], [0.3, 0.2], [0, 0.2]], 24),
  plug: () => lathe([[0, 0], [0.3, 0], [0.3, 0.3], [0.62, 0.35], [0.66, 0.45], [0.66, 1], [0.58, 1.14], [0, 1.16]], 24),
  board: () => roundedBox(1, 1, 1, 0.02, 0.01), // replaced for each layout
};

type Spot = [x: number, z: number, r: number, cap?: Cap | 'button' | 'flip' | 'slider' | 'treadle'];
const TWO: [Spot, Spot] = [[-1.68, -4.7, 1], [1.68, -4.7, 1]];
/** Where the controls stand on the real pedal. Controls that are missing here only exist in the side panel. */
const SPOTS: Record<Kind, Record<string, Spot>> = {
  wah: { pos: [0, WAH.treadZ, 4, 'treadle'] },
  comp: { level: [-1.47, -3.55, 1.32, 'glossy'], sus: [1.47, -3.55, 1.32, 'glossy'] },
  fuzz: { level: [-4.42, -6.15, 1.28, 'large'], tone: [0, -6.15, 1.28, 'large'], gain: [4.42, -6.15, 1.28, 'large'] },
  over: { gain: [-1.9, -4.72, 1.08, 'teeth'], tone: [0, -3.4, 0.92, 'teeth'], level: [1.9, -4.72, 1.08, 'teeth'] },
  dist: { tone: TWO[0], level: [0, -3.05, 0.68], gain: TWO[1] },
  gate: { thr: [-0.82, -4.42, 0.62, 'slim'], decay: [0.82, -4.42, 0.62, 'slim'], mode: [2.44, -4.42, 0.62, 'slim'] },
  eq: { ...Object.fromEntries(PEDALS.eq.knobs.slice(0, 7).map((k, i) => [k.id, [-2.4 + i * 0.68, -3.93, 0.4, 'slider']])), level: [2.52, -3.93, 0.4, 'slider'] },
  phaser: { rate: [0, -3.6, 1.34, 'glossy'] },
  chorus: { rate: TWO[0], depth: TWO[1] },
  flanger: { fb: [-2.8, -3.65, 0.95, 'large'], depth: [0, -3.65, 0.95, 'large'], rate: [2.8, -3.65, 0.95, 'large'], matrix: [0, -1.35, 0.42, 'flip'] },
  trem: { rate: TWO[0], wave: [0, -3.05, 0.68], depth: TWO[1] },
  delay: { mix: [0, -4.33, 1, 'glossy'], fb: [-1.95, -2.42, 1, 'glossy'], time: [1.95, -2.42, 1, 'glossy'], mod: [-1.95, -4.75, 0.28, 'button'] },
  reverb: { mix: [-2.4, -4.2, 0.6, 'slim'], tone: [-0.8, -4.2, 0.6, 'slim'], time: [0.8, -4.2, 0.6, 'slim'], mode: [2.4, -4.2, 0.6, 'slim'] },
};
const KIND = { button: 'button', flip: 'flip', slider: 'slider', treadle: 'treadle' } as const;
export function shapeOf(def: PedalDef): Shape {
  const knobs: KnobSpot[] = def.knobs.filter((k) => SPOTS[def.kind][k.id]).map((k) => {
    const [x, z, r, cap = 'silver'] = SPOTS[def.kind][k.id];
    return { id: k.id, x, z, r, kind: KIND[cap as keyof typeof KIND] ?? 'knob', cap: (cap in KIND ? 'silver' : cap) as Cap, steps: k.steps };
  });
  const base = { knobs, hue: RED, back: false };
  switch (def.shape) {
    case 'compact':
      return { ...base, w: 7.06, d: 12.6, h: 3.8, front: 2.6, reach: 4.4, tall: 5.2, foot: { x: 0, y: 3.8, z: 3.77, r: 2.7 }, led: def.kind === 'eq' ? { x: 2.05, z: -5.5, r: 0.6 } : { x: 0, z: -5.5, r: 0.72 }, jack: [3.45, 1.22, -1] };
    case 'screamer':
      return { ...base, w: 7, d: 12.4, h: 3.6, front: 2.6, reach: 4.2, tall: 5, foot: { x: 0, y: 3.7, z: 3.77, r: 2.3 }, led: { x: 0, z: -5.45, r: 0.8 }, jack: [3.45, 1.15, -0.4] };
    case 'box':
      return { ...base, w: 6.15, d: 11.4, h: 3.1, front: 3.1, reach: 3.5, tall: 4.6, foot: { x: 0, y: 4, z: 2.5, r: 0.88 }, led: { x: 0, z: 0.95, r: 0.95 }, hue: def.kind === 'delay' ? BLUE : RED, jack: [3.07, 1.65, -0.35] };
    case 'big':
      return { ...base, w: 14, d: 17.4, h: 5.2, front: 3.12, reach: 5.6, tall: 6.4, foot: { x: 0, y: 4.6, z: 4.85, r: 0.95 }, led: { x: -2.2, z: -4.42, r: 0.95 }, back: true, jack: [4.2, 3, -8.7] };
    case 'medium':
      return { ...base, w: 9.9, d: 12.1, h: 3.1, front: 3.1, reach: 3.5, tall: 4.4, foot: { x: 0, y: 4, z: 3.05, r: 0.88 }, led: { x: 0, z: 0.75, r: 0.72 }, jack: [4.95, 1.65, -0.5] };
    case 'wah':
      return { ...base, w: 10.2, d: 25.4, h: 3.4, front: 2.5, reach: 6, tall: 7, foot: { x: 0, y: 5.6, z: -9, r: 2.2 }, led: { x: 0, z: -11.98, r: 0.55 }, jack: [4.62, 1.5, -1.1] };
  }
}
const slab = (d: number, h: number, front: number, x: number, z: number, lift: number): M4 => times(move(x, front + (h - front) * (0.5 - z / d), z), rotX(Math.atan2(h - front, d)), move(0, lift, 0));
/** Stands something on a pedal's top face, tilted with it. */
export const on = (s: Shape, x: number, z: number, lift = 0): M4 => slab(s.d, s.h, s.front, x, z, lift);
const TRAVEL = 2.1;
/** Where a control's cap is, for pointing at it on screen. */
export function spotAt(s: Shape, k: KnobSpot, v: number): V3 {
  if (k.kind === 'treadle') return point(treadAt(v), [0, 1, 0]);
  if (k.kind === 'slider') return point(on(s, k.x, k.z + (0.5 - v) * TRAVEL), [0, 0.6, 0]);
  return point(on(s, k.x, k.z), [0, k.kind === 'knob' ? k.r * (k.cap === 'slim' ? 1.8 : 1.1) : k.kind === 'flip' ? 0.7 : 0.3, 0]);
}
// Toe down (far end low) is 1, heel down is 0.
const treadAt = (v: number, press = 0) => times(move(0, WAH.y, 0), rotX(0.18 - 0.28 * v - press * 0.03), move(0, 0, WAH.treadZ));
/** How far a knob is turned, in radians. Ordinary knobs run from 7 to 5 o'clock, named positions sit closer together. */
export function turn(v: number, steps?: string[]) {
  const far = steps ? (steps.length > 2 ? 60 : 32) : 150;
  return ((far - 2 * far * (steps ? stepOf(steps, v) / (steps.length - 1) : v)) * Math.PI) / 180;
}

const FINISH: Record<PedalDef['finish'], Partial<Look>> = {
  gloss: { metal: 0.1, rough: 0.3, pattern: 3 },
  bumpy: { metal: 0.05, rough: 0.28, pattern: 7, bump: 0.6 },
  sparkle: { metal: 0.35, rough: 0.34, pattern: 6 },
  steel: { metal: 0.9, rough: 0.36, pattern: 2 },
  crinkle: { metal: 0.1, rough: 0.5, pattern: 7, bump: 0.29 },
};

/** Every piece of a pedal, placed. `press` runs 0..1 while the switch is held down, `lit` fades the light. */
export function partsOf(p: PedalState, press = 0, lit = p.on ? 1 : 0): Part[] {
  const def = PEDALS[p.kind], s = shapeOf(def), out: Part[] = [];
  const paint = { color: srgb(def.color), ...FINISH[def.finish] } as Look;
  const add = (mesh: string, look: Look, at: M4, print?: string, size?: [number, number]) => out.push({ mesh, look, at, print, size });

  if (def.shape === 'compact') {
    add('compact', paint, ident(), `${p.kind}:top`, [6.9, 12.6]);
    if (p.kind === 'eq' || p.kind === 'gate') add('panel', { ...BLACK, rough: 0.42 }, on(s, 0, -4.06), `${p.kind}:panel`, [6.3, 4.05]);
    if (p.kind === 'reverb') add('panel', { color: srgb('#b9aea2'), metal: 0.85, rough: 0.38, pattern: 2 }, on(s, 0, -4.06), 'reverb:panel', [6.3, 4.05]);
    const plate = times(move(0, PLATE.y, PLATE.z - PLATE.d / 2), rotX(press * 0.04), move(0, 0, PLATE.d / 2));
    add('plate', paint, plate, `${p.kind}:plate`, [PLATE.w, PLATE.d]);
    const face = times(plate, slab(PLATE.d, PLATE.h, PLATE.front, 0, 1.67, 0));
    add('padRim', { ...BLACK, rough: 0.6 }, face);
    add('pad', RUBBER, face, 'any:pad', [5.94, 3.98]);
    add('screw', BLACK, times(move(0, 1.25, 6.22), rotX(Math.PI / 2)));
  } else if (def.shape === 'screamer') {
    add('screamer', paint, ident(), `${p.kind}:top`, [6.9, 12.4]);
    const block = move(0, BLOCK.y, BLOCK.z), face = (z: number, lift: number) => times(block, slab(BLOCK.d, BLOCK.h, BLOCK.front, 0, z, lift));
    add('block', paint, block);
    add('frame', { ...BLACK, rough: 0.5 }, face(0.35, 0));
    add('badge', { color: srgb('#c3c6ca'), metal: 0.7, rough: 0.42 }, face(-1.42, 0.08), `${p.kind}:badge`, [5.06, 2.4]);
    add('tread', { color: srgb('#cdd0d4'), metal: 0.85, rough: 0.36, pattern: 1 }, times(face(1.5 - 1.55, 0.08), rotX(press * 0.06), move(0, 0, 1.55)));
  } else if (def.shape === 'wah') {
    add('wah', paint, ident());
    [-2.6, 2.6].forEach((x) => add('post', STEEL, move(x, 2.3, 0)));
    const t = treadAt(p.v.pos ?? 0.5, press);
    add('wahTread', { ...paint, color: srgb('#2b2b2e'), metal: 0.45 }, t);
    add('wahPad', { ...RUBBER, pattern: 5 }, times(t, move(0, 0.86, 0.47)), 'wah:pad', [7.6, 21.2]);
  } else {
    // The medium case is bare metal with a printed face.
    add(def.shape, def.shape === 'medium' ? { color: srgb('#dcdde1'), metal: 0.25, rough: 0.35, pattern: 3 } : paint, ident(), `${p.kind}:top`, [s.w, s.d]);
    if (def.shape === 'big') for (const x of [-6.45, 6.45]) for (const z of [-4.5, 4.1]) {
      add('bolt', CHROME, on(s, x, z));
      [0.7, 0.7 + Math.PI / 2].forEach((a) => add('mark', BLACK, times(on(s, x, z, 0.15), rotY(a), scale(0.45, 0.9, 0.42))));
    }
  }

  for (const k of s.knobs) {
    const v = p.v[k.id] ?? 0.5, seat = on(s, k.x, k.z);
    if (k.kind === 'treadle') continue;
    if (k.kind === 'slider') {
      add('slot', { color: srgb('#000000'), metal: 0, rough: 0.9 }, on(s, k.x, k.z, 0.05));
      add('slider', { ...WHITE, color: srgb('#efe8d2') }, on(s, k.x, k.z + (0.5 - v) * TRAVEL, 0.08));
      continue;
    }
    if (k.kind === 'button') {
      const down = v > 0.5;
      add('bezel', STEEL, times(seat, scale(0.9)));
      add('button', { ...WHITE, glow: 0 }, times(seat, scale(k.r), move(0, down ? -0.5 : 0, 0)));
      add('led', { color: srgb('#8f9aa8'), metal: 0, rough: 0.25, glow: down && p.on ? 1 : 0 }, times(on(s, k.x, k.z + 0.78, 0.02), scale(0.55)));
      continue;
    }
    if (k.kind === 'flip') {
      add('nut', STEEL, times(seat, scale(k.r)));
      add('lever', CHROME, times(seat, move(0, 0.08, 0), rotZ(v > 0.5 ? -0.42 : 0.42), scale(k.r)));
      continue;
    }
    const at = times(seat, rotY(turn(v, k.steps)), scale(k.r));
    const line = (look: Look, y: number, from: number, to: number, wide = 1) => add('mark', look, times(at, move(0, y, -(from + to) / 2), scale(wide, 1, to - from)));
    if (k.cap === 'silver') {
      add('silver', BLACK, at);
      add('cap', p.kind === 'trem' ? GOLD : ALU, times(at, move(0, 1.17, 0)));
      line(WHITE, 1.185, 0.58, 0.86);
    } else if (k.cap === 'teeth') {
      add('teeth', MATTE, at);
      add('cap', ALU, times(at, move(0, 1.08, 0), scale(1.18, 1, 1.18)));
      line(BLACK, 1.17, 0.2, 0.66, 0.8);
      line(WHITE, 0.6, 0.84, 0.97);
    } else if (k.cap === 'glossy') {
      add('glossy', GLOSSY, at);
      line(WHITE, 1.05, 0.05, 0.8, 0.8);
    } else if (k.cap === 'large') {
      add('large', MATTE, at);
      line(WHITE, 0.99, 0.4, 0.84, 0.8);
    } else {
      add('slim', { ...BLACK, rough: 0.42 }, at);
      if (p.kind === 'gate') add('cap', { ...WHITE, rough: 0.3 }, times(at, move(0, 1.82, 0), scale(1.22, 1.4, 1.22)));
      line(p.kind === 'gate' ? BLACK : WHITE, p.kind === 'gate' ? 1.98 : 1.83, 0.02, 0.72, 1.3);
    }
  }
  if (def.shape === 'box' || def.shape === 'big' || def.shape === 'medium') {
    const f = on(s, s.foot.x, s.foot.z);
    add('nut', STEEL, times(f, scale(0.86)));
    add('stomp', CHROME, times(f, move(0, 0.1 - press * 0.28, 0), scale(0.9)));
  }
  const led = on(s, s.led.x, s.led.z);
  add('bezel', def.shape === 'box' || def.shape === 'big' ? BLACK : STEEL, times(led, scale(s.led.r)));
  add('led', { color: s.hue === BLUE ? srgb('#5b6b7c') : srgb('#7a1410'), metal: 0, rough: 0.25, glow: lit }, times(led, move(0, 0.03, 0), scale(s.led.r)));
  for (const side of [1, -1] as const) {
    const j = jackAt(s, side);
    add('jack', def.shape === 'wah' ? BLACK : CHROME, times(move(...sub(j.at, mul(j.dir, 0.08))), facing(j.dir)));
  }
  return out;
}
export const ledAt = (s: Shape): V3 => point(on(s, s.led.x, s.led.z), [0, 0.3 * s.led.r, 0]);
/** A socket and the way it points. The right-hand one is the output, so the board reads left to right like the chain above it. */
export const jackAt = (s: Shape, side: 1 | -1): { at: V3; dir: V3 } => ({ at: [side * s.jack[0], s.jack[1], s.jack[2]], dir: s.back ? [0, 0, -1] : [side, 0, 0] });
/** Turns something that stands upright so that it points along `dir` instead. */
export const facing = (dir: V3): M4 => (dir[2] ? rotX(-Math.PI / 2) : rotZ((-dir[0] * Math.PI) / 2));
export const KINDS = Object.keys(PEDALS) as Kind[];
