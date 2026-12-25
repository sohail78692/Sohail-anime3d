import * as THREE from 'three';
import { Geo, grid, lathe, shell } from '../../core/geo';
import folds from '../data/trouserFolds.json';
import { foldRelief } from './folds';
import { V3, clamp, cross, curve, gauss, lerp, norm, sstep, sub } from '../../core/math';

/*
 * Pleated cargo trousers. Each leg is a closed tube; above the crotch its section turns into half of the pelvis,
 * so the two halves meet along the centre seam. The same (angle, height) chart drives mesh, pockets and paint.
 */

/** Piecewise-linear profile with lightly eased corners, for angular drapes. */
const poly = (keys: [number, number][], ease: number) => {
  const f = (x: number) => { let i = 0; while (i < keys.length - 2 && x > keys[i + 1][0]) i++; const [a, b] = [keys[i], keys[i + 1]]; return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0]))); };
  return (x: number) => (f(x - ease) + 2 * f(x) + f(x + ease)) / 4;
};
const legR = poly([[0.095, 0.036], [0.19, 0.0405], [0.2, 0.0435], [0.203, 0.046], [0.238, 0.047], [0.244, 0.054], [0.26, 0.083], [0.271, 0.091], [0.296, 0.075], [0.34, 0.112], [0.36, 0.123],
  [0.4, 0.111], [0.52, 0.113], [0.62, 0.12], [0.72, 0.128], [0.82, 0.128], [1.1, 0.12]], 0.0028);
/** How far a drape hangs lower on the inside and back of the leg than on the outer front. */
const sag = curve([[0.2, 0], [0.243, 0.004], [0.271, 0.022], [0.296, 0.018], [0.358, 0.052], [0.52, 0]]);
const legX = curve([[0.1, 0.112], [0.24, 0.112], [0.4, 0.108], [0.8, 0.096], [1.0, 0.09]]);
const legZ = curve([[0.1, -0.016], [0.2, -0.016], [0.26, -0.013], [0.5, 0.006], [0.9, 0]]);
export const legAxis = (y: number, s: number): V3 => [legX(y) * s, y, legZ(y)];
export const TROUSER = { q0: 0.095, q1: 1.062 };
/** Height of chart row q at angle a (0 = front, +PI/2 = outside). */
export const legY = (a: number, q: number) => q - (0.5 - 0.5 * Math.cos(a - 0.75)) * sag(q);

/** Drop crotch: the inner thighs run past the centre plane by as much as the stance pulls them apart, so they still meet well below the hips. */
const inner = poly([[0.36, 0], [0.5, 0.034], [0.62, 0.05], [0.7, 0.04], [0.8, 0.016], [0.86, 0]], 0.02);
const wallX = (y: number) => legX(y) + inner(y);
/** Leg section blended into the pelvis outline, ignoring the centre wall. */
function openRadius(a: number, q: number) {
  const n = Math.sin(a), c = Math.cos(a), y = legY(a, q);
  // Fuller to the outside and back below the knee
  let r = legR(q) * (1 + sstep(0.27, 0.36, q) * sstep(0.7, 0.5, q) * (0.04 * n - 0.03 * c));
  if (n < 0) { const e = r + 1.05 * inner(y), N = lerp(2, 3.6, sstep(0.46, 0.64, y)); r = Math.pow(Math.pow(-n / e, N) + Math.pow(Math.abs(c) / r, N), -1 / N); }
  const T = sstep(0.54, 0.88, y);
  if (T > 0) {
    // Ray from the leg axis to the pelvis outline
    const t = sstep(0.9, 1.05, y), A = lerp(0.213, 0.16, t), B = lerp(0.136, 0.117, t), x0 = legX(y), z0 = legZ(y), N = 2.25;
    let lo = 0, hi = 0.35;
    for (let k = 0; k < 16; k++) { const m = (lo + hi) / 2; if (Math.pow(Math.abs(x0 + m * n) / A, N) + Math.pow(Math.abs(z0 + m * c) / B, N) < 1) lo = m; else hi = m; }
    r = lerp(r, lo, T);
  }
  return r;
}
/** Distance from the leg axis to the centre wall between the legs. */
const wallDist = (a: number, q: number) => { const n = Math.sin(a), y = legY(a, q); return n < -1e-3 ? wallX(y) / -n : 9; };
/** Smooth radius of the leg, before folds. */
export const legRadius = (a: number, q: number) => {
  const r = openRadius(a, q), w = wallDist(a, q), k = 0.03 * sstep(0.76, 0.6, legY(a, q));
  // Rounded into the wall below the crotch
  return k < 1e-4 || w > 1 ? Math.min(r, w) : Math.min(r, w) - (Math.max(0, k - Math.abs(r - w)) ** 2) / (4 * k);
};
/** Angles at which the front and back surfaces meet the centre wall in row q. */
function corners(q: number): [number, number] {
  const find = (a: number, b: number) => { const f = (x: number) => openRadius(x, q) - wallDist(x, q); if (f(a) < 0) return NaN; for (let k = 0; k < 18; k++) { const m = (a + b) / 2; if (f(m) > 0) a = m; else b = m; } return (a + b) / 2; };
  const F = find(-Math.PI / 2, -0.05), B = find(-Math.PI / 2, -Math.PI + 0.05);
  return [Number.isNaN(F) ? -1.35 : F, Number.isNaN(B) ? -1.8 : B];
}
/** Point on the trouser surface, `off` metres proud of it. */
export function trouserPoint(s: number, a: number, q: number, off = 0): V3 {
  const y = legY(a, q), c = legAxis(y, s), n = Math.sin(a);
  let r = legRadius(a, q) + off;
  if (n < -1e-3) r = Math.min(r, wallX(y) / -n);
  return [c[0] + Math.sin(a) * r * s, y, c[2] + Math.cos(a) * r];
}

const sunk = { L: foldRelief(folds.L, 0.7, 1.12, 0.022, 1.2e-4), R: foldRelief(folds.R, 0.7, 1.12, 0.022, 1.2e-4) };
/** Fold relief matching the paint, deepest in the drapes below the knee. */
const relief = (s: number, a: number, q: number) => sunk[s > 0 ? 'L' : 'R']((a + Math.PI) / (Math.PI * 2), (q - TROUSER.q0) / (TROUSER.q1 - TROUSER.q0)) * lerp(lerp(0.0035, 0.0012, sstep(0.72, 0.84, q)), 0.0095, sstep(0.62, 0.4, q)) * sstep(0.243, 0.262, q) * sstep(1.05, 1.0, q);

/** Rows are packed where the drapes break. */
const rowY = (() => {
  const w = (y: number) => (y < 0.19 ? 0.5 : y < 0.4 ? 1.9 : y > 0.95 ? 1.2 : 0.9), ys = [TROUSER.q0], N = 2000, acc = [0];
  for (let k = 1; k <= N; k++) { const y = lerp(TROUSER.q0, TROUSER.q1, k / N); ys.push(y); acc.push(acc[k - 1] + w(y)); }
  return (t: number) => { const q = t * acc[N]; let a = 0, b = N; while (b - a > 1) { const m = (a + b) >> 1; if (acc[m] <= q) a = m; else b = m; } return lerp(ys[a], ys[b], (q - acc[a]) / (acc[b] - acc[a])); };
})();

export function buildTrousers(): Geo {
  const all = new Geo(), NU = 90, NV = 112, W = NU + 1;
  for (const s of [1, -1]) {
    const g = new Geo();
    for (let j = 0; j <= NV; j++) { const y = rowY(j / NV), [cf, cb] = corners(y), f0 = Math.round(NU * 0.39), b0 = Math.round(NU * 0.11); for (let i = 0; i <= NU; i++) {
      // One grid column runs exactly along each centre seam
      const a = i <= b0 ? lerp(-Math.PI, cb, i / b0) : i <= f0 ? lerp(cb, cf, (i - b0) / (f0 - b0)) : lerp(cf, Math.PI, (i - f0) / (NU - f0)), u = (a / Math.PI + 1) / 2; g.v(trouserPoint(s, i === NU ? -Math.PI : a, y, relief(s, i === NU ? -Math.PI : a, y) * (y > 0.7 ? sstep(-0.35, -0.6, -Math.abs(a + Math.PI / 2)) : 1)), [0, 1, 0], u, (y - TROUSER.q0) / (TROUSER.q1 - TROUSER.q0)); } }
    // Hidden parts of the centre wall are left out above the crotch.
    const wall = (i: number) => Math.abs(g.p[i * 3]) < 0.0009 && g.p[i * 3 + 1] > 0.9;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const q = j * W + i, l = [q, q + 1, q + W + 1, q + W];
      if (l.every(wall)) continue;
      if (s > 0) g.quad(l[0], l[1], l[2], l[3]); else g.quad(l[0], l[3], l[2], l[1]);
    }
    g.smooth(1e-5);
    for (let i = 0; i < g.count; i++) g.uv[i * 2] = (g.uv[i * 2] + (s > 0 ? 0 : 1)) * 0.45;
    // Deep between the legs stays dark
    g.tint((p, n) => { const k = 1 - 0.6 * sstep(0.02, -0.01, p[0] * s) * sstep(0.95, 0.85, p[1]) * sstep(0.52, 0.68, p[1]) * sstep(0.1, 0.7, Math.max(-n[0] * s, -n[1])); return [k, k, k]; });
    all.add(g);
  }
  return all;
}

/* ---------- Cargo pockets, hip pocket lip and straps ---------- */
const POCKET = { a: 0.4, ha: 0.6, q0: 0.505, q1: 0.748 };
const at4 = (u: number, v: number): [number, number] => [0.9 + 0.1 * clamp(u, 0.004, 0.996), v];
/** Box standing on the leg: one face plus four hard-edged walls. (u, v) run left to right and top to bottom as seen from outside. */
function box(s: number, nu: number, nv: number, P: (u: number, v: number, h: number) => V3, face: (u: number, v: number) => [number, number], wall: number): Geo {
  const g = new Geo(), sheet = (n: number, m: number, f: (i: number, j: number) => V3, uv: (i: number, j: number) => [number, number]) => {
    const h = grid(n, m, (u, v) => f(u, v), { uv }), c = Math.floor(m / 2) * (n + 1) + Math.floor(n / 2);
    return [h, c] as const;
  };
  const out = (h: Geo, c: number, d: V3) => { const n = h.N(c); if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0) h.flip(); g.add(h); };
  const mid = P(0.5, 0.5, 0), top = P(0.5, 0.5, 1);
  out(...sheet(nu, nv, (u, v) => P(u, v, 1), (u, v) => face(s > 0 ? 1 - u : u, v)), sub(top, mid));
  const w: [number, (t: number) => [number, number]][] = [[nv, (t) => [0, t]], [nv, (t) => [1, t]], [nu, (t) => [t, 0]], [nu, (t) => [t, 1]]];
  for (const [n, e] of w) { const a = P(...e(0.5), 0.6), b = P(0.5, 0.5, 0.6); out(...sheet(n, 2, (t, h) => P(...e(t), h), (t, h) => at4(0.02 + 0.96 * t, wall + 0.07 * h)), sub(a, b)); }
  return g;
}
export function buildPockets(): Geo {
  const all = new Geo();
  for (const s of [1, -1]) {
    const { a: A0, ha, q0, q1 } = POCKET;
    // Flattened across the leg, so the corners stand clear like a real bellows pocket.
    const flat = (da: number) => 0.1 * (1 / Math.cos(da) - 1) * 0.62;
    const body = (u: number, v: number, h: number): V3 => {
      const da = (u * 2 - 1) * ha * lerp(0.93, 1, v), depth = lerp(0.012, 0.031, Math.pow(v, 0.8)), puff = 0.005 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
      const q = lerp(q1 - 0.012, q0, v) - 0.006 * (1 - h) * (v > 0.5 ? -1 : 1), pleat = -0.004 * gauss(u - 0.42, 0.03);
      return trouserPoint(s, A0 + da * (1 + 0.03 * (1 - h)), q, h < 1e-6 ? -0.006 : flat(da) * h + (depth + puff + pleat) * h);
    };
    all.add(box(s, 18, 22, body, (u, v) => at4(u, 0.99 - 0.48 * v), 0.12));
    const flap = (u: number, v: number, h: number): V3 => {
      const da = (u * 2 - 1) * ha * 1.07, q = q1 + 0.014 - v * (0.066 + 0.004 * Math.sin(u * Math.PI));
      return trouserPoint(s, A0 + da, q, h < 1e-6 && v < 0.02 ? -0.004 : flat(da) + lerp(0.006, 0.0245, Math.pow(v, 0.7)) + 0.0045 * h - (h < 1e-6 ? 0.006 : 0));
    };
    all.add(box(s, 18, 8, flap, (u, v) => at4(u, 0.49 - 0.18 * v), 0.12));
    // Snap button
    const ub = s > 0 ? 0.8 : 0.2, bp = flap(ub, 0.68, 1), bn = norm(cross(sub(flap(ub + 0.02, 0.68, 1), bp), sub(flap(ub, 0.72, 1), bp))), bo = Math.sign(bn[0] * s * Math.sin(A0) + bn[2] * Math.cos(A0)) || 1;
    const b = lathe([[0.0066, -0.001], [0.0066, 0.0012], [0.0052, 0.0022], [0.0036, 0.0016], [0, 0.0014]], 18);
    b.xf(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...bn).multiplyScalar(bo)))).map((p) => [p[0] + bp[0], p[1] + bp[1], p[2] + bp[2]]);
    for (let i = 0; i < b.count; i++) { b.uv[i * 2] = 0.95; b.uv[i * 2 + 1] = 0.25; }
    all.add(b);
    // Flat webbing strap hanging from the back corner of the pocket
    const top = trouserPoint(s, A0 + ha * 0.86, q0 + 0.012, 0.03), L = 0.215, W = 0.0085;
    const strap = grid(3, 22, (u, v) => { const x = (u - 0.5) * 2 * W; return [top[0] + s * (0.012 * Math.sin(v * 2.4) - 0.7 * x), top[1] - L * v, top[2] + x * 0.7 - 0.012 * v + 0.004 * Math.sin(v * 5)]; }, { uv: () => [0.95, 0.15] });
    const sh = shell(strap, 3, 22, 0.0022); all.add(sh.outer.add(sh.inner).add(sh.edge).tint(() => [0.55, 0.55, 0.55]));
    // Slanted hip pocket: the front edge stands proud and folds back over the opening.
    const open = s > 0 ? 0.034 : 0.0035, A = (t: number) => lerp(0.68, 1.62, t), Q = (t: number) => lerp(1.03, 0.915, t);
    const lip = grid(26, 8, (t, k) => {
      const w = Math.sin(Math.PI * clamp(t * 0.94 + 0.03)) ** 0.6, roll = k < 0.8 ? k / 0.8 : 1, d = (1 - roll) * 0.42 * w;
      return trouserPoint(s, A(t) - d, Q(t) - d * 0.03, lerp(-0.0015, open * w + 0.002, roll * roll) - (k > 0.8 ? ((k - 0.8) / 0.2) * (open * w + 0.004) : 0));
    }, { uv: (t, k) => [0.905 + 0.09 * t, k > 0.7 ? 0.05 : 0.25] });
    const c = 4 * 27 + 13, n = lip.N(c); if (n[0] * s + n[2] < 0) lip.flip();
    all.add(lip.tint(() => [0.8, 0.8, 0.8]));
  }
  return all;
}
