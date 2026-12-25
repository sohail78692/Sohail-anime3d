import { V3, clamp, curve, gauss, lerp, mad, noise3, norm, path, sstep, sub } from '../../core/math';
import { J, RAISE, handPoint } from '../spec';
import shirtFolds from '../data/shirtFolds.json';
import { foldRelief } from './folds';

/* Shared surface definitions. Mesh builders, spring chains and textures all sample these. */

type Row = [v: number, y: number, a: number, b: number, zc: number, drop: number, tilt: number];
function rings(rows: Row[]) {
  const c = [1, 2, 3, 4, 5, 6].map((k) => curve(rows.map((r) => [r[0], r[k]])));
  return (v: number) => c.map((f) => f(v)) as [number, number, number, number, number, number];
}
/** Superellipse ring point; phi = 0 front, increasing toward his right (-x). */
const onRing = (r: [number, number, number, number, number, number], phi: number, off: number, n = 2.3): V3 => {
  const [y, a, b, zc, drop, tilt] = r, s = Math.sin(phi), c = Math.cos(phi), e = 2 / n;
  return [
    -Math.sign(s) * Math.pow(Math.abs(s), e) * (a + off),
    y - drop * s * s - tilt * c,
    zc + Math.sign(c) * Math.pow(Math.abs(c), e) * (b + off),
  ];
};
/** Sharp-crested fold profile. */
export const crease = (x: number) => { const s = Math.sin(x); return Math.sign(s) * (1 - Math.pow(1 - Math.abs(s), 1.7)); };

/* ---------- Haori ----------
 * The coat is drawn as it is worn: arms lowered, skirt caught by the wind. The parts near the arms are then
 * carried back to the bind pose by undoing the skinning, so the worn shape comes back exactly in the stance.
 */
/** Swing of the upper arm between the bind pose and the worn pose, radians. */
export const WORN = 0.42;
/** Undo a blended arm swing of weight w about the shoulder joint. */
export function unwear(p: V3, side: number, w: number): V3 {
  if (w <= 0) return p;
  const j = J.upperArm(side), th = -side * WORN, c = 1 - w + w * Math.cos(th), s = w * Math.sin(th), det = c * c + s * s, X = p[0] - j[0], Y = p[1] - j[1];
  return [j[0] + (c * X + s * Y) / det, j[1] + (-s * X + c * Y) / det, p[2]];
}
const coatRing = rings([
  [0, 1.518, 0.078, 0.082, -0.022, 0, 0.018], [0.04, 1.511, 0.104, 0.098, -0.02, 0.008, 0.014], [0.08, 1.505, 0.149, 0.115, -0.016, 0.016, 0.008],
  [0.12, 1.491, 0.184, 0.128, -0.013, 0.024, 0.004], [0.16, 1.466, 0.207, 0.136, -0.011, 0.03, 0], [0.195, 1.43, 0.219, 0.141, -0.01, 0.022, 0],
  [0.22, 1.395, 0.219, 0.143, -0.009, 0.012, 0], [0.245, 1.355, 0.203, 0.144, -0.008, 0, 0], [0.28, 1.315, 0.193, 0.144, -0.008, 0, 0],
  [0.36, 1.225, 0.186, 0.141, -0.006, 0, 0], [0.43, 1.14, 0.171, 0.133, -0.003, 0, 0], [0.475, 1.09, 0.171, 0.131, -0.002, 0, 0], [0.5, 1.055, 0.179, 0.137, -0.002, 0, 0],
]);
/** Azimuth of the front fold line. */
const coatOpen = curve([[0, 1.05], [0.04, 0.84], [0.08, 0.6], [0.12, 0.45], [0.16, 0.37], [0.2, 0.33], [0.28, 0.36], [0.36, 0.47], [0.44, 0.65], [0.5, 0.88]]);
const sideCut = curve([[0.07, 0], [0.15, 0.1], [0.24, 0.15], [0.34, 0.19], [0.44, 0.23], [0.5, 0.24]]);
/** Share of the cloth width, at each front edge, that is turned out to show the lining. */
export const LAPEL = 0.09;
/**
 * Hem line in the wind, as [u, x, y, z] from the turned-out right edge, round the back, to the left edge. Straight
 * rulings from the waist to this line give the big cone folds: broad panels ending in a rolled return.
 * The paintings contradict each other about how the skirt blows, so it is modelled three times over one cloth: at rest
 * (also seen from his left), from his right front, and from behind. The mesh drifts between them as the viewer walks round.
 */
type HemKey = [u: number, x: number, y: number, z: number];
const HEMS: HemKey[][] = [
  [[0, -0.385, 0.6, -0.07], [0.045, -0.38, 0.61, -0.06], [0.09, -0.36, 0.585, -0.09], [0.12, -0.385, 0.55, -0.14], [0.15, -0.42, 0.53, -0.18], [0.2, -0.47, 0.526, -0.25], [0.25, -0.43, 0.51, -0.38], [0.31, -0.32, 0.48, -0.5],
    [0.37, -0.17, 0.465, -0.55], [0.4, -0.13, 0.475, -0.47], [0.5, 0.06, 0.47, -0.52], [0.55, 0.17, 0.48, -0.52], [0.62, 0.272, 0.538, -0.5], [0.69, 0.42, 0.56, -0.45], [0.76, 0.535, 0.59, -0.37],
    [0.81, 0.5, 0.52, -0.33], [0.86, 0.425, 0.475, -0.27], [0.885, 0.395, 0.5, -0.2], [0.91, 0.378, 0.54, -0.12], [0.945, 0.47, 0.612, -0.07], [0.98, 0.58, 0.592, -0.065], [1, 0.62, 0.558, -0.09]],
  [[0, -0.505, 0.612, -0.03], [0.045, -0.452, 0.634, 0.012], [0.09, -0.395, 0.62, 0.035], [0.115, -0.425, 0.575, -0.02], [0.135, -0.465, 0.53, -0.075], [0.16, -0.508, 0.468, -0.12], [0.21, -0.5, 0.58, -0.32], [0.25, -0.42, 0.545, -0.42], [0.31, -0.28, 0.51, -0.52],
    [0.37, -0.15, 0.49, -0.55], [0.4, -0.12, 0.5, -0.47], [0.5, 0.08, 0.49, -0.52], [0.595, 0.26, 0.47, -0.54], [0.625, 0.27, 0.49, -0.46], [0.69, 0.38, 0.5, -0.42], [0.76, 0.5, 0.535, -0.34],
    [0.85, 0.53, 0.55, -0.21], [0.91, 0.555, 0.578, -0.12], [0.955, 0.57, 0.59, -0.18], [1, 0.565, 0.59, -0.24]],
  [[0, 0.02, 0.503, -0.2], [0.045, -0.02, 0.496, -0.22], [0.09, -0.06, 0.488, -0.26], [0.14, -0.1, 0.405, -0.33], [0.25, -0.025, 0.42, -0.42], [0.31, 0.085, 0.445, -0.5], [0.37, 0.185, 0.428, -0.54], [0.4, 0.158, 0.407, -0.44],
    [0.5, 0.334, 0.457, -0.52], [0.595, 0.48, 0.485, -0.56], [0.625, 0.468, 0.468, -0.46], [0.69, 0.557, 0.5, -0.47], [0.76, 0.631, 0.501, -0.36], [0.8, 0.609, 0.455, -0.27], [0.85, 0.558, 0.395, -0.2], [0.905, 0.504, 0.35, -0.16],
    [0.93, 0.47, 0.46, -0.14], [0.96, 0.437, 0.39, -0.12], [1, 0.395, 0.34, -0.12]],
];
/** Which of the hem lines a coat is built on. */
export type CoatShape = 0 | 1 | 2;
const hemAxes = HEMS.map((h) => [1, 2, 3].map((a) => curve(h.map((k): [number, number] => [k[0], k[a]]))));
const hemAt = (u: number, shape: CoatShape): V3 => { const [x, y, z] = hemAxes[shape]; return [x(u), y(u), z(u)]; };
/** One long sharp-crested fold: a ridge that is `w` radians wide either side of its crest. */
const ridge = (x: number, w: number) => { const t = Math.abs(Math.atan2(Math.sin(x), Math.cos(x))) / w; return t >= 1 ? 0 : (1 - t) * (1 - t) * (1 + 0.6 * t); };

/** Coat above the waist, worn. */
function coatTop(u: number, v: number, folds: number, shape: CoatShape): V3 {
  // The right front falls straight from the collar; the left one is pushed back behind the pocketed hand.
  const e = Math.min(u, 1 - u), sg = u < 0.5 ? 1 : -1, L = sstep(0.36, 0.64, u), o = coatOpen(v) + (1 - L) * (0.13 * sstep(0.1, 0.22, v) * sstep(0.36, 0.24, v) - 0.3 * sstep(0.34, 0.5, v)) + L * sideCut(v);
  // Turned-out strip along each front edge: a thin pale line at the chest, widening to the waist.
  const over = clamp(1 - e / LAPEL), wide = 0.003 + lerp(0.16, 0.012, L) * sstep(0.29, 0.44, v) + lerp(0.17, 0.09, L) * sstep(0.38, 0.52, v);
  const phi = e < LAPEL ? (sg > 0 ? 0 : Math.PI * 2) + sg * (o + over * wide) : o + ((u - LAPEL) / (1 - 2 * LAPEL)) * (Math.PI * 2 - 2 * o);
  const q = phi > Math.PI ? phi - Math.PI * 2 : phi, a = Math.abs(q), S = Math.sign(q), front = clamp(Math.cos(phi)), mid = sstep(0.1, 0.22, v);
  let d = 0;
  // Front panels: two long folds dropping from the shoulder to the waist
  d += mid * 0.007 * ridge(a - lerp(1.28, 0.98, sstep(0.14, 0.5, v)), 0.2);
  d += mid * 0.005 * ridge(a - lerp(1.62, 1.42, sstep(0.18, 0.5, v)), 0.2) * sstep(0.2, 0.36, v);
  // Back: pulls from the armholes toward the belt, gathered at the waist
  const g = sstep(0.24, 0.47, v);
  d += g * 0.012 * ridge(q - S * lerp(2.02, 2.62, g), 0.24);
  d += g * 0.009 * ridge(q - S * lerp(1.72, 2.2, g), 0.2);
  d += 0.006 * sstep(0.38, 0.49, v) * ridge(q - 2.95, 0.16);
  const p = onRing(coatRing(v), phi, d * folds + 0.002 + (0.0004 + 0.01 * sstep(0.29, 0.5, v)) * Math.sin(Math.min(1, over * 1.6) * Math.PI * 0.5) * sstep(0, 0.12, v));
  p[2] += front * 0.014 * sstep(0.2, 0.45, v);
  return p;
}
export function coatWorn(u: number, v: number, folds = 1, shape: CoatShape = 0): V3 {
  if (v <= 0.5) return coatTop(u, v, folds, shape);
  const t = (v - 0.5) / 0.5, a = coatTop(u, 0.5, folds, shape), h = hemAt(u, shape), b = coatTop(u, 0.44, folds, shape);
  // Leaves the waist along the fitted line, then runs straight to the hem.
  const g = Math.pow(t, shape === 2 ? 1.12 + 0.35 * sstep(0.66, 0.8, u) : 1.12), slip = 0.16 * t * (1 - t) * (1 - t);
  return [lerp(a[0], h[0], g) + (a[0] - b[0]) * slip, lerp(a[1], h[1], t), lerp(a[2], h[2], g) + (a[2] - b[2]) * slip];
}
/** Share of the arm swing taken by the coat's shoulder, at a worn point. */
export const coatSwing = (p: V3) => 0.5 * sstep(0.125, 0.235, Math.abs(p[0])) * sstep(1.27, 1.4, p[1]);
export function coatPoint(u: number, v: number, folds = 1, shape: CoatShape = 0): V3 {
  const p = coatWorn(u, v, folds, shape);
  if (v < 0.4) return coatBind(p);
  // `warp` treats points far out to the side as arms; ask for the height that lands on the plain leg stretch.
  const a = clamp((Math.abs(p[0]) - 0.42) / 0.05), k = RAISE / (0.98 - 0.112);
  if (a > 0 && p[1] < 0.98) p[1] = (p[1] + (p[1] - 0.112) * k - RAISE * a + k * 0.112 * (1 - a)) / (1 + k * (1 - a));
  return p;
}
export const coatBind = (p: V3): V3 => unwear(p, p[0] < 0 ? -1 : 1, coatSwing(p));
/** v of the coat for a given height, for placing chains and patterns. */
export const COAT_LEVELS = [0.5, 0.625, 0.75, 0.875, 1.0];
export const COAT_CHAINS = 17;

/* ---------- Sleeves (haori): s 0..1 shoulder to cuff, w angle round the arm (0 = outside, + = front) ---------- */
export const SLEEVE = { l0: -0.022, l1: 0.5 };
const slO = curve([[-0.022, 0.012], [0.02, 0.032], [0.05, 0.044], [0.1, 0.055], [0.2, 0.077], [0.35, 0.109], [0.5, 0.141]]);
const slI = curve([[-0.022, 0.03], [0.02, 0.06], [0.1, 0.08], [0.2, 0.09], [0.35, 0.106], [0.5, 0.118]]);
const slB = curve([[-0.022, 0.03], [0.02, 0.052], [0.06, 0.073], [0.1, 0.092], [0.18, 0.103], [0.3, 0.128], [0.5, 0.17]]);
const SL_TILT = 0.29;
/** Angle round the arm for an even share of the cuff's girth, so cloth and pattern are not stretched where it is cut square. */
const sleeveTurn = (() => {
  const n = 1440, L = [0]; let p = sleeveCut(1, 1, 0, 0);
  for (let k = 1; k <= n; k++) { const q = sleeveCut(1, 1, (k / n) * Math.PI * 2, 0); L.push(L[k - 1] + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])); p = q; }
  return (w: number) => {
    const t = w / (Math.PI * 2), o = Math.floor(t), s = (t - o) * L[n]; let a = 0, b = n;
    while (b - a > 1) { const c = (a + b) >> 1; if (L[c] <= s) a = c; else b = c; }
    return (o + (a + (s - L[a]) / (L[b] - L[a])) / n) * Math.PI * 2;
  };
})();
/** Sleeve as worn, arm hanging. */
export const sleeveWorn = (side: number, s: number, w: number, folds = 1, shape: CoatShape = 0): V3 => {
  const p = sleeveCut(side, s, sleeveTurn(w), folds);
  if (shape !== 2) return p;
  // Seen from behind the sleeves hang in against the body: the right one laps over the waist, the left one falls narrower and lower.
  const k = sstep(0.22, 1, s), q = Math.cos(sleeveTurn(w)), inner = sstep(0.35, -0.75, q), outer = 1 - inner;
  return side > 0 ? [p[0] + k * (0.055 * inner - 0.02 * outer), p[1] - k * (0.03 + 0.02 * inner), p[2]] : [p[0] + k * (0.09 * inner + 0.05 * outer), p[1] + k * 0.02, p[2] - k * 0.07 * inner];
};
function sleeveCut(side: number, s: number, w: number, folds: number): V3 {
  const l = lerp(SLEEVE.l0, SLEEVE.l1, s), c = Math.cos(w), n = Math.sin(w), k = sstep(0.12, 0.95, s);
  let d = 0.021 * k * (ridge(w - 1.0, 0.62) + 0.9 * ridge(w + 0.75, 0.62)) + 0.018 * k * (ridge(w - 2.2, 0.6) + ridge(w + 2.05, 0.7));
  d -= 0.009 * k;
  // A pull running from the armhole down the front and back of the sleeve
  d += 0.006 * sstep(0.1, 0.25, s) * sstep(0.85, 0.4, s) * (ridge(w - lerp(1.9, 0.5, s), 0.4) + ridge(w + lerp(1.8, 0.4, s), 0.4));
  d *= folds;
  // Cut flat like a kimono sleeve: rounded outside, squarer toward the body so it wraps round the side.
  const back = Math.max(0, -n) * k * sstep(0.05, 0.6, -c), e = 1 - 0.45 * sstep(0, 0.5, back), C = Math.sign(c) * Math.pow(Math.abs(c), e), N = Math.sign(n) * Math.pow(Math.abs(n), e);
  const out = ((c > 0 ? slO(l) : slI(l)) + d) * C - 0.045 * back, fz = (slB(l) + d) * N, st = Math.sin(SL_TILT), ct = Math.cos(SL_TILT);
  return [side * (0.17 + st * l + ct * out), 1.45 - ct * l + st * out, -0.012 - 0.075 * s * s + fz];
}
/** Share of the arm swing at a point along the sleeve; the armhole itself stays with the coat. */
export const sleeveSwing = (s: number) => sstep(-0.05, 0.17, lerp(SLEEVE.l0, SLEEVE.l1, s));
export const sleevePoint = (side: number, s: number, w: number, folds = 1, shape: CoatShape = 0): V3 => unwear(sleeveWorn(side, s, w, folds, shape), side, sleeveSwing(s));
export const SLEEVE_CHAINS = 8;
export const SLEEVE_LEVELS = [0.5, 0.75, 1.0];

/* ---------- Inner shirt ---------- */
const shirtRing = rings([
  [0, 1.512, 0.066, 0.068, -0.02, 0, 0.02], [0.05, 1.5, 0.1, 0.084, -0.018, 0.006, 0.014], [0.1, 1.478, 0.145, 0.1, -0.014, 0.012, 0.006],
  [0.15, 1.446, 0.177, 0.112, -0.01, 0.012, 0], [0.2, 1.4, 0.19, 0.12, -0.008, 0, 0], [0.3, 1.3, 0.18, 0.125, -0.006, 0, 0],
  [0.45, 1.17, 0.161, 0.115, -0.004, 0, 0], [0.525, 1.1, 0.162, 0.1205, -0.002, 0, 0], [0.565, 1.066, 0.154, 0.113, -0.002, 0, 0], [0.66, 0.99, 0.15, 0.11, 0, 0, 0],
]);
const shirtSunk = foldRelief(shirtFolds.mid, 1, 0.52, 0.02, 1.5e-4);
/** Chart: u = phi / 2pi + 1/2, v = row / 0.66 from the neck down. */
export function shirtPoint(phi: number, v: number, off = 0): V3 {
  return onRing(shirtRing(v), phi, off + 0.0062 * shirtSunk(phi / (Math.PI * 2) + 0.5, v / 0.66) * sstep(0.18, 0.3, v) * sstep(0.62, 0.56, v), 2.25);
}
/** Neckline: v at which the shirt starts, for azimuth phi in [-pi, pi]. */
const neckCut = curve([[0, 0.212], [0.1, 0.176], [0.2, 0.14], [0.32, 0.1], [0.5, 0.062], [0.8, 0.028], [1.3, 0.014], [3.15, 0.012]]);
export const neckline = (phi: number) => neckCut(Math.abs(phi));

/** Approximate signed distance to a ring-lofted garment body. */
const ringDist = (ring: typeof coatRing, n: number) => (p: V3): number => {
  const q = (x: number, y: number, z: number) => {
    const phi = Math.atan2(-x, z + 0.012), s = Math.sin(phi), c = Math.cos(phi);
    let a = 0, b = 1;
    for (let k = 0; k < 14; k++) { const m = (a + b) / 2, r = ring(m); if (r[0] - r[4] * s * s - r[5] * c > y) a = m; else b = m; }
    const r = ring((a + b) / 2);
    return (Math.pow(Math.pow(Math.abs(x) / r[1], n) + Math.pow(Math.abs(z - r[3]) / r[2], n), 1 / n) - 1) * Math.min(r[1], r[2]);
  };
  const e = 0.004, d = q(p[0], p[1], p[2]);
  const g = Math.hypot(q(p[0] + e, p[1], p[2]) - q(p[0] - e, p[1], p[2]), q(p[0], p[1] + e, p[2]) - q(p[0], p[1] - e, p[2]), q(p[0], p[1], p[2] + e) - q(p[0], p[1], p[2] - e)) / (2 * e);
  return d / Math.max(0.6, g);
};
/** Signed distance from the worn coat body, valid above the waist. */
export const coatDist = ringDist(coatRing, 2.3);
export const shirtDist = ringDist(shirtRing, 2.25);

/**
 * Seat a sleeve head on the garment body. The arms are modelled raised but worn lowered, so the fit is made
 * with the arm hanging: skin the point into that pose, limit how far it stands off, and undo the skinning.
 * `x` = metres from the sleeve's open end, `torso` = share of the vertex that follows the chest.
 */
export function seatSleeve(p: V3, side: number, x: number, torso: number, which: 'coat' | 'shirt'): V3 {
  if (x > 0.17) return p;
  const dist = which === 'coat' ? coatDist : shirtDist, j = J.upperArm(side), a = sub(j, J.shoulder(side)), b = sub(J.lowerArm(side), j), ax = norm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  const w = sstep(-0.055, 0.055, (p[0] - j[0]) * ax[0] + (p[1] - j[1]) * ax[1] + (p[2] - j[2]) * ax[2]) * (1 - torso), th = -side * 0.42;
  const c = 1 - w + w * Math.cos(th), s = w * Math.sin(th), det = c * c + s * s;
  const to = (v: V3): V3 => { const X = v[0] - j[0], Y = v[1] - j[1]; return [j[0] + c * X - s * Y, j[1] + s * X + c * Y, v[2]]; };
  const from = (v: V3): V3 => { const X = v[0] - j[0], Y = v[1] - j[1]; return [j[0] + (c * X + s * Y) / det, j[1] + (-s * X + c * Y) / det, v[2]]; };
  const want = -0.008 + 0.12 * x + 7 * x * x, fade = sstep(0.17, 0.09, x);
  let q = to(p);
  for (let k = 0; k < 5; k++) {
    const over = dist(q) - want;
    if (over < 2e-4) break;
    const e = 0.004, n = norm([dist([q[0] + e, q[1], q[2]]) - dist([q[0] - e, q[1], q[2]]), dist([q[0], q[1] + e, q[2]]) - dist([q[0], q[1] - e, q[2]]), dist([q[0], q[1], q[2] + e]) - dist([q[0], q[1], q[2] - e])]);
    q = mad(q, n, -over * fade * 0.9);
  }
  return from(q);
}

/* ---------- Sash ---------- */
export const sashPoint = (phi: number, y: number, off: number): V3 => onRing([y, 0.163, 0.124, -0.001, 0, 0], phi, off, 2.2);
export const KNOT = { phi: -0.27, x: 0.037 };
/** Two fold lines run round the sash (e in [-1, 1] from bottom to top) and gather into the knot. */
export const sashFold = (phi: number): [number, number] => {
  const k = Math.exp(-Math.abs(phi - KNOT.phi) / 0.55);
  return [lerp(-0.42 + 0.16 * Math.sin(phi * 1.5 + 0.6), -0.12, k), lerp(0.36 + 0.2 * Math.sin(phi + 2.2), 0.2, k)];
};
export const SASH_TAILS = [
  { name: 'sashA', x0: 0.034, x1: 0.037, len: 0.215, w: 0.0215 },
  { name: 'sashB', x0: 0.05, x1: 0.098, len: 0.095, w: 0.0145 },
];
export const tailPoint = (k: number, t: number, u: number): V3 => {
  const T = SASH_TAILS[k], w = T.w * lerp(0.42, 1, sstep(0, 0.55, t)), lean = k ? 0.42 : 0.03;
  const x = lerp(T.x0, T.x1, k ? Math.pow(t, 0.85) : t) + u * w * Math.cos(lean), y = 1.032 - T.len * t + u * w * Math.sin(lean) - (k ? 0 : t * t * (0.004 + 0.007 * u));
  // Hangs clear of the trousers, creased down the middle where it leaves the knot
  const z = 0.139 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / 0.215, 2.25)), 1 / 2.25) + lerp(0.002, 0.021, sstep(0, 0.35, t));
  return [x, y, z + 0.006 * (1 - Math.abs(u)) * sstep(0.75, 0, t) - 0.002 * u * u + 0.004 * Math.sin(t * 3)];
};
