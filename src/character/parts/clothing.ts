import { Geo, grid, lathe, orient, shell, surfaceNets, tube, project } from '../../core/geo';
import { V3, axis, clamp, cross, curve, gauss, lerp, mad, noise3, norm, path, sstep, sub } from '../../core/math';
import { CoatShape, KNOT, SASH_TAILS, coatBind, coatDist, coatPoint, coatWorn, neckline, sashFold, sashPoint, seatSleeve, shirtDist, shirtPoint, sleevePoint, sleeveSwing, sleeveWorn, tailPoint, unwear } from './garment';
import { skinField } from './headField';
import { J, handPoint } from '../spec';
import * as THREE from 'three';

/* ================= Haori ================= */
/** Light and dark from the cloth's own shape: folds darken in the valley and catch light on the crest. */
function cavity(g: Geo, nu: number, nv: number, amount: number, wrap = false) {
  const W = nu + 1, R = 3, out: number[] = [];
  for (let i = 0; i < g.count; i++) {
    const x = i % W, y = (i - x) / W, P = g.P(i), N = g.N(i); let h = 0;
    for (const k of [2, 2 * R]) {
      const at = (q: number) => g.P(y * W + (wrap ? ((q % nu) + nu) % nu : clamp(q, 0, nu))), a = at(x - k), b = at(x + k), w = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) + 0.006;
      h += ((a[0] + b[0] - 2 * P[0]) * N[0] + (a[1] + b[1] - 2 * P[1]) * N[1] + (a[2] + b[2] - 2 * P[2]) * N[2]) / w;
    }
    out.push(1 - clamp(h * amount, -0.1, 0.42));
  }
  return g.tint((_p, _n, i) => [out[i], out[i], out[i]]);
}

export function buildCoatBody(shape: CoatShape = 0) {
  const NU = 176, NV = 70;
  // More rows over the shoulders; the skirt is ruled and needs fewer.
  const V = curve([[0, 0], [0.3, 0.2], [0.42, 0.3], [0.62, 0.5], [1, 1]]);
  const body = (x: number, y: number, z: number) => skinField(x, y, z, 0);
  const at = (u: number, v: number): V3 => {
    const p = coatWorn(u, v, 1, shape), k = sstep(0.17, 0.11, Math.abs(p[0]));
    if (v > 0.3 || k <= 0) return coatPoint(u, v, 1, shape); // clear the neck and collarbones only, never the raised arm
    const q = skinPush(p, 0.0165, body); return coatBind([lerp(p[0], q[0], k), lerp(p[1], q[1], k), lerp(p[2], q[2], k)]);
  };
  // One column moves up against the tucked-under edge, so its shadow starts at a clean line
  const U = (u: number) => (Math.round(u * NU) === 43 ? 0.2494 : u);
  const g = cavity(grid(NU, NV, (u, v) => at(U(u), V(v)), { uv: (u, v) => [U(u), 1 - V(v)] }), NU, NV, 2.2);
  const s = shell(g, NU, NV, 0.0026);
  if (shape === 2) {
    // From behind, the tucked-under right front and the inside of the rolled folds are in full shadow
    const dim = (q: Geo, f: (u: number) => number) => q.tint((_p, _n, i) => { const k = lerp(1, f(q.uv[i * 2]), sstep(0.45, 0.7, 1 - q.uv[i * 2 + 1])); return [q.c[i * 3] * k, q.c[i * 3 + 1] * k, q.c[i * 3 + 2] * k]; });
    dim(s.outer, (u) => (u < 0.25 ? 0.06 : 1)); dim(s.edge, (u) => (u < 0.25 ? 0.06 : 1)); dim(s.inner, (u) => (u > 0.755 && u < 0.915 ? 1 : 0.06));
  }
  return s;
}

export function buildSleeve(side: number, shape: CoatShape = 0) {
  const NU = 80, NV = 44;
  // For the right arm the angle runs the other way so normals stay outward.
  const g = cavity(grid(NU, NV, (u, v) => sleevePoint(side, v, u * Math.PI * 2 * side, 1, shape), { wrapU: true, uv: (u, v) => [u, 1 - v] }), NU, NV, 1.6, true);
  const s = shell(g, NU, NV, 0.004, true);
  // Armhole seam: a sewn line where the sleeve leaves the body of the coat.
  const n = 96, M = 5, seam = new Geo();
  for (let i = 0; i <= n; i++) {
    const w = (i / n) * Math.PI * 2 * side; let a = 0, b = 0.45;
    for (let k = 0; k < 16; k++) { const m = (a + b) / 2; if (coatDist(sleeveWorn(side, m, w)) < 0.0035) a = m; else b = m; }
    const e = 0.004, p = sleeveWorn(side, b, w), du = sub(sleeveWorn(side, b, w + e * side), p), dv = sub(sleeveWorn(side, b + e, w), p), N = norm(cross(du, dv)), T = norm(dv);
    for (let j = 0; j <= M; j++) {
      const t = (j / M) * Math.PI, q = mad(mad(p, T, 0.0021 * Math.cos(t)), N, 0.0016 * Math.sin(t) - 0.0004);
      seam.v(unwear(q, side, sleeveSwing(b)), norm([N[0] * Math.sin(t) + T[0] * Math.cos(t), N[1] * Math.sin(t) + T[1] * Math.cos(t), N[2] * Math.sin(t) + T[2] * Math.cos(t)]), i / n, 1 - b, [0.12, 0.12, 0.12]);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j; seam.quad(a, a + 1, a + M + 2, a + M + 1); }
  s.edge.add(orient(seam));
  return s;
}

/** Tall crisp stand collar: open at the throat, front corners drawn out to points. */
export function buildCollar() {
  const NU = 92, NV = 12;
  // Round the neck, then straight forward along the open front so each blade shows its full width from the front.
  const TURN = 1.42, END = 0.2;
  const f = (u: number, v: number): V3 => {
    const h = 1 - v, e = Math.min(u, 1 - u), k = clamp(1 - e / END), S = u < 0.5 ? -1 : 1;
    const phi = Math.PI - (Math.PI - TURN) * clamp(Math.abs(u - 0.5) / (0.5 - END)), s = Math.sin(phi), c = Math.cos(phi), side = sstep(2.6, 1.5, phi);
    const flare = 0.004 + 0.014 * h, y0 = 1.507 - 0.013 * c - 0.009 * s * s, tall = 0.052 + 0.024 * side;
    return [S * (s * (0.077 + flare) + h * h * (0.008 * side + 0.012 * k * k) + (S < 0 ? 0.008 * side * h : 0)), y0 + h * tall - k * (0.012 + 0.004 * k) - 0.004 * h * k * k, -0.02 + c * (0.08 + flare * 0.8) + k * ((S < 0 ? 0.08 : 0.052) + (S < 0 ? 0.034 : 0.026) * h * k)];
  };
  const r = shell(grid(NU, NV, f, { uv: (u, v) => [u, 1 - v] }), NU, NV, 0.0036);
  r.edge.tint((p) => { return [1, 1, 1]; });
  return r;
}

/* ================= Shirt ================= */
const skinPush = (p: V3, min: number, f: (x: number, y: number, z: number) => number): V3 => {
  const d = f(p[0], p[1], p[2]);
  return d < min ? project(f, p, min, 2) : p;
};
export function buildShirt(): Geo {
  const NU = 120, NV = 64, body = (x: number, y: number, z: number) => skinField(x, y, z, 0);
  // u starts at the back so the seam is hidden; phi in [-pi, pi]
  const at = (u: number, v: number): V3 => {
    const phi = (u - 0.5) * 2 * Math.PI, t = neckline(phi), q = lerp(t, 0.62, v);
    // The neck edge lies on the skin, so no gap opens beside the neck
    const p = shirtPoint(phi, q), k = sstep(0.075, 0.0, q - t), e = k > 0 ? project(body, p, 0.0055, 8) : p;
    return skinPush([lerp(p[0], e[0], k), lerp(p[1], e[1], k), lerp(p[2], e[2], k)], lerp(0.0065, 0.0055, k), body);
  };
  const g = grid(NU, NV, at, { wrapU: true, uv: (u, v) => [u * 0.75, 1 - lerp(neckline((u - 0.5) * 2 * Math.PI), 0.62, v) / 0.66] });
  const out = g.clone();
  // Turned-in neck edge
  const W = NU + 1, loop = Array.from({ length: W }, (_, i) => i);
  for (let i = 0; i < NU; i++) {
    const a = loop[i], b = loop[i + 1];
    const A = out.P(a), B = out.P(b), na = out.N(a), nb = out.N(b);
    const c = out.v(mad(A, na, -0.005), [0, 1, 0]), d = out.v(mad(B, nb, -0.005), [0, 1, 0]), e = out.v(A, [0, 1, 0]), f = out.v(B, [0, 1, 0]);
    out.quad(e, c, d, f);
  }
  return out;
}
const poly2 = (k: [number, number][]) => (x: number) => { let i = 0; while (i < k.length - 2 && x > k[i + 1][0]) i++; return lerp(k[i][1], k[i + 1][1], clamp((x - k[i][0]) / (k[i + 1][0] - k[i][0]))); };
/** Turned-down collar and buttons. */
export function buildShirtTrim(): Geo {
  const body = (x: number, y: number, z: number) => skinField(x, y, z, 0), all = new Geo(), NU = 72, NV = 10;
  // Height over whatever lies below: skin or shirt
  const over = (x: number, y: number, z: number) => Math.min(body(x, y, z) - 0.0065, y < 1.5 ? shirtDist([x, y, z]) : 1);
  const leafW = poly2([[0, 0.013], [0.27, 0.017], [0.3, 0.05], [0.5, 0.046], [1.2, 0.036], [3.2, 0.034]]);
  for (const s of [1, -1]) {
    // One line round the neck and down the V; the collar stands on it, folds over and ends in a point, the lapel runs on below.
    const at = (phi: number) => project(body, shirtPoint(-s * phi, neckline(phi)), 0.006, 8);
    const cols = Array.from({ length: NU + 1 }, (_, i) => { const u = i / NU; return u < 0.55 ? lerp(Math.PI, 0.62, Math.pow(u / 0.55, 0.9)) : lerp(0.62, 0.004, (u - 0.55) / 0.45); });
    const frame = (phi: number) => {
      const o = at(phi), T = norm(sub(at(Math.max(0, phi - 0.04)), at(phi + 0.04))), e = 0.002;
      const n = norm([body(o[0] + e, o[1], o[2]) - body(o[0] - e, o[1], o[2]), body(o[0], o[1] + e, o[2]) - body(o[0], o[1] - e, o[2]), body(o[0], o[1], o[2] + e) - body(o[0], o[1], o[2] - e)]);
      return { o, n, d: norm(cross(T, n)) };
    };
    const turn = frame(1.57).d[1] < 0 ? 1 : -1, frames = cols.map(frame);
    const f = (u: number, v: number): V3 => {
      const c = Math.round(u * NU), phi = cols[c], { o, n } = frames[c], d: V3 = [frames[c].d[0] * turn, frames[c].d[1] * turn, frames[c].d[2] * turn];
      const stand = 0.013 * sstep(0.12, 0.7, phi) + 0.0015, w = leafW(phi), lay = s > 0 ? 0.0052 : 0.0034;
      if (v < 0.24) return mad(mad(o, n, -0.003 + 0.007 * (v / 0.24)), d, -stand * Math.sin((v / 0.24) * Math.PI * 0.5));
      const k = (v - 0.24) / 0.76, q = mad(mad(o, d, -stand * (1 - k) ** 2 + w * k), n, 0.006), h = lay + 0.005 * (1 - k) ** 1.5 * sstep(0.1, 0.6, phi) + 0.0015 * Math.sin(k * Math.PI);
      return over(q[0], q[1], q[2]) < h || k > 0.3 ? project(over, q, h, 5) : q;
    };
    const g = grid(NU, NV, f), i0 = 5 * (NU + 1) + NU / 2, n = g.N(i0), q = g.P(i0);
    if (n[0] * q[0] + n[2] * (q[2] + 0.02) < 0) g.flip();
    all.add(rimmed(g, NU, NV, 0.0032));
  }
  for (let i = 0; i < all.count; i++) { all.uv[i * 2] = 0.3; all.uv[i * 2 + 1] = 0.02; }
  all.tint(() => [1.22, 1.2, 1.25]);
  for (const v of [0.25, 0.345, 0.44]) {
    const p = shirtPoint(0.03, v, 0.0012), b = lathe([[0.0044, -0.001], [0.0044, 0.001], [0.0036, 0.0017], [0.0025, 0.0011], [0, 0.001]], 14);
    b.xf(new THREE.Matrix4().makeRotationX(Math.PI / 2)).map((q) => [q[0] + p[0], q[1] + p[1], q[2] + p[2]]).tint(() => [1.35, 1.3, 1.4]);
    for (let i = 0; i < b.count; i++) { b.uv[i * 2] = 0.3; b.uv[i * 2 + 1] = 0.02; }
    all.add(b);
  }
  return all;
}
/** Give an open grid visible thickness without a back side. */
function rimmed(g: Geo, nu: number, nv: number, th: number) {
  const s = shell(g, nu, nv, th);
  return s.outer.add(s.edge);
}

const armR = curve([[-0.055, 0.058], [0.0, 0.067], [0.05, 0.064], [0.2, 0.054], [0.282, 0.052], [0.38, 0.049], [0.45, 0.042], [0.456, 0.0375], [0.505, 0.0365], [0.512, 0.034]]);
export function buildShirtSleeve(side: number): Geo {
  const NU = 40, NV = 64, L = (v: number) => lerp(-0.055, 0.51, v);
  const f = (u: number, v: number): V3 => {
    const l = L(v), w = u * Math.PI * 2 * side, cuff = sstep(0.447, 0.456, l);
    let r = armR(l);
    // A few slanting folds inside the elbow and one roll above the cuff
    for (const [l0, amp, ph] of [[0.225, 0.0045, 0.4], [0.262, 0.006, 2.2], [0.3, 0.005, 4.4], [0.345, 0.0035, 1.2], [0.43, 0.0055, 3]]) { const x = l - l0 - 0.016 * Math.sin(w + ph); r += (1 - cuff) * amp * (x < 0 ? Math.exp(x / 0.007) : Math.exp(-x / 0.02)) * (0.65 - 0.35 * Math.cos(w)); }
    const c = Math.cos(w), cap = c > 0 ? 1 - 0.2 * sstep(0.1, -0.05, l) * c : 1;
    let p = handPoint(side, l - 0.534, r * 1.02 * Math.sin(w), r * 0.94 * c * cap);
    const j = J.upperArm(side);
    p = seatSleeve(p, side, l + 0.055, sstep(0.09, 0, Math.hypot(p[0] - j[0], p[1] - j[1])) * 0.7, 'shirt');
    return l < 0.12 ? skinPush(p, 0.006, (x, y, z) => skinField(x, y, z, 0)) : p;
  };
  const g = grid(NU, NV, f, { wrapU: true, uv: (u, v) => [0.76 + 0.23 * u, 1 - v] }), W = NU + 1;
  // Close the cuff back toward the wrist
  for (let i = 0; i < NU; i++) {
    const a = NV * W + i, A = g.P(a), B = g.P(a + 1), c = handPoint(side, 0.51 - 0.534, 0, 0), n = norm(sub(c, handPoint(side, -0.1, 0, 0)));
    const q = (p: V3): V3 => [lerp(p[0], c[0], 0.24), lerp(p[1], c[1], 0.24), lerp(p[2], c[2], 0.24)];
    const ids = [g.v(A, n), g.v(B, n), g.v(q(B), n), g.v(q(A), n)];
    const o = cross(sub(B, A), sub(q(A), A)), front = o[0] * n[0] + o[1] * n[1] + o[2] * n[2] > 0;
    if (front) g.quad(ids[0], ids[1], ids[2], ids[3]); else g.quad(ids[3], ids[2], ids[1], ids[0]);
    for (const k of ids) { g.uv[k * 2] = 0.3; g.uv[k * 2 + 1] = 0.02; }
  }
  return g;
}

/* ================= Sash ================= */
/** Chart: band at v .5-1; below it the knot (u 0-.25) and the two tails (u .25-.5 and .5-.75). */
export function buildSash(): Geo {
  const all = new Geo(), NU = 144, NV = 16;
  const band = grid(NU, NV, (u, v) => {
    const phi = (u - 0.5) * 2 * Math.PI, e = 1 - v * 2, d = Math.abs(phi - KNOT.phi), h = 0.0172 * (1 - 0.2 * Math.exp(-d / 0.16)), [a, b] = sashFold(phi);
    // Each turn laps over the one below: a sharp step at every fold line
    const lap = e > b ? (e - b) / (1 - b) : e > a ? (e - a) / (b - a) : (e + 1) / (a + 1), layer = e > b ? 0.0018 : e > a ? 0.0009 : 0;
    const p = sashPoint(phi, 1.0455 + 0.0025 * Math.sin(phi + 1.2) + e * h, 0.0065 + layer + 0.0014 * (1 - lap) - 0.002 * Math.abs(e) ** 8);
    return p;
  }, { wrapU: true, uv: (u, v) => [u, 1 - v * 0.5] });
  const s = shell(band, NU, NV, 0.0022, true);
  all.add(s.outer).add(s.edge);
  // Knot: a flat pad of cloth rolled over the band from upper right to lower left, with a tuck beside it.
  const zf = sashPoint(KNOT.phi, 1.04, 0.012)[2], kx = KNOT.x, put = (g: Geo, u0: number, u1: number) => { for (let i = 0; i < g.count; i++) { g.uv[i * 2] = lerp(u0, u1, g.uv[i * 2]); g.uv[i * 2 + 1] *= 0.5; } all.add(g.map((p) => [kx + (p[0] - kx) * 0.84, 1.0465 + (p[1] - 1.04) * 0.8, zf - 0.004 + (p[2] - zf) * 0.8])); };
  put(tube(path([[kx - 0.015, 1.063, zf - 0.012], [kx - 0.012, 1.0615, zf + 0.004], [kx - 0.003, 1.05, zf + 0.0135], [kx + 0.004, 1.033, zf + 0.0135], [kx + 0.004, 1.0195, zf + 0.004], [kx + 0.003, 1.016, zf - 0.012]]), {
    seg: 26, sides: 22, pow: 3, up: () => [0, 0, 1], r: (t) => { const m = Math.sin(t * Math.PI); return [0.0135 + 0.0075 * m, 0.0055 + 0.0022 * m]; } }), 0.005, 0.125);
  put(tube(path([[kx + 0.006, 1.063, zf - 0.01], [kx + 0.0155, 1.058, zf + 0.004], [kx + 0.021, 1.043, zf + 0.005], [kx + 0.018, 1.026, zf - 0.008]]), { seg: 14, sides: 14, pow: 2.6, up: () => [0, 0, 1], r: (t) => [0.009 + 0.002 * Math.sin(t * Math.PI), 0.0055] }), 0.13, 0.245);
  SASH_TAILS.forEach((_, k) => {
    const g = grid(8, 34, (u, v) => tailPoint(k, v, u * 2 - 1), { uv: (u, v) => [0.25 * (k + 1) + 0.005 + 0.24 * u, 0.5 - 0.5 * v] });
    if (g.N(100)[2] < 0) g.flip();
    const q = shell(g, 8, 34, 0.0026);
    all.add(q.outer).add(q.inner).add(q.edge);
  });
  return all;
}
