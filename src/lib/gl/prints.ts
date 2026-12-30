// Lettering printed on the pedals, drawn once per pedal. The layout follows the real pedals, but the words are
// plain descriptions and the badge is Riffscan's own: no brand logos.
import { PEDALS, ROOMS, type Kind } from '../fx/pedals';
import { shapeOf, turn } from './models';

const PX = 64; // pixels per centimetre
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif", WIDE = 'Outfit, sans-serif', BLOCK = "'Arial Black', Impact, sans-serif";
const SIZE: Record<string, [number, number]> = { plate: [7.06, 8.45], panel: [6.3, 4.05], pad: [5.94, 3.98], badge: [5.06, 2.4] };
/** The browser only loads the font weights a page uses, so ask for the ones printed on the pedals. */
export const lettering = () => Promise.all([400, 500, 600, 800].map((w) => document.fonts?.load(`${w} 20px Outfit`))).catch(() => {});

interface Type {
  font?: string;
  weight?: number | string;
  color?: string;
  max?: number; // squeeze to this width
  wide?: number; // stretch sideways
  align?: CanvasTextAlign;
  turn?: number; // quarter turns
  line?: [string, number]; // outline colour and width
}

export function drawPrint(key: string): HTMLCanvasElement {
  const [kind, part] = key.split(':') as [Kind, string];
  const def = PEDALS[kind] ?? PEDALS.dist, s = shapeOf(def);
  const [w, d] = kind === 'wah' ? [7.6, 21.2] : (SIZE[part] ?? [def.shape === 'compact' || def.shape === 'screamer' ? 6.9 : s.w, s.d]);
  const c = document.createElement('canvas');
  c.width = Math.round(w * PX);
  c.height = Math.round(d * PX);
  const g = c.getContext('2d')!;
  g.scale(PX, PX);
  g.translate(w / 2, d / 2);
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const text = (t: string, x: number, y: number, size: number, o: Type = {}) => {
    g.save();
    g.translate(x, y);
    if (o.turn) g.rotate((o.turn * Math.PI) / 2);
    g.scale(0.01, 0.01); // small font sizes are rounded by some browsers
    g.font = `${o.weight ?? 700} ${size * 100}px ${o.font ?? SANS}`;
    g.textAlign = o.align ?? 'center';
    const k = o.wide ?? 1, len = (g.measureText(t).width / 100) * k;
    g.scale(k * (o.max && len > o.max ? o.max / len : 1), 1);
    if (o.line) { g.strokeStyle = o.line[0]; g.lineWidth = o.line[1] * 100; g.strokeText(t, 0, 0); }
    g.fillStyle = o.color ?? def.ink;
    g.fillText(t, 0, 0);
    g.restore();
  };
  const box = (x: number, y: number, bw: number, bh: number, r: number | number[]) => { g.beginPath(); g.roundRect(x, y, bw, bh, r); };
  const line = (pts: [number, number][], width: number, color = def.ink) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    pts.forEach(([x, y]) => g.lineTo(x, y));
    g.stroke();
  };
  const label = (id: string) => def.knobs.find((k) => k.id === id)!.label.toUpperCase();
  const spot = (id: string) => s.knobs.find((k) => k.id === id)!;
  /** Dots at the ends and the middle of a knob's travel. */
  const dots = (id: string, color = def.ink) => {
    const k = spot(id);
    [0, 0.5, 1].forEach((v) => {
      const a = -turn(v) - Math.PI / 2;
      g.fillStyle = color;
      g.beginPath();
      g.arc(k.x + Math.cos(a) * (k.r + 0.2), k.z + Math.sin(a) * (k.r + 0.2), 0.075, 0, 7);
      g.fill();
    });
  };
  /** Riffscan's own badge, where the maker's logo sits on the real one. */
  const badge = (y: number) => {
    g.strokeStyle = def.ink;
    g.lineWidth = 0.1;
    box(-1.62, y - 0.58, 3.24, 1.16, 0.3);
    g.stroke();
    text('RIFFSCAN', 0, y + 0.03, 0.62, { font: WIDE, weight: 800, wide: 1.2, max: 2.8 });
  };
  const arrow = (x: number, y: number, color = def.ink) => {
    line([[x, y], [x + 0.46, y]], 0.09, color);
    line([[x + 0.26, y - 0.2], [x + 0.48, y], [x + 0.26, y + 0.2]], 0.09, color);
  };

  if (part === 'pad') {
    if (kind === 'wah') {
      // Raised words down both sides, like the real treadle.
      for (const [t, x] of [['INSTRUMENT', -2.85], ['AMPLIFIER', 2.85]] as const) {
        g.strokeStyle = 'rgba(255,255,255,.16)';
        g.lineWidth = 0.05;
        box(x - 0.36, -3.4, 0.72, 6.8, 0.08);
        g.fillStyle = '#121214';
        g.fill();
        g.stroke();
        [...t].forEach((q, i) => text(q, x, (i - (t.length - 1) / 2) * 0.64, 0.5, { color: 'rgba(255,255,255,.3)' }));
      }
    } else {
      text('RIFFSCAN', 0.02, -1.06, 0.62, { font: WIDE, weight: 800, wide: 1.45, color: 'rgba(0,0,0,.9)' });
      text('RIFFSCAN', 0, -1.1, 0.62, { font: WIDE, weight: 800, wide: 1.45, color: 'rgba(150,150,158,.2)' });
    }
  } else if (part === 'plate') {
    arrow(-3.15, -3.35);
    text('INPUT', -2.56, -3.33, 0.4, { align: 'left' });
    arrow(2.68, -3.35);
    text('OUTPUT', 2.56, -3.33, 0.4, { align: 'right' });
    const name: Type = { font: WIDE, weight: 600, wide: 1.34, align: 'left' };
    if (kind === 'gate') {
      text('Noise', -2.55, -2.1, 0.86, name);
      text('Suppressor', 2.65, -1.25, 0.86, { ...name, align: 'right', max: 4.9 });
    } else text({ eq: 'Equalizer', dist: 'Distortion', chorus: 'Chorus', trem: 'Tremolo', reverb: 'Reverb' }[kind as string] ?? def.name, -2.7, -1.65, 1.18, { ...name, max: 5.4 });
  } else if (part === 'panel') {
    const ink = kind === 'reverb' ? '#1c1916' : '#f3efe4', oz = 4.06; // the panel's own middle
    g.translate(0, oz);
    if (kind === 'eq') {
      const xs = s.knobs.map((k) => k.x);
      for (const y of [-1.05, -0.7, -0.35, 0, 0.35, 0.7, 1.05]) line([[-2.72, spot('level').z + y], [2.84, spot('level').z + y]], y ? 0.025 : 0.05, y ? 'rgba(243,239,228,.4)' : ink);
      s.knobs.forEach((k, i) => {
        g.fillStyle = '#111113';
        g.fillRect(k.x - 0.17, k.z - 1.35, 0.34, 2.7);
        text(k.id === 'level' ? 'Level' : def.knobs[i].label, k.x, -5.5, 0.27, { color: ink, max: 0.6 });
      });
      line([[2.05, -5.15], [2.05, -2.7]], 0.04, ink);
      text('+15', xs[0] - 0.5, -5.0, 0.24, { color: ink });
      text('0', xs[0] - 0.55, -3.93, 0.24, { color: ink });
      text('−15', xs[0] - 0.5, -2.9, 0.24, { color: ink });
    } else if (kind === 'gate') {
      text('CHECK', 0, -5.86, 0.24, { color: ink });
      s.knobs.forEach((k) => text(label(k.id), k.x, k.z + 1.12, 0.29, { color: ink, max: 1.5 }));
      for (const id of ['thr', 'decay']) {
        dots(id, ink);
        text('MIN', spot(id).x - 0.42, -2.92, 0.18, { color: ink });
        text('MAX', spot(id).x + 0.42, -2.92, 0.18, { color: ink });
      }
      text('REDUCTION', 1.92, -5.42, 0.21, { color: ink });
      text('MUTE', 2.82, -5.66, 0.21, { color: ink });
      line([[2.82, -5.52], [2.82, -5.12]], 0.03, ink);
      line([[2.06, -5.28], [2.06, -5.12]], 0.03, ink);
    } else {
      text('CHECK', 0, -5.86, 0.24, { color: ink });
      s.knobs.forEach((k) => text(k.id === 'mode' ? 'TYPE' : label(k.id), k.x, k.z + 1.2, 0.3, { color: ink, max: 1.4 }));
      for (const id of ['mix', 'tone', 'time']) dots(id, ink);
      // The four types, each with a line to its place on the knob.
      const k = spot('mode');
      ROOMS.forEach((r, i) => {
        const a = -turn(i / 3, ROOMS) - Math.PI / 2, x = k.x + Math.cos(a) * 0.72, y = k.z + Math.sin(a) * 0.72, ty = [-4.95, -5.3, -5.6, -5.88][i];
        if (i < 2) { text(r.toUpperCase(), k.x - 0.55, ty, 0.2, { color: ink, align: 'right' }); line([[k.x - 0.5, ty], [k.x - 0.5 + i * 0.12, ty], [x, y]], 0.025, ink); }
        else { text(r.toUpperCase(), k.x + 0.4, ty, 0.2, { color: ink }); line([[k.x + 0.15 + (i - 2) * 0.5, ty + 0.13], [x, y]], 0.025, ink); }
      });
    }
  } else if (part === 'badge') {
    text('Riffscan', 0, -0.52, 0.95, { font: 'Georgia, serif', weight: 'italic 900', wide: 1.1, color: '#1766b3' });
    line([[-2.1, 0.02], [2.1, 0.02]], 0.03, '#f4f5f6');
    text('Overdrive', 0, 0.52, 0.72, { font: WIDE, weight: 500, wide: 1.3, color: '#ffffff', line: ['#6f747a', 0.09], max: 3.8 });
  } else if (def.shape === 'compact') {
    if (kind === 'eq' || kind === 'gate' || kind === 'reverb') return c;
    const big: Type = { font: SANS, wide: 1.1 };
    text('CHECK', 0, -6.02, 0.25);
    s.knobs.forEach((k) => dots(k.id));
    for (const k of s.knobs) if (Math.abs(k.x) > 1) text(label(k.id), k.x, -3.06, 0.46, { ...big, max: 1.7 });
    const mid = s.knobs.find((k) => k.x === 0);
    if (mid) text(label(mid.id), 0, -4.12, 0.32, { ...big, max: 1.4 });
  } else if (def.shape === 'screamer') {
    text('DRIVE', -1.9, -3.2, 0.36, { weight: 600 });
    text('LEVEL', 1.9, -3.2, 0.36, { weight: 600 });
    text('TONE', 0, -4.6, 0.34, { weight: 600 });
  } else if (def.shape === 'box') {
    const small: Type = { weight: 600, wide: 1.1 }, name: Type = { font: WIDE, weight: 400, wide: 1.5, max: 5.2 };
    s.knobs.forEach((k) => k.kind === 'knob' && text(label(k.id), k.x, k.z + k.r + (kind === 'delay' ? 0.24 : 0.36), kind === 'delay' ? 0.29 : 0.33, { ...small, max: 2.5 }));
    const side = kind === 'delay' ? 0.1 : -0.35;
    text('INPUT', -2.62, side, 0.31, { ...small, turn: -1 });
    text('OUTPUT', 2.62, side, 0.31, { ...small, turn: 1 });
    badge(kind === 'delay' ? -0.1 : -0.3);
    if (kind === 'delay') {
      text('MOD', -2.6, -4.38, 0.3, small);
      text('delay', 0, 4.1, 1, name);
      text('analog echo', 0, 4.85, 0.52, name);
    } else text(kind === 'comp' ? 'compressor' : 'phaser', 0, 4.25, 0.98, name);
  } else if (def.shape === 'big') {
    const red = '#c5281c', cap: Type = { font: 'Futura, Outfit, sans-serif', weight: 700 };
    g.strokeStyle = def.ink;
    g.lineWidth = 0.13;
    g.beginPath();
    g.moveTo(-6.15, -3.72);
    g.lineTo(-6.15, -7.7);
    g.arcTo(-6.15, -8.35, -5.5, -8.35, 0.65);
    g.lineTo(5.5, -8.35);
    g.arcTo(6.15, -8.35, 6.15, -7.7, 0.65);
    g.lineTo(6.15, -3.72);
    g.closePath();
    g.stroke();
    text('INPUT', -4.42, -7.85, 0.42, cap);
    text('AMPLIFIER', 4.42, -7.85, 0.42, cap);
    s.knobs.forEach((k) => text(label(k.id), k.x, -4.3, 0.46, cap));
    g.fillStyle = red;
    g.fillRect(-6.2, -3.5, 12.4, 0.26);
    g.fillRect(-6.2, -0.28, 12.4, 0.26);
    // Block letters with a red side, as if cut from wood.
    for (let i = 9; i >= 0; i--) text('BIG FUZZ', i * 0.035, -1.85 + i * 0.035, 2.35, { font: BLOCK, weight: 900, max: 11.6, wide: 1.25, color: red, line: [red, 0.2] });
    text('BIG FUZZ', 0, -1.85, 2.35, { font: BLOCK, weight: 900, max: 11.6, wide: 1.25, color: '#e9e9ea' });
    g.fillStyle = '#121213';
    box(-6.2, 0.1, 12.4, 7, [0, 0, 0.8, 0.8]);
    g.fill();
    // A half moon hangs into the black, with a clipped wave in it: what a fuzz does to a note.
    g.beginPath();
    g.arc(0, -0.05, 2.45, 0, Math.PI);
    g.fillStyle = '#d3d4d7';
    g.fill();
    g.strokeStyle = red;
    g.lineWidth = 0.24;
    g.beginPath();
    g.arc(0, -0.05, 2.33, 0, Math.PI);
    g.stroke();
    g.fillStyle = '#d3d4d7';
    g.fillRect(-2.2, -0.3, 4.4, 0.5);
    g.lineCap = 'round';
    line([[-1.5, 1.1], [-1.15, 0.35], [-0.35, 0.35], [0.3, 1.6], [1.1, 1.6], [1.5, 0.85]], 0.5, red);
    text('Riffscan', 0, 7.85, 0.85, { font: 'Georgia, serif', weight: 'italic 700' });
  } else if (def.shape === 'medium') {
    const x0 = -4.35, y0 = -5.45, W = 8.7, H = 10.9, dark = def.ink, green = def.color;
    box(x0, y0, W, H, 0.55);
    g.fillStyle = green;
    g.fill();
    g.save();
    g.clip();
    // The dark half drops away in one diagonal cut, and the letters swap colour where they cross it.
    const cut = new Path2D();
    [[x0, y0], [x0 + W, y0], [x0 + W, 2.4], [2.9, 2.4], [-2.4, -1.35], [x0, -1.35]].forEach(([x, y], i) => (i ? cut.lineTo(x, y) : cut.moveTo(x, y)));
    cut.closePath();
    g.fillStyle = dark;
    g.fill(cut);
    const word = (color: string) => {
      text('jet', -2.55, -0.35, 1.5, { font: BLOCK, weight: 900, wide: 1.2, color, max: 2.6 });
      text('flanger', 0, 1.35, 1.9, { font: BLOCK, weight: 900, wide: 1.25, color, max: 7.8 });
    };
    word(dark);
    g.clip(cut);
    word(green);
    g.restore();
    g.strokeStyle = green;
    g.lineWidth = 0.1;
    box(x0 + 0.18, y0 + 0.18, W - 0.36, H - 0.36, 0.42);
    g.stroke();
    const small: Type = { font: 'Futura, Outfit, sans-serif', color: '#f3f5f3' };
    s.knobs.forEach((k) => k.kind === 'knob' && text(label(k.id), k.x, k.z + 1.42, 0.36, small));
    text('FILTER', 1.1, -1.5, 0.3, { ...small, align: 'left' });
    text('MATRIX', 1.1, -1.16, 0.3, { ...small, align: 'left' });
    text('OFF', -0.72, -1.33, 0.26, small);
    text('INPUT', -3.98, -0.3, 0.27, { ...small, turn: -1, color: dark });
    text('OUTPUT', 3.98, -0.5, 0.27, { ...small, turn: 1 });
    text('Riffscan', 0, 4.65, 0.72, { font: 'Georgia, serif', weight: 'italic 400' });
  }
  return c;
}
