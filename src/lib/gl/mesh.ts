// Builds the solid shapes pedals are made of: rounded boxes, turned parts such as knobs, and cables.
import { add, cross, mul, norm, sub, type V3 } from './math';

/** Six numbers per corner: position, then the direction the surface faces. */
export interface Mesh {
  v: Float32Array;
  i: Uint16Array;
}
class Maker {
  v: number[] = [];
  i: number[] = [];
  put(p: V3, n: V3) {
    this.v.push(...p, ...n);
    return this.v.length / 6 - 1;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.i.push(a, b, c, a, c, d);
  }
  done = (): Mesh => ({ v: new Float32Array(this.v), i: new Uint16Array(this.i) });
}

/**
 * A box standing on y = 0 with rounded corners and a softened top edge.
 * `front` is the height at the front as a share of `h`, for the sloped top many pedals have.
 * `taper` is the width at the front as a share of `w`, for wah pedals.
 */
export function roundedBox(w: number, d: number, h: number, corner: number, bevel: number, front = 1, taper = 1): Mesh {
  const m = new Maker(), S = 6, B = 5;
  const outline = (inset: number) => {
    const r = Math.max(0.02, corner - inset), hx = w / 2 - inset - r, hz = d / 2 - inset - r;
    const pts: { x: number; z: number; nx: number; nz: number }[] = [];
    for (const [cx, cz, a0] of [[hx, hz, 0], [-hx, hz, 1], [-hx, -hz, 2], [hx, -hz, 3]]) {
      for (let k = 0; k <= S; k++) {
        const a = ((a0 + k / S) * Math.PI) / 2;
        pts.push({ x: cx + r * Math.cos(a), z: cz + r * Math.sin(a), nx: Math.cos(a), nz: Math.sin(a) });
      }
    }
    return pts;
  };
  const lift = (z: number) => front + (1 - front) * (0.5 - z / d), tilt = -(1 - front) / d;
  const put = (x: number, y: number, z: number, n: V3) => {
    const s = lift(z), t = taper + (1 - taper) * (0.5 - z / d);
    return m.put([x * t, y * s, z], norm([n[0] / t, n[1] / s, n[2] - (n[1] * y * tilt) / s + (n[0] * x * (1 - taper)) / d / t]));
  };
  const rings = [{ inset: 0, y: 0, a: 0 }];
  for (let k = 0; k <= B; k++) {
    const a = ((k / B) * Math.PI) / 2;
    rings.push({ inset: bevel * (1 - Math.cos(a)), y: h - bevel + bevel * Math.sin(a), a });
  }
  const ids = rings.map((r) => outline(r.inset).map((p) => put(p.x, r.y, p.z, [p.nx * Math.cos(r.a), Math.sin(r.a), p.nz * Math.cos(r.a)])));
  const n = ids[0].length;
  for (let r = 0; r + 1 < ids.length; r++) for (let k = 0; k < n; k++) m.quad(ids[r][k], ids[r][(k + 1) % n], ids[r + 1][(k + 1) % n], ids[r + 1][k]);
  const top = outline(bevel).map((p) => put(p.x, h, p.z, [0, 1, 0]));
  const mid = put(0, h, 0, [0, 1, 0]);
  for (let k = 0; k < n; k++) m.i.push(mid, top[k], top[(k + 1) % n]);
  return m.done();
}

/** Spins a profile of [radius, height] points around the upright axis. `flutes` cuts grip ridges into it. */
export function lathe(profile: [number, number][], seg = 40, flutes = 0, cut = 0.06): Mesh {
  const m = new Maker();
  const steps = flutes ? flutes * Math.max(6, Math.ceil(72 / flutes)) : seg;
  const slope = profile.slice(1).map(([r, y], i) => norm([y - profile[i][1], -(r - profile[i][0]), 0]));
  const blend = (a: V3, b?: V3) => (b && a[0] * b[0] + a[1] * b[1] > 0.72 ? norm(add(a, b)) : a);
  const ring = (r: number, y: number, n: V3) => {
    const ids: number[] = [];
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const wave = flutes ? 0.5 + 0.5 * Math.cos(a * flutes) : 0;
      const f = 1 - cut * wave * wave, side = flutes ? cut * wave * Math.sin(a * flutes) * flutes : 0;
      ids.push(m.put([r * f * c, y, r * f * s], norm([n[0] * (c + side * s), n[1], n[0] * (s - side * c)])));
    }
    return ids;
  };
  for (let i = 0; i + 1 < profile.length; i++) {
    const a = ring(profile[i][0], profile[i][1], blend(slope[i], slope[i - 1])), b = ring(profile[i + 1][0], profile[i + 1][1], blend(slope[i], slope[i + 1]));
    for (let k = 0; k < steps; k++) m.quad(a[k], a[k + 1], b[k + 1], b[k]);
  }
  return m.done();
}

/** A round cable through the given points, smoothed between them. */
export function cable(pts: V3[], r: number, smooth = 10, seg = 10): Mesh {
  const m = new Maker(), line: V3[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    for (let k = 0; k < smooth; k++) {
      const t = k / smooth;
      line.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t)) as V3);
    }
  }
  line.push(pts[pts.length - 1]);
  let side: V3 = [0, 1, 0], last: number[] = [];
  line.forEach((p, i) => {
    const dir = norm(sub(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)]));
    const u = norm(cross(dir, Math.abs(dir[0] * side[0] + dir[1] * side[1] + dir[2] * side[2]) > 0.98 ? [1, 0, 0.01] : side)), w = cross(u, dir);
    side = w;
    const ids = Array.from({ length: seg }, (_, k) => {
      const a = (k / seg) * Math.PI * 2, n = add(mul(u, Math.cos(a)), mul(w, Math.sin(a)));
      return m.put(add(p, mul(n, r)), n);
    });
    if (last.length) ids.forEach((_, k) => m.quad(last[k], last[(k + 1) % seg], ids[(k + 1) % seg], ids[k]));
    last = ids;
  });
  return m.done();
}
