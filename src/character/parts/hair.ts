import { Geo, clip } from '../../core/geo';
import { V3, add, clamp, cross, curve, dot, lerp, mad, mix3, mul, noise3, norm, path, rng, rot, sstep, sub } from '../../core/math';
import { CHIN, H, headToWorld } from '../spec';
import { skinField, skullShape } from './headField';

/*
 * Tousled modern cut, built from closed lens-section cards ("clumps") that lie on a soft mass around the skull.
 * Everything here is in head units (chin y = 0, crown y = 1, +z forward, +x his left) until the final headToWorld.
 *
 * Vertex channels read by the STRAND block in materials.ts:
 *   colour r = tone (occlusion), g = pale tip amount, b = random per clump;  uv = across, along.
 */
const D = Math.PI / 180;
const C: V3 = [0, 0.6, -0.02];
/** Crown (whorl) axis and its forward perpendicular. */
const K = norm([0, 0.93, -0.36]), F = norm([0, 0.36, 0.93]);

/** phi: azimuth from the front (+ = his left), psi: polar angle from the crown. Degrees. */
export const hairDir = (phi: number, psi: number): V3 => {
  const s = Math.sin(psi * D), c = Math.cos(psi * D), q = Math.cos(phi * D) * s;
  return [Math.sin(phi * D) * s, K[1] * c + F[1] * q, K[2] * c + F[2] * q];
};
const sphere = (d: V3): [number, number] => [Math.atan2(d[0], dot(d, F)) / D, Math.acos(clamp(dot(d, K), -1, 1)) / D];
function skullRay(d: V3) {
  let a = 0.2, b = 0.75;
  for (let k = 0; k < 13; k++) { const m = (a + b) / 2; if (skullShape(C[0] + d[0] * m, C[1] + d[1] * m, C[2] + d[2] * m) > 0) b = m; else a = m; }
  return (a + b) / 2;
}
/** Skull radius, tabulated every 3 degrees, each entry on first use (the page itself needs only a few). */
const TU = 120, TV = 50, table = new Float32Array(TU * (TV + 1));
const R3 = (j: number, i: number) => { const k = j * TU + i; if (!table[k]) table[k] = skullRay(hairDir(i * 3, j * 3)); return table[k]; };
function skullR(phi: number, psi: number) {
  const x = ((phi % 360) + 360) % 360 / 3, y = clamp(psi / 3, 0, TV - 0.001), i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, a = i % TU, b = (i + 1) % TU;
  return lerp(lerp(R3(j, a), R3(j, b), f), lerp(R3(j + 1, a), R3(j + 1, b), f), g);
}
const volSide = curve([[0, 0.21], [30, 0.215], [60, 0.175], [80, 0.135], [96, 0.09], [112, 0.03]]);
const volFront = curve([[0, 0.21], [25, 0.24], [50, 0.202], [68, 0.145], [88, 0.078], [104, 0.045]]);
const volBack = curve([[0, 0.21], [30, 0.19], [55, 0.155], [75, 0.12], [95, 0.068], [120, 0.02]]);
/** Height of the hair mass above the scalp. */
function volume(p: number, psi: number) {
  const phi = ((p + 540) % 360) - 180;
  const c = Math.cos(phi * D), f = clamp(c), b = clamp(-c), s = 1 - f * f - b * b;
  return volFront(psi) * f * f + volBack(psi) * b * b + volSide(psi) * s * (phi > 0 ? 1.1 : 0.88) + 0.075 * Math.exp(-(((phi - 45) / 42) ** 2)) * sstep(12, 38, psi) * sstep(88, 62, psi); // fullest over his left brow
}
const at = (phi: number, psi: number, k: number, off = 0): V3 => mad(C, hairDir(phi, psi), skullR(phi, psi) + volume(phi, psi) * k + off);

/** Lower edge of the top mass, as a height on the head. His left side hangs a little longer. */
const hemY = curve([[-180, 0.44], [-150, 0.5], [-120, 0.66], [-95, 0.76], [-60, 0.73], [-35, 0.7], [-10, 0.74], [10, 0.7], [35, 0.69], [60, 0.62], [90, 0.68], [120, 0.63], [150, 0.5], [180, 0.44]]);
const wrap = (p: number) => ((((p + 180) % 360) + 360) % 360) - 180;
const psiAt = (phi: number, y: number) => {
  let a = 20, b = 135;
  for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (at(phi, m, 0.8)[1] > y) a = m; else b = m; }
  return (a + b) / 2;
};
const HEMS: number[] = [], HEM = (k: number) => (HEMS[k] ??= psiAt(k * 5 - 180, hemY(k * 5 - 180)));
const hem = (phi: number) => { const x = (wrap(phi) + 180) / 5, i = Math.min(71, Math.floor(x)); return lerp(HEM(i), HEM(i + 1), x - i); };

/* ---------- Spring bones ---------- */
export const HAIR_BONES = [0, 45, 90, 135, 180, 225, 270, 315].map((phi, k) => ({
  name: 'hair' + k, phi,
  root: headToWorld(at(phi, 38, 0.3)),
  tip: headToWorld(at(phi, hem(phi), 0.8)),
}));

export interface HairGeo { geo: Geo; /** per-vertex sway 0..1 and azimuth */ sway: number[]; phi: number[] }

/* ---------- One clump ---------- */
interface Card {
  /** centre line, head units */
  pts: V3[];
  /** half width, and thickness as a share of it */
  w: number; th?: number;
  seg?: number;
  /** share of the width at the root, position of the widest point, sharpness of the point */
  root?: number; peak?: number; tip?: number;
  /** sideways claw and S-bend, in half widths */
  claw?: number; bend?: number;
  roll?: number;
  /** fixed facing of the card; by default it faces away from the head */
  face?: V3;
  /** where along the clump it starts to turn that way */
  turn?: number;
  tone?: number; pale?: number; rnd: number;
  /** sway at the tip */
  sway?: number;
  /** move as one piece: a single azimuth for the whole card, so spring bones cannot stretch it */
  rigid?: boolean;
  /** a fine loose hair, pale across its whole width */
  thin?: boolean;
  /** front faces only: not drawn from behind */
  oneSided?: boolean;
  /** direction of the painter: drawn only while seen from that side (uv.x + 4, normals hold the direction) */
  only?: V3;
}
const FRONT = 4;
function card(o: HairGeo, c: Card) {
  const f = path(c.pts), N = c.seg ?? 12, g = o.geo, e = 0.004, base = g.count, W = FRONT + 2;
  const th = c.th ?? 0.3, peak = c.peak ?? 0.4, sharp = c.tip ?? 1.6;
  const az = c.rigid ? sphere(norm(sub(f(0.5), C)))[0] : 0;
  for (let j = 0; j <= N; j++) {
    const t = 1 - Math.pow(1 - j / N, 1.12), T = norm(sub(f(Math.min(1, t + e)), f(Math.max(0, t - e)))), p0 = f(t), dome = norm(sub(p0, C));
    const up = c.face ? mix3(dome, c.face, sstep(c.turn ?? 0, (c.turn ?? 0) + 0.4, t)) : dome;
    let U = norm(mad(up, T, -dot(up, T)));
    if (c.roll) U = rot(U, T, c.roll * sstep(0.1, 1, t));
    const S = cross(T, U);
    const w = c.w * lerp(c.root ?? 0.4, 1, sstep(0, peak, t)) * lerp(0.25, 1, sstep(0, 0.16, t)) * Math.pow(1 - Math.pow(t, sharp), 0.95) + 0.0004;
    const p = mad(p0, S, c.w * ((c.claw ?? 0) * t * t + (c.bend ?? 0) * Math.sin(t * 5.2) * t));
    const curvR = 0.5, out = norm(add(dome, [0, 0.7, 0])), side = dot(S, out);
    for (let i = 0; i < W; i++) {
      const front = i <= FRONT, x = front ? (i / FRONT) * 2 - 1 : 0, h = front ? w * th * (1 - x * x) : -w * th * 0.35;
      const q = add(p, add(mul(S, x * w), mul(U, h - (x * x * w * w) / (2 * curvR))));
      const n = front ? norm(mad(U, S, x * (0.5 + th * 1.6))) : mul(U, -1);
      g.v(headToWorld(q), c.only ?? n, (front ? i / FRONT : 0.5) + (c.only ? 4 : 0), t, front || c.face ? [(c.tone ?? 1) * lerp(0.25, 1, sstep(0.02, 0.32, t)), (c.pale ?? 0) * sstep(0.12, 0.5, t) * (c.thin ? 1 : clamp(0.78 + x * side * 1.5, 0, 1)), c.rnd] : [0.12, 0, c.rnd]);
      o.sway.push((c.sway ?? 0.6) * Math.pow(t, 1.6)); o.phi.push(c.rigid ? az : sphere(dome)[0]);
    }
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < (c.oneSided ? FRONT : W); i++) {
    const a = base + j * W + i, b = base + j * W + ((i + 1) % W);
    g.quad(a, b, b + W, a + W);
  }
}

/** Broad clump between two drawn edges that meet in a point. Its uv.x runs from 2 to 3, which the shader reads as fine parallel strands. */
function patch(o: HairGeo, L: V3[], Rt: V3[], tone: number, rnd: number, N = 16, M = 10, flick = 0.03) {
  const a = path(L), b = path(Rt), g = o.geo, base = g.count, at2 = (u: number, t: number): V3 => {
    const p = mix3(a(t), b(t), u), d = norm(sub(p, C)), x = u * 2 - 1, wide = Math.hypot(...sub(a(t), b(t)));
    // Straight chords cut into the round mass: push the middle back out, and tuck the edges under.
    return mad(p, d, wide * wide * 0.28 * (1 - x * x) + 0.016 * (1 - x ** 4) * sstep(0, 0.25, t) + flick * sstep(0.72, 1, t) ** 2 - 0.022 * sstep(0.2, 0, t));
  };
  for (let j = 0; j <= N; j++) for (let i = 0; i <= M; i++) {
    const t = j / N, u = i / M, e = 0.02, p = at2(u, t);
    const du = sub(at2(Math.min(1, u + e), Math.min(t, 0.96)), at2(Math.max(0, u - e), Math.min(t, 0.96))), dt = sub(at2(u, Math.min(1, t + e)), at2(u, Math.max(0, t - e))), d = norm(sub(p, C));
    let n = norm(cross(dt, du)); if (dot(n, d) < 0) n = mul(n, -1);
    g.v(headToWorld(p), norm(mad(n, d, 0.6)), 2 + u, t, [tone, 0, rnd]);
    o.sway.push(0.04); // the interior shifts as one mass; only curls and tips swing
    o.phi.push(sphere(d)[0]);
  }
  const W = M + 1, flip = dot(cross(sub(at2(0.5, 0.6), at2(0.5, 0.4)), sub(at2(0.7, 0.5), at2(0.3, 0.5))), sub(at2(0.5, 0.5), C)) > 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < M; i++) { const q = base + j * W + i; if (flip) g.quad(q, q + W, q + W + 1, q + 1); else g.quad(q, q + 1, q + W + 1, q + W); }
}

/** Fine pale strand lying on the mass, `glow` 0..1 bright. The shader thins it to nothing as the view leaves the painter's side. */
function streak(o: HairGeo, pts: V3[], w: number, eye: V3, glow: number, rnd: number, N = 16) {
  const f = path(pts), g = o.geo, base = g.count;
  for (let j = 0; j <= N; j++) {
    const t = j / N, T = norm(sub(f(Math.min(1, t + 0.02)), f(Math.max(0, t - 0.02)))), d = norm(sub(f(t), C)), m = mix3(d, eye, 0.5), S = cross(T, norm(mad(m, T, -dot(m, T))));
    const h = w * Math.pow(Math.sin(Math.PI * Math.pow(t, lerp(0.6, 1.05, rnd))), 0.85) * (1 + 0.14 * Math.sin(t * 8 + rnd * 6)) + 0.0004;
    for (let i = 0; i <= 2; i++) { g.v(headToWorld(mad(f(t), S, h * (i - 1))), eye, 4 + i / 2, t, [glow * (0.35 + 0.65 * sstep(0, 0.4, t)), 1.7, rnd]); o.sway.push(0.04); o.phi.push(sphere(d)[0]); }
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < 2; i++) { const q = base + j * 3 + i; g.quad(q, q + 1, q + 4, q + 3); }
}

/** Main clump plus slim strands that split away from it toward the tip. */
function clump(o: HairGeo, c: Card, forks: [side: number, ext: number, width: number][], up = 0.004) {
  card(o, c);
  const f = path(c.pts);
  forks.forEach(([side, ext, width], q) => {
    const pts: V3[] = [];
    for (let k = 0; k <= 7; k++) {
      const t = lerp(0.22, 1, k / 7), T = norm(sub(f(Math.min(1, t + 0.02)), f(t - 0.02))), p = f(t), n = norm(sub(p, C)), S = norm(cross(T, n)), s = k / 7;
      const spread = side * c.w * (0.42 + 0.5 * s * s + (c.claw ?? 0) * t * t * Math.sign(side));
      pts.push(mad(mad(mad(p, S, spread), n, up * (q + 1) + up * s), T, ext * s * s));
    }
    card(o, { ...c, pts, w: c.w * width, claw: side * 0.5, bend: 0, seg: 10, rnd: (c.rnd * 7.3 + 0.37 * (q + 1)) % 1 });
  });
}

/** Smooth line over the mass from (phi0, psi0) to (phi1, psi1); lifts off by `lift` at the tip. */
function sweep(phi0: number, psi0: number, phi1: number, psi1: number, k0: number, k1: number, wave = 0, lift = 0, n = 9): V3[] {
  return Array.from({ length: n + 1 }, (_, j) => {
    const s = j / n, phi = lerp(phi0, phi1, Math.pow(s, 1.25)) + wave * Math.sin(s * 5.4) * s;
    return at(phi, lerp(psi0, psi1, s), lerp(k0, k1, sstep(0, 0.45, s)), lift * s * s * s);
  });
}
/** Continue a line with a tightening curl of `turn` radians, away from the head. `lean` tips the curl sideways. */
function hook(pts: V3[], len: number, turn: number, lean = 0, n = 9): { pts: V3[]; face: V3 } {
  let p = pts[pts.length - 1], T = norm(sub(p, pts[pts.length - 2]));
  const N = norm(sub(p, C)), ax = norm(mad(cross(T, N), N, lean)), out = pts.slice();
  for (let j = 0; j < n; j++) { const s = (j + 0.5) / n; T = rot(T, ax, (turn / n) * (0.45 + 1.1 * s)); p = mad(p, T, (len / n) * (1.25 - 0.5 * s)); out.push(p); }
  return { pts: out, face: ax };
}

/* ---------- Drawing from the paintings: head cameras fitted to each view (1200 px = 240 reference px) ---------- */
type Cam = [az: number, el: number, roll: number, s: number, cx: number, cy: number];
const VIEW: Record<string, Cam> = { front: [-22, -15.4, -10.7, 895, 501, 533], left: [-48.9, -20.7, 1.2, 897, 471, 513], right: [-39, -25.4, 0, 890, 795, 490], back: [-148, -15, 0, 800, 610, 555] };
/** Put a painted point on the hair mass (height k); points outside it stay in the silhouette plane. */
function pick(v: string, x: number, y: number, k: number, depth = 0): V3 {
  const [az, el, ro, s, cx, cy] = VIEW[v], a = az * D, e = el * D, c1 = Math.cos(ro * D), s1 = Math.sin(ro * D), u = (x - cx) / s, w = (cy - y) / s;
  const X = u * c1 + w * s1, Y = w * c1 - u * s1;
  const d: V3 = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)], r: V3 = [Math.cos(a), 0, -Math.sin(a)], up = cross(d, r);
  const o = add(C, add(mul(r, X), mul(up, Y)));
  const F1 = (t: number) => { const q = sub(mad(o, d, t), C), l = Math.hypot(...q), [ph, ps] = sphere(mul(q, 1 / l)); return l - skullR(ph, ps) - volume(ph, ps) * k; };
  if (F1(0) >= 0) return mad(o, d, depth);
  let lo = 0, hi = 0.8;
  for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (F1(m) < 0) lo = m; else hi = m; }
  return mad(o, d, lerp(depth, lo, sstep(0, 0.2, lo)));
}
/** Direction from the head to the painter's eye. */
const pick0 = (v: string): V3 => { const a = VIEW[v][0] * D, e = VIEW[v][1] * D; return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; };
const trace = (v: string, xy: number[], k0: number, k1: number, depth = 0) => { const n = xy.length / 2; return Array.from({ length: n }, (_, q) => pick(v, xy[q * 2], xy[q * 2 + 1], lerp(k0, k1, sstep(0, 0.5, q / (n - 1))), depth)); };

export function buildHair(): HairGeo {
  const o: HairGeo = { geo: new Geo(), sway: [], phi: [] }, scrap: HairGeo = { geo: new Geo(), sway: [], phi: [] }, r = rng(20), R = (a: number, b: number) => lerp(a, b, r());

  // 0. Dark core: a smooth shell under the clumps, so nothing shows through the gaps.
  {
    const g = o.geo, NU = 64, NV = 22;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const phi = (i / NU) * 360 - 180, t = j / NV, front = Math.abs(phi) < 48 ? 9 : 5, psi = (hem(phi) - front) * Math.min(1, t * 1.06), k = t > 0.94 ? lerp(0.62, 0, (t - 0.94) / 0.06) : 0.62 + 0.26 * Math.max(sstep(125, 150, Math.abs(phi)) * sstep(35, 60, psi), sstep(66, 84, phi) * sstep(15, 35, psi)) * sstep(0.94, 0.86, t);
      const p = at(phi, psi, k, 0.012);
      g.v(headToWorld(p), norm(sub(p, C)), 0.5, 0.2, [0.12, 0, 0.3]); o.sway.push(0); o.phi.push(phi);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i; g.quad(a, a + NU + 1, a + NU + 2, a + 1); }
  }

  // 1. Overlapping rows from the hem up to the crown. Hair parts just right of centre and falls to both sides.
  const rows: [n: number, tip: number, len: number, w: number, k: number][] = [[12, 1.0, 40, 0.11, 0.9], [11, 0.84, 42, 0.12, 0.96], [10, 0.66, 40, 0.12, 0.94], [8, 0.46, 34, 0.12, 0.93], [5, 0.28, 24, 0.11, 0.95]];
  rows.forEach(([n, tip, len, w, k], q) => {
    for (let i = 0; i < n; i++) {
      const phi = wrap(-180 + ((i + (q % 2) * 0.5 + R(-0.25, 0.25)) / n) * 360), a = Math.abs(phi);
      if (a < (q < 2 ? 128 : q === 2 ? 60 : 0)) continue; // the fringe and sides are drawn by hand
      const p1 = hem(phi) * tip + R(-6, 3), p0 = Math.max(2, p1 - len * R(0.85, 1.25));
      const dir = a > 145 ? (r() < 0.5 ? -1 : 1) : phi > -8 ? 1 : -1, sw = dir * R(4, 18) * (1 + q * 0.2);
      const pts = sweep(phi - sw, p0, phi, p1, 0.72 * k, a > 110 ? k * 0.9 : k, dir * R(3, 13) / Math.max(0.5, Math.sin(p1 * D)), q > 2 ? 0 : R(0, 0.03));
      const forks: [number, number, number][] = r() < 0.75 ? [[(r() < 0.7 ? dir : -dir) * R(0.6, 0.9), R(-0.02, 0.04), R(0.45, 0.6)]] : [];
      // The back has its own drawn clumps; the draws are still made, so the fringe keeps its random sequence.
      clump((q ? a > 118 : phi < 0) ? scrap : o, { pts, w: w * R(0.85, 1.3), th: 0.28, pale: r() < (q === 1 ? 0.5 : q === 0 ? 0.1 : q === 2 && a > 100 ? 0.2 : 0) ? R(0.3, 0.6) : 0, claw: dir * R(0.4, 1.3) * (q > 2 ? 0.5 : 1), bend: R(-0.4, 0.4), roll: dir * R(-0.1, 0.25) * (q > 2 ? 0.2 : 1), tip: 2.6, tone: lerp(0.7, 1, q / 4), rnd: r() }, forks);
    }
  });

  // 2. Fringe, drawn over the front painting: [half width, k, points...]
  const fr: [number, number, number[]][] = [
    // His left: broad clumps that fall aside and stop above the brow.
    [0.075, 0.9, [620, 170, 740, 230, 830, 320, 860, 420, 835, 515]], [0.07, 0.88, [700, 160, 820, 230, 895, 330, 912, 440, 875, 550]],
    [0.08, 0.94, [560, 180, 660, 250, 735, 340, 775, 415, 785, 488]], [0.07, 0.95, [520, 190, 590, 270, 650, 345, 690, 410, 742, 468]],
    [0.042, 1.0, [510, 200, 550, 290, 588, 365, 625, 420, 688, 452]],
    // His right, up to the open notch.
    [0.066, 0.96, [450, 160, 474, 240, 480, 310, 455, 380, 402, 442]], [0.075, 0.94, [420, 160, 392, 250, 380, 330, 350, 395, 312, 446]],
    [0.075, 0.92, [390, 160, 310, 240, 262, 320, 242, 385, 250, 436]], [0.075, 0.9, [370, 150, 250, 210, 180, 290, 145, 370, 135, 430]], [0.06, 0.92, [360, 140, 240, 160, 160, 240, 120, 330]],
    [0.034, 0.99, [486, 180, 508, 250, 512, 325, 490, 380, 448, 422]],
    // Loose strands in and beside the notch.
    [0.014, 1.0, [505, 230, 536, 310, 524, 372, 474, 420]], [0.013, 0.98, [600, 390, 640, 450, 678, 478, 706, 466]],
    [0.017, 0.98, [822, 420, 836, 490, 824, 540, 798, 548]], [0.02, 0.95, [872, 470, 882, 545, 856, 592, 822, 600]], [0.012, 0.92, [350, 370, 372, 420, 358, 462, 332, 482]],
  ];
  for (const [w, k, xy] of fr) clump(o, { pts: trace('front', xy, k * 0.85, k), w, th: 0.3, tone: 0.95, tip: 1.7, peak: 0.35, root: 0.5, rnd: r(), sway: 0.45 }, w > 0.045 ? [[R(0.7, 1), R(-0.05, 0), 0.42], [-R(0.7, 1), R(-0.08, -0.02), 0.36]] : []);

  // The far side of the fringe, which the painting shows edge on.
  for (let q = 0; q < 5; q++) {
    const phi = lerp(48, 82, (q + R(0.3, 0.7)) / 5), row = q % 2;
    clump(o, { pts: sweep(phi - R(14, 26), 44 + row * 6, phi, hem(phi) + (row ? R(-14, -6) : R(-3, 4)), 0.78, row ? 1.05 : 0.94, R(3, 9)), w: R(0.07, 0.09), th: 0.35, claw: R(0.5, 1.6), roll: R(0, 0.4), tip: 2, tone: 0.95, rnd: r(), sway: 0.45 }, [[R(0.6, 0.9), R(-0.04, 0.02), 0.45]]);
  }

  // Overhang above the undercut, both sides.
  for (const s of [-1, 1]) for (let q = 0; q < 6; q++) {
    if (q % 2) continue;
    const phi = s * lerp(72, 128, (q + R(0.3, 0.7)) / 6), row = q % 2;
    clump(o, { pts: sweep(phi - s * R(8, 24), hem(phi) - 42 - row * 8, phi, hem(phi) + (row ? R(-15, -8) : R(-2, 4)), 0.8, row ? 1.04 : 0.98, s * R(3, 10)), w: R(0.09, 0.11), th: 0.28, claw: s * R(0.4, 1), bend: R(-0.3, 0.3), roll: s * R(0, 0.5), tip: 2.4, tone: 1, rnd: r(), sway: 0.5 }, [[s * R(0.6, 0.9), R(-0.03, 0.03), 0.5]]);
  }

  // Claw-shaped surface clumps over the fringe and temples, from the same painting.
  const cl: [number, number, number[]][] = [
    [0.085, 1.04, [470, 150, 560, 92, 680, 82, 790, 145]], [0.08, 1.03, [480, 165, 590, 148, 710, 155, 830, 225]], [0.08, 1.02, [505, 190, 620, 215, 735, 262, 812, 330]],
    [0.075, 1.02, [690, 180, 795, 205, 872, 265, 905, 350]], [0.07, 1.04, [350, 120, 420, 60, 540, 30, 670, 45, 750, 90]], [0.075, 1.02, [420, 135, 520, 60, 640, 50, 760, 100]],
    [0.07, 1.04, [404, 150, 332, 210, 270, 285, 264, 352]], [0.07, 1.05, [432, 152, 446, 225, 424, 300, 366, 350]], [0.055, 1.04, [440, 285, 385, 335, 305, 356, 222, 342]],
    [0.055, 1.03, [345, 280, 285, 345, 230, 382, 160, 385]], [0.055, 1.02, [765, 300, 842, 350, 872, 420, 852, 490, 872, 540]], [0.055, 1.03, [640, 260, 715, 320, 752, 390, 738, 456]],
    [0.055, 1.03, [540, 215, 610, 285, 655, 345, 648, 405]], [0.06, 1.02, [350, 140, 270, 175, 205, 240, 175, 320]],
  ];
  for (const [w, k, xy] of cl) clump(o, { pts: trace('front', xy, k * 0.84, k), w, th: 0.42, tip: 2.2, peak: 0.45, tone: 1, rnd: r(), sway: 0.5 }, w > 0.049 ? [[(r() < 0.5 ? -1 : 1) * R(0.6, 0.9), R(-0.05, 0.0), 0.45]] : []);

  // His right side, drawn over the left painting, and its mirror image on his left.
  const sd: [number, number, number[], mirror: 0 | 1][] = [
    [0.1, 1.0, [210, 178, 300, 112, 420, 72, 540, 62], 0], [0.1, 1.01, [262, 162, 370, 122, 480, 102, 600, 62], 0],
    [0.11, 0.97, [196, 216, 176, 266, 152, 320, 134, 372], 1], [0.11, 0.96, [150, 262, 112, 326, 96, 396, 108, 456], 1], [0.1, 0.94, [226, 300, 194, 356, 164, 410, 146, 466], 1],
    [0.11, 0.98, [216, 214, 226, 272, 270, 322, 344, 340], 1], [0.1, 0.96, [330, 296, 290, 340, 246, 372, 194, 388], 1], [0.095, 0.95, [446, 296, 398, 338, 340, 364, 276, 378], 1],
    [0.11, 1.0, [220, 200, 300, 236, 384, 262, 470, 256], 1], [0.11, 1.01, [214, 186, 312, 172, 412, 172, 500, 198], 1],
  ];
  for (const [w, k, xy, m] of sd) for (let s = 0; s <= m; s++) {
    const pts = trace('left', xy, k * 0.82, !s && xy[0] < 230 ? k - 0.08 : k).map((p): V3 => { if (!s) return p; const [ph, ps] = sphere(norm(sub(p, C))); return at(-ph + 6, ps, k); });
    clump(o, { pts, w, th: 0.26, tip: 2.1, peak: 0.45, bend: R(-0.25, 0.25), tone: 1, pale: !s && xy[0] < 230 ? 0.85 : 0, rnd: r(), sway: 0.5 }, [[(r() < 0.5 ? -1 : 1) * R(0.6, 0.9), R(-0.03, 0.03), 0.32]], 0.002);
  }

  // The back, drawn over the back painting: broad clumps given by both of their edges, in tiers from the nape up to a smooth crown cap.
  const bk: [k: number, tone: number, left: number[], right: number[]][] = [
    // lower tier, over the nape
    [0.92, 0.55, [306, 531, 344, 612, 381, 669, 438, 706], [394, 550, 425, 606, 444, 656, 438, 706]],
    [0.92, 0.6, [438, 575, 450, 631, 469, 675, 494, 709], [550, 575, 538, 625, 519, 675, 494, 709]],
    [0.92, 0.5, [538, 588, 556, 638, 562, 675, 550, 709], [656, 550, 644, 612, 606, 669, 550, 709]],
    [0.92, 0.55, [644, 550, 662, 606, 656, 656, 638, 694], [756, 538, 731, 600, 688, 656, 638, 694]],
    [0.95, 0.8, [247, 388, 241, 462, 253, 531, 306, 606], [316, 400, 322, 469, 316, 538, 306, 606]],
    [0.96, 0.72, [300, 412, 306, 488, 338, 550, 412, 600], [384, 425, 400, 488, 416, 544, 412, 600]],
    [0.97, 0.9, [375, 438, 384, 506, 425, 569, 506, 625], [469, 450, 484, 512, 503, 569, 506, 625]],
    [0.97, 0.75, [750, 481, 694, 497, 662, 531, 684, 588], [934, 431, 897, 503, 794, 541, 684, 588]],
    [0.97, 0.8, [575, 475, 544, 525, 559, 575, 569, 631], [666, 488, 653, 547, 616, 591, 569, 631]],
    // middle tier
    [1.07, 0.85, [281, 244, 247, 306, 234, 381, 272, 462], [341, 250, 316, 319, 297, 388, 272, 462]],
    [1.01, 0.75, [334, 244, 300, 312, 297, 394, 356, 488], [400, 262, 375, 331, 362, 406, 356, 488]],
    [1.02, 1.0, [388, 281, 366, 356, 384, 438, 462, 506], [459, 325, 453, 388, 466, 450, 462, 506]],
    [1.01, 0.85, [806, 388, 791, 416, 778, 434, 756, 450], [931, 412, 897, 466, 838, 481, 756, 450]],
    [1.02, 0.9, [844, 250, 853, 319, 872, 375, 925, 419], [906, 262, 934, 319, 941, 375, 925, 419]],
    [1.02, 0.95, [475, 388, 469, 450, 481, 500, 531, 550], [644, 350, 631, 412, 594, 488, 531, 550]],
    [1.03, 0.95, [669, 366, 659, 406, 644, 444, 609, 484], [769, 381, 759, 444, 700, 491, 609, 484]],
    // crown tier, sweeping out from the whorl
    [1.12, 0.8, [450, 147, 369, 181, 300, 238, 253, 331], [488, 156, 412, 212, 344, 281, 253, 331]],
    [1.05, 0.95, [494, 153, 412, 206, 356, 275, 334, 369], [525, 162, 462, 225, 416, 300, 334, 369]],
    [1.06, 0.85, [531, 153, 450, 212, 406, 288, 422, 406], [569, 156, 500, 225, 469, 306, 422, 406]],
    [1.05, 0.9, [706, 131, 756, 194, 769, 269, 731, 325, 647, 359], [794, 150, 856, 219, 866, 300, 800, 353, 647, 359]],
    [1.07, 1.0, [631, 144, 681, 194, 694, 256, 678, 312, 641, 359], [700, 134, 759, 200, 762, 269, 722, 328, 641, 359]],
    [1.09, 0.95, [588, 149, 506, 178, 456, 234, 441, 300, 469, 369, 550, 425], [631, 149, 680, 197, 689, 262, 668, 319, 625, 375, 550, 425]],
  ];
  const rb = rng(11), B = (a: number, b: number) => lerp(a, b, rb());
  for (const [k, tone, l, q] of bk) {
    const a = trace('back', l, k, k), b = trace('back', q, k, k), fa = path(a), fb = path(b), T = norm(sub(fa(1), mix3(fa(0.8), fb(0.8), 0.5)));
    patch(o, a, b, tone, rb() * 0.9, 14, 8, k < 0.98 ? 0.006 : 0.03);
    // A smaller lock along one edge, so each clump ends in two staggered points.
    for (const [u0, u1, out] of rb() < 0.5 ? [[-0.05, B(0.28, 0.42), -1]] : [[B(0.58, 0.72), 1.05, 1]]) {
      const t0 = B(0.2, 0.45), e = B(0.78, 0.92), tipU = (u0 + u1) / 2 + out * B(0.1, 0.35), line = (u: number) => Array.from({ length: 6 }, (_, j): V3 => {
        const z = j / 5, t = lerp(t0, e, z), p = mix3(fa(t), fb(t), lerp(u, tipU, z * z * z)), w = Math.hypot(...sub(fa(t), fb(t))), x = u * 2 - 1;
        return mad(mad(p, norm(sub(p, C)), w * w * 0.28 * Math.max(0, 1 - x * x) + 0.016), T, 0.06 * z * z);
      });
      const A = line(u0), E = line(u1); E[5] = A[5];
      patch(o, A, E, tone * B(0.7, 1.05), rb() * 0.9, 10, 4, k < 0.98 ? 0.004 : 0.03);
    }
  }
  // The same tiers carried on behind his left ear, where the painting does not reach.
  for (const [k, tone, a0, a1, list] of [[1.0, 0.7, 56, 106, [80, 93, 106, 119, 133]], [1.07, 0.85, 34, 82, [76, 90, 104, 118, 132]], [1.12, 0.8, 12, 58, [82, 100, 118, 136]]] as [number, number, number, number, number[]][]) for (const p of list) {
    const w = B(13, 17), e = a1 + B(-11, 7), sw = B(-4, 14), wave = B(-5, 7), t = tone * B(0.8, 1.15);
    const side = (d: number) => Array.from({ length: 7 }, (_, j) => { const z = j / 6; return at(p + sw * (1 - z) ** 2 + wave * Math.sin(z * Math.PI) + d * w * (0.75 + 0.45 * Math.sin(z * Math.PI)) * (1 - z ** 3), lerp(a0, e, z), k); });
    patch(o, side(1), side(-1), t, rb() * 0.9, 12, 6, 0.008);
  }
  // Pale strands inside both sides of the outline, seen from behind only. They leave a shared root in twos and threes: the outer one is
  // widest and brightest and runs into the curl on the edge, the inner ones are finer, shorter and dimmer.
  const streaks: [half: number, glow: number, line: number[]][] = [
    [0.007, 0.35, [330, 300, 314, 336, 304, 362]], [0.007, 0.3, [286, 408, 276, 440, 270, 470]], [0.007, 0.35, [856, 330, 874, 366, 882, 396]],
    [0.008, 0.4, [420, 150, 372, 214, 338, 272]], [0.015, 0.7, [432, 142, 362, 196, 312, 262, 274, 330, 252, 372]], [0.026, 1, [432, 142, 352, 180, 294, 240, 246, 318, 206, 366, 176, 378]],
    [0.01, 0.45, [300, 262, 278, 330, 262, 392]], [0.019, 0.9, [300, 262, 262, 330, 236, 398, 206, 438, 176, 450]],
    [0.009, 0.4, [262, 440, 250, 496, 240, 540]], [0.015, 0.8, [256, 420, 232, 482, 210, 528, 180, 545]], [0.01, 0.6, [244, 520, 228, 572, 206, 604]],
    [0.008, 0.35, [760, 150, 806, 208, 830, 262]], [0.014, 0.65, [752, 136, 826, 196, 872, 258, 896, 320]], [0.024, 1, [752, 136, 838, 172, 902, 228, 956, 276, 996, 288]],
    [0.011, 0.5, [868, 208, 908, 290, 936, 362, 944, 410]], [0.02, 0.9, [868, 208, 924, 276, 968, 342, 1018, 388, 1050, 390]],
    [0.008, 0.4, [940, 350, 962, 410, 974, 462]], [0.016, 0.8, [944, 336, 984, 400, 1018, 450, 1056, 482]], [0.011, 0.6, [984, 440, 1012, 506, 1012, 570]],
  ];
  for (const [w, glow, xy] of streaks) streak(o, trace('back', xy, 1.3, 1.36).map((p) => mad(p, pick0('back'), 0.09 + 0.02 * glow)), w, pick0('back'), glow, rb());
  // Keeps the random sequence of everything below, and with it the curls on the outline.
  for (let q = 0; q < 199; q++) r();

  // 3. Wisps along the silhouette, drawn over the paintings.
  const wi: [view: string, width: number, line: number[], depth?: number][] = [
    ['front', 0.028, [315, 105, 318, 60, 360, 12, 432, -16]], ['front', 0.022, [400, 62, 480, 5, 535, -35, 572, -26]], ['front', 0.036, [360, 72, 460, 22, 580, 10, 665, 16, 716, 0]],
    ['front', 0.037, [570, 62, 670, 50, 760, 72, 830, 122, 885, 140, 903, 95, 882, 52]], ['front', 0.037, [740, 85, 805, 142, 880, 182, 935, 176, 950, 145, 938, 108]],
    ['front', 0.034, [860, 180, 910, 265, 962, 322, 1006, 312, 1016, 285, 1006, 266]], ['front', 0.034, [890, 270, 935, 350, 985, 396, 1022, 385, 1030, 364]],
    
    ['front', 0.036, [345, 116, 270, 110, 200, 145, 156, 205, 145, 245]], ['front', 0.016, [300, 105, 240, 95, 180, 125, 142, 185, 140, 230]], ['front', 0.03, [260, 140, 195, 210, 145, 262, 106, 281, 92, 244]],
    ['front', 0.028, [160, 280, 132, 325, 88, 338, 53, 300]], ['front', 0.022, [120, 350, 100, 405, 74, 430, 45, 414]], 
    ['left', 0.036, [760, 215, 860, 245, 940, 276, 990, 285, 1012, 260, 1005, 228]], ['left', 0.036, [730, 130, 830, 150, 900, 175, 935, 160, 942, 120, 915, 78]], ['left', 0.03, [600, 60, 700, 65, 790, 86, 836, 98, 852, 68, 832, 25, 788, 6]],
    ['left', 0.036, [250, 110, 340, 62, 440, 46, 545, 34, 622, 14, 642, -10, 620, -30]], ['left', 0.024, [280, 75, 345, 22, 382, -6, 374, 14]], ['left', 0.018, [195, 185, 175, 130, 195, 74, 252, 40]],
    ['left', 0.034, [190, 200, 110, 232, 62, 290, 22, 335, -4, 330, -8, 298]], ['left', 0.024, [850, 300, 905, 352, 955, 404, 998, 416, 1024, 384]],
    // Crown and back of the head, from the right painting.
    ['right', 0.03, [560, 96, 520, 70, 500, 30, 512, -20, 545, -45, 577, -55], -0.34], ['right', 0.034, [548, 90, 538, 35, 575, -15, 612, -45, 662, -75], 0.06], ['right', 0.04, [555, 40, 640, -14, 750, -46, 850, -38, 946, -60]],
    ['right', 0.034, [900, -20, 990, 2, 1070, 60, 1108, 40, 1104, 0, 1080, -30]],
    ['right', 0.038, [550, 96, 490, 72, 420, 82, 370, 126, 322, 146, 296, 136]], ['right', 0.038, [450, 112, 365, 176, 296, 250, 258, 258, 238, 216, 244, 194]],
    ['right', 0.036, [390, 235, 310, 280, 250, 296, 194, 292]], ['right', 0.032, [320, 320, 272, 396, 246, 408, 200, 382]],
    ['right', 0.032, [340, 360, 274, 430, 256, 480, 217, 495]], ['right', 0.02, [340, 500, 314, 570, 291, 598]], ['right', 0.016, [345, 520, 358, 590, 356, 626, 328, 632]],
    // Fine flyaways over the crown.
    ['front', 0.01, [400, 90, 465, 22, 560, -18, 652, -24]], ['front', 0.009, [620, 42, 720, 14, 800, 32, 846, 4]], ['front', 0.009, [335, 100, 296, 52, 326, 4, 384, -26]], ['front', 0.009, [700, 70, 790, 62, 862, 88, 918, 70]], ['front', 0.009, [240, 150, 172, 172, 120, 218, 106, 236]],
    ['right', 0.01, [610, 10, 700, -56, 800, -80, 884, -92]], ['right', 0.01, [800, -30, 900, -62, 990, -46, 1040, -76]], ['right', 0.009, [522, 62, 476, 8, 500, -48, 556, -82]], ['right', 0.009, [430, 90, 350, 96, 300, 130, 262, 128]],
    // Outline of the back painting, crown to nape on both sides.
    ['back', 0.034, [440, 118, 430, 62, 480, 14, 556, 0]], ['back', 0.046, [480, 108, 550, 52, 630, 32, 696, 56]], ['back', 0.042, [600, 88, 700, 72, 790, 105, 848, 122, 852, 62, 826, 26, 774, 10]],
    ['back', 0.044, [470, 135, 390, 112, 320, 142, 282, 150, 246, 172]], ['back', 0.018, [310, 145, 280, 140, 286, 115, 302, 100]], ['back', 0.05, [390, 148, 300, 230, 238, 330, 188, 382, 148, 368, 138, 330]], ['back', 0.024, [350, 205, 318, 235, 292, 258]],
    ['back', 0.032, [240, 370, 214, 440, 170, 452, 131, 436]], ['back', 0.03, [205, 430, 202, 512, 172, 547, 137, 530]], ['back', 0.018, [232, 460, 230, 520, 195, 546]], ['back', 0.024, [235, 530, 214, 598, 184, 612, 164, 598]], ['back', 0.018, [230, 530, 248, 610, 262, 642]],
    ['back', 0.026, [300, 640, 342, 716, 358, 790]], ['back', 0.018, [368, 735, 394, 790, 398, 836]],
    ['back', 0.046, [740, 130, 830, 150, 900, 170, 946, 160, 948, 128, 930, 92]], ['back', 0.044, [860, 180, 926, 240, 985, 290, 1028, 282, 1034, 236]], ['back', 0.048, [900, 230, 962, 330, 1020, 394, 1070, 386, 1086, 350, 1078, 316]],
    ['back', 0.042, [950, 330, 1000, 430, 1055, 486, 1103, 464]], ['back', 0.026, [990, 430, 1024, 500, 1018, 572, 1000, 622]], ['back', 0.016, [1010, 530, 1050, 594, 1068, 574]],
  ];
  for (const [v, w, xy, depth] of wi) {
    // Lean each one toward or away from the painter, which leaves the drawing unchanged and gives it depth.
    const lean = (v === 'right' || (v === 'left' && xy[0] < 200) ? -1 : r() < 0.5 ? -1 : 1) * (v === 'right' ? 0.04 : R(0.04, 0.12)), e = pick0(v), pts = trace(v, xy, 0.9, 1.05, depth ?? (v === 'back' ? (xy[0] > 850 ? R(0.08, 0.2) : xy[1] > 420 ? R(0.18, 0.28) : R(-0.04, 0.08)) : v === 'right' ? (xy[1] > 200 ? R(-0.18, -0.08) : R(-0.24, -0.1)) : xy[0] < 300 || xy[0] > 850 ? R(-0.24, -0.1) : R(-0.12, 0.12))).map((p, q, l) => {
      // Roots sink into the mass, so no loose ends lie across the crown.
      const t = q / (l.length - 1); return mad(mad(p, e, lean * t * t), norm(sub(p, C)), -0.05 * sstep(0.2, 0, t));
    });
    const base = { face: e, th: 0.5, tone: 1, pale: v === 'back' ? 1.5 : 1, oneSided: v !== 'back' && xy[1] < 130, only: (v === 'back' ? xy[0] < 400 && xy[1] < 600 : w < 0.011 || (v === 'right' && xy[0] < 565)) ? e : undefined, sway: 0.45, rigid: true };
    card(o, { ...base, pts, w: w * 0.88, seg: 18, root: 0.4, peak: 0.34, tip: 0.95, rnd: r() });
    // One or two finer hairs leave the same root, turn a little less and end elsewhere.
    const f = path(pts), more = v === 'right' ? (w > 0.033 ? 1 : 0) : v === 'back' && Math.abs(xy[0] - 600) < 170 && xy[1] < 140 ? 0 : w > 0.03 ? 2 : w > 0.02 ? 1 : 0;
    for (let m = 0; m < more; m++) {
      const end = R(0.62, 0.9), open = (m ? -1 : 1) * R(0.025, 0.055), ext = R(0.01, 0.05), off = Array.from({ length: 9 }, (_, q): V3 => {
        const t = lerp(0.12, end, q / 8), T = norm(sub(f(t + 0.02), f(t - 0.02))), S = cross(T, e), z = q / 8;
        return mad(mad(f(t), S, open * z * z), T, ext * z * z);
      });
      card(o, { ...base, thin: true, pts: off, w: w * R(0.24, 0.42), seg: 10, root: 0.6, peak: 0.2, tip: 0.8, rnd: r() });
    }
  }

  // 4. The same hooks all round, for every angle the paintings do not show. Large ones over the top, placed by hand.
  const flick = (line: V3[], len: number, turn: number, lean: number, w: number) => card(o, { turn: 0.3, ...hook(line, len, turn, lean), w: w * 0.7, th: 0.7, seg: 14, root: 0.5, peak: 0.25, tip: 0.85, pale: 1, rnd: r(), sway: 0.45, rigid: true });
  // Per view: angles round the outline (0 = up, + = to the right of the picture) where a wisp ends. They fall away from the whorl.
  const rim: [az: number, el: number, part: number, at: number[]][] = [
    [22, -14, 14, [-64, -44, -20, 14, 36, 56]],
    [165, -12, 6, [-62, -40, 50, 76]], [90, -8, 25, [-60, 46, 70]],
  ];
  for (const [az, el, part, list] of rim) for (const a of list) {
    const x = az * D, e = (el + R(-7, 7)) * D, right: V3 = [Math.cos(x), 0, -Math.sin(x)], up: V3 = [-Math.sin(x) * Math.sin(e), Math.cos(e), -Math.cos(x) * Math.sin(e)];
    const s = a > part ? 1 : -1, big = Math.abs(a) < 60, span = R(20, 32), q = a + R(-4, 4);
    const line = Array.from({ length: 8 }, (_, j) => { const w = (q - s * span * (1 - j / 7)) * D, [ph, ps] = sphere(norm(add(mul(right, Math.sin(w)), mul(up, Math.cos(w))))); return at(ph, ps, lerp(0.82, 1.05, sstep(0, 0.6, j / 7))); });
    flick(line, big ? R(0.12, 0.22) : R(0.09, 0.18), big ? R(1.5, 2.3) : R(1.7, 2.5), (r() < 0.5 ? -1 : 1) * R(0.35, 0.85), big ? R(0.032, 0.046) : R(0.024, 0.036));
  }

  // 5. Nape: tapered points lying close to the skull and neck.
  const neck = (phi: number, y: number, off: number): V3 => {
    const dx = Math.sin(phi * D), dz = Math.cos(phi * D); let lo = 0.05, hi = 0.75;
    for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2, w = headToWorld([dx * m, y, -0.02 + dz * m]); if (skinField(w[0], w[1], w[2], 0) > 0) hi = m; else lo = m; }
    return [dx * (lo + off), y, -0.02 + dz * (lo + off)];
  };
  for (let row = 0; row < 3; row++) for (let q = 0; q < 11 - row; q++) {
    const u = ((q + 0.5 + R(-0.3, 0.3)) / (11 - row)) * 2 - 1, phi = 180 + u * 66, y1 = lerp(0.12, 0.25, u * u) + row * 0.075 + (q % 3) * 0.028 + R(-0.03, 0.03), y0 = 0.6 + row * 0.02, dp = R(-7, 7);
    const pts = Array.from({ length: 8 }, (_, j) => neck(phi - dp * (1 - j / 7), lerp(y0, y1, j / 7), 0.014 + row * 0.01 + 0.06 * sstep(0.75, 0, j / 7)));
    card(o, { pts, w: R(0.05, 0.078), th: 0.36, claw: R(-0.7, 0.9), bend: R(-0.3, 0.3), roll: R(-0.3, 0.3), tip: 1.7, tone: 0.95, rnd: r(), sway: 0.12 });
  }
  return o;
}

/** Undercut: close-cropped cap that follows the scalp and ends on a drawn hairline. */
export function buildScalp(): Geo {
  // Finer cells round the ear and sideburn, so the drawn edge is cut cleanly.
  const nodes = (stops: [number, number][]) => { const o = [stops[0][0]]; for (let k = 1; k < stops.length; k++) { const a = stops[k - 1][0], [b, d] = stops[k], n = Math.ceil((b - a) / d); for (let i = 1; i <= n; i++) o.push(lerp(a, b, i / n)); } return o; };
  const g = new Geo(), us = nodes([[-180, 5], [-128, 5], [-55, 1.25], [55, 5], [128, 1.25], [180, 5]]), vs = nodes([[45, 4], [76, 5], [124, 1.2], [142, 2.5]]), W = us.length;
  for (const psi of vs) for (const phi of us) {
    const d = hairDir(phi, psi), p = mad(C, d, skullRay(d) + 0.013), v = 0.72 + 0.2 * noise3(phi * 0.55, psi * 0.05, 3);
    g.v(headToWorld(p), d, (phi / 360) * 30, psi / 142, [v, v, v]);
  }
  for (let j = 0; j < vs.length - 1; j++) for (let i = 0; i < W - 1; i++) { const a = j * W + i; g.quad(a, a + W, a + W + 1, a + 1); }
  g.smooth(1e-5);
  return clip(g, (p: V3) => hairline((p[2] - CHIN[2]) / H) - (p[1] - CHIN[1]) / H).geo;
}
/** Lowest hair height as a function of depth: nape, round the ear, sideburn, temple, forehead. */
const hairline = curve([[-0.5, 0.25], [-0.34, 0.25], [-0.26, 0.26], [-0.2, 0.31], [-0.155, 0.4], [-0.12, 0.49], [-0.02, 0.525], [0.03, 0.51], [0.055, 0.48], [0.09, 0.42], [0.128, 0.365], [0.136, 0.44], [0.146, 0.555], [0.19, 0.63], [0.25, 0.7], [0.32, 0.77], [0.4, 0.8]]);
