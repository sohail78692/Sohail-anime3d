import { Geo, clip, gradient, grid, lathe, orient, project, skirt, surfaceNets, tube } from '../../core/geo';
import { V3, axis, clamp, cross, curve, dot, lerp, mad, norm, path, smax, smin, sstep, sub } from '../../core/math';
import * as THREE from 'three';
import { J } from '../spec';

/*
 * Leather high-top, drawn from the side views of the art. Shoe space is in FINAL metres (placeShoe undoes the leg
 * stretch): x outward (little-toe side), y up, z toward the toe, ankle axis near z = -0.02.
 */
const halfW = curve([[-0.09, 0.004], [-0.084, 0.02], [-0.07, 0.0325], [-0.035, 0.0365], [0.015, 0.0365], [0.07, 0.0425], [0.11, 0.0455], [0.145, 0.0435], [0.17, 0.0345], [0.186, 0.02], [0.194, 0.004]]);
const midX = curve([[-0.09, 0], [0.03, -0.001], [0.1, 0.002], [0.15, -0.001], [0.196, -0.009]]);
/** Centre profile of the vamp: toe box, then the climb under the laces. */
const topY = curve([[-0.09, 0.112], [-0.02, 0.146], [0.03, 0.146], [0.05, 0.138], [0.075, 0.112], [0.1, 0.0865], [0.12, 0.0725], [0.14, 0.067], [0.162, 0.0645], [0.177, 0.0595], [0.187, 0.05], [0.194, 0.037]]);

const upper = (x: number, y: number, z: number) => {
  const w = Math.max(0.004, halfW(z)), h = topY(z) - 0.018, xx = x - midX(z);
  const q = Math.pow(Math.pow(Math.abs(xx) / w, lerp(2.6, 3.1, sstep(0.09, 0.14, z))) + Math.pow(Math.max(0, y - 0.018) / h, 2.6), 1 / 2.6);
  let f = (q - 1) * Math.min(w, 0.03);
  f = smax(f, z - 0.1915, 0.012); f = smax(f, -0.0885 - z, 0.012);
  // Ankle shaft: pinched above the heel, opening out to the padded collar
  const t = clamp((y - 0.08) / 0.085), cz = lerp(-0.02, -0.0165, t), hx = lerp(0.034, 0.0408, t * t * (3 - 2 * t)), hz = lerp(0.056, 0.0585, t);
  const e = Math.hypot(x / hx, (z - cz) / hz), shaft = smax((e - 1) * hx, y - 0.235, 0.01);
  f = smin(f, smax(shaft, 0.06 - y, 0.02), 0.024);
  return smax(f, 0.022 - y, 0.004);
};
/** Top line of the ankle collar: high at the heel tab, a dip behind the ankle bone, highest at the lace flap. */
const collar = curve([[-0.09, 0.161], [-0.075, 0.159], [-0.045, 0.1505], [-0.012, 0.15], [0.018, 0.16], [0.034, 0.1695], [0.06, 0.174]]);

export interface Shoe { white: Geo; black: Geo; rubber: Geo; sole: Geo; lace: Geo; stitch: Geo; tongue: Geo; sock: Geo }

/** Signed distance to a smooth closed outline in the (z, y) side view; negative inside. */
function outline(pts: [number, number][], seg = 5) {
  const f = path(pts.map(([z, y]): V3 => [z, y, 0]), true), n = pts.length * seg, P = Array.from({ length: n }, (_, k) => f(k / n));
  return (z: number, y: number) => {
    let d = 1e9, s = 1;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ex = P[j][0] - P[i][0], ey = P[j][1] - P[i][1], wx = z - P[i][0], wy = y - P[i][1], t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1));
      const bx = wx - ex * t, by = wy - ey * t; d = Math.min(d, bx * bx + by * by);
      const a = y >= P[i][1], b = y < P[j][1], c = ex * wy > ey * wx;
      if ((a && b && c) || (!a && !b && !c)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}
const K: V3 = [1, 1, 1], INK: V3 = [0.18, 0.16, 0.18], HI: V3 = [6, 5.6, 6];

/**
 * A cut leather piece: raised off the shell with a softly rolled edge, and a dark bevel round it that reads as
 * the drawn line between panels.
 */
function piece(base: Geo, f: (p: V3) => number, h: number, to: Geo, col: V3 = K, line = 0.0013, under = 0, hi = true) {
  const r = clip(base, f), g = r.geo; g.tint(() => col);
  const P = g.clone();
  for (let i = 0; i < g.count; i++) g.setP(i, mad(P.P(i), P.N(i), h * (0.6 + 0.4 * sstep(0, 0.0035, -f(P.P(i))))));
  const edge = new Geo(), glint = new Geo();
  for (const l of r.loops) {
    const closed = l[0] === l[l.length - 1], m = l.length, at = (k: number) => P.P(l[closed ? (k + m - 1) % (m - 1) : clamp(k, 0, m - 1)]);
    let vote = 0; const O: V3[] = [];
    for (let k = 0; k < m; k++) { const T = norm(sub(at(k + 2), at(k - 2))), o = norm(cross(T, P.N(l[k]))); O.push(o); vote += f(mad(at(k), o, 0.001)) - f(mad(at(k), o, -0.001)); }
    let a = -1, b = -1, ga = -1, gb = -1;
    for (let k = 0; k < m; k++) {
      const n = P.N(l[k]), o: V3 = vote < 0 ? [-O[k][0], -O[k][1], -O[k][2]] : O[k], p = P.P(l[k]), nn = norm(mad(n, o, 0.7));
      if (hi) { const u = o[1] * 0.8 + o[2] * 0.35, w = 0.0009 * sstep(0.15, 0.6, u) * sstep(0, 5, Math.min(k, m - 1 - k) + (closed ? 9 : 0)); const c = glint.v(mad(mad(p, n, h * 0.75 + 0.00035), o, -0.0006), nn, 0, 0, HI), d = glint.v(mad(mad(p, n, h * 0.9 + 0.00035), o, -0.0006 - w), nn, 0, 0, HI); if (k) glint.quad(ga, gb, d, c); ga = c; gb = d; }
      const x = edge.v(mad(mad(p, n, h * 0.6 + 0.0001), o, -0.0003), nn, 0, 0, INK), y = edge.v(mad(mad(p, n, under + 0.00015), o, line), nn, 0, 0, INK);
      if (k) edge.quad(a, b, y, x); a = x; b = y;
    }
  }
  to.add(g).add(orient(edge)).add(orient(glint));
}
/** A drawn seam: thin dark ribbon lying on the shell. */
function seam(to: Geo, f: (t: number) => V3, seg: number, w: number, lift: number, col: V3 = INK) {
  to.add(tube((t) => { const p = project(upper, f(t), lift, 3); return p; }, { seg, sides: 4, up: (_t, p) => gradient(upper, p, 0.001), r: (t) => [w * (0.35 + 0.65 * Math.sin(Math.PI * clamp(t, 0.04, 0.96)) ** 0.5), 0.0003], color: () => col }));
}

export function buildShoe(): Shoe {
  const step = 0.0042, raw = surfaceNets(upper, axis(-0.054, 0.056, () => step), axis(0.02, 0.18, () => step), axis(-0.096, 0.202, () => step), 1.8, upper, 0.0008);
  // Open the top
  const cut = clip(raw, (p) => Math.max(p[1] - collar(p[2]), Math.min(p[2] - 0.012, p[1] - 0.128, 0.0285 - Math.abs(p[0])))), base = cut.geo;
  const white = new Geo().add(base), black = new Geo(), stitch = new Geo();
  for (const l of cut.loops) if (white.P(l[0])[1] > 0.1) skirt(white, l, (p, n) => [p[0] - n[0] * 0.007, p[1] - 0.05, p[2] - n[2] * 0.007], [0.12, 0.11, 0.13]);

  /* Panels, back to front */
  const counter = outline([[-0.12, 0.0], [-0.12, 0.096], [-0.075, 0.0955], [-0.058, 0.0895], [-0.047, 0.077], [-0.041, 0.06], [-0.034, 0.04], [-0.028, 0.01], [-0.05, -0.02]]);
  piece(base, (p) => counter(p[2], p[1]), 0.0015, black, [11, 10.6, 11.6]);
  const ankle = outline([[-0.13, 0.111], [-0.078, 0.1105], [-0.05, 0.106], [-0.02, 0.0955], [0.003, 0.089], [0.014, 0.0945], [0.026, 0.106], [0.05, 0.112], [0.09, 0.14], [0.09, 0.21], [-0.13, 0.21]]);
  piece(base, (p) => Math.max(ankle(p[2], p[1]), p[2] > 0.01 ? 0.026 - Math.abs(p[0]) : -1), 0.0016, black);
  // Padded band round the opening
  const band = curve([[-0.09, 0.131], [-0.045, 0.1275], [0.0, 0.13], [0.05, 0.142]]);
  piece(base, (p) => Math.max(band(p[2]) - p[1], p[2] > 0.01 ? 0.028 - Math.abs(p[0]) : -1), 0.0036, black, [1.12, 1.1, 1.14], 0.0013, 0.0014);
  const stay = outline([[0.026, 0.112], [0.038, 0.1055], [0.055, 0.0965], [0.068, 0.082], [0.0725, 0.064], [0.069, 0.046], [0.06, 0.018], [0.12, 0.0], [0.17, 0.02], [0.17, 0.15], [0.1, 0.2], [0.03, 0.2]]);
  // Our stripe: an even curved band from the heel to the lace panel, with a thin line running under it
  const mid = curve([[-0.095, 0.0955], [-0.06, 0.0865], [-0.02, 0.0725], [0.02, 0.0605], [0.075, 0.0505]]), inQuarter = (p: V3) => Math.max(0.012 - Math.abs(p[0]), 0.0015 - stay(p[2], p[1]));
  piece(base, (p) => Math.max(Math.abs(p[1] - mid(p[2])) - 0.0066, inQuarter(p)), 0.0028, black, K, 0.0011);
  for (const s of [-1, 1]) seam(black, (t) => { const z = lerp(-0.036, 0.058, t), y = mid(z) - 0.0122; return [midX(z) + s * halfW(z) * 0.98, y, z]; }, 30, 0.0013, 0.0009, K);
  // Toe guard
  const guard = curve([[0.085, 0.043], [0.12, 0.0435], [0.137, 0.0455], [0.155, 0.049], [0.172, 0.0525], [0.2, 0.0535]]);
  piece(base, (p) => Math.max(p[1] - guard(p[2]), 0.09 - p[2]), 0.0015, black);
  // Eyestay and forefoot overlay in one piece, open over the tongue and the toe box
  const slot = curve([[0.03, 0.0245], [0.06, 0.021], [0.1, 0.0175], [0.107, 0.0195], [0.115, 0.032], [0.122, 0.046], [0.129, 0.062]]);
  piece(base, (p) => Math.max(stay(p[2], p[1]), slot(p[2]) - Math.abs(p[0] - midX(p[2]))), 0.0026, black, K, 0.0013, 0.001);
  // Lace flap at the top of the collar
  const flap = outline([[0.0235, 0.108], [0.0145, 0.12], [0.012, 0.137], [0.016, 0.152], [0.028, 0.164], [0.05, 0.175], [0.08, 0.17], [0.08, 0.12], [0.045, 0.108]]);
  piece(base, (p) => Math.max(flap(p[2], p[1]), 0.0285 - Math.abs(p[0])), 0.0046, black, K, 0.0014, 0.0032);
  // Seams drawn on the leather
  for (const s of [-1, 1]) {
    seam(stitch, (t) => { const z = lerp(0.079, 0.104, t); return [s * lerp(0.041, 0.03, t), lerp(0.05, 0.071, t), z]; }, 14, 0.0007, 0.003);
    seam(stitch, (t) => [s * lerp(0.036, 0.044, t), lerp(0.104, 0.1155, Math.sin(t * Math.PI * 0.5)), lerp(-0.048, 0.02, t)], 18, 0.0006, 0.002);
  }
  seam(stitch, (t) => [0, lerp(0.04, 0.092, t), -0.09], 10, 0.0006, 0.0019);
  // Vent holes in the toe box
  for (const [x, z] of [[0, 0.139], [-0.0105, 0.1385], [0.0105, 0.1385], [-0.0055, 0.1445], [0.0055, 0.1445], [0, 0.15], [-0.011, 0.1495], [0.011, 0.1495], [-0.0055, 0.1555], [0.0055, 0.1555]]) {
    const p = project(upper, [x + midX(z), topY(z), z], 0.0003, 4), n = gradient(upper, p, 0.001);
    stitch.add(turned(lathe([[0.00125, 0], [0, 0.0001]], 8), n, p).tint(() => [0.7, 0.66, 0.72]));
  }
  // Rolled rim, from one lace flap round the heel to the other
  const rim = Array.from({ length: 25 }, (_, k): V3 => {
    const a = lerp(-0.76, 0.76, k / 24) * Math.PI, p: V3 = [Math.sin(a) * 0.0395, 0.15, -0.0165 - Math.cos(a) * 0.0565]; p[1] = collar(p[2]);
    const q = project(upper, p, -0.0022, 4); return [q[0], collar(q[2]) - 0.0012, q[2]];
  });
  black.add(tube(path(rim), { seg: 72, sides: 10, up: () => [0, 1, 0], caps: true, r: (t) => { const m = Math.sqrt(sstep(-0.004, 0.05, Math.min(t, 1 - t))); return [0.0056 * m, 0.0056 * m]; }, color: () => [1.12, 1.1, 1.14] }));

  /* Sole: one outline swept through a cup-sole profile */
  const foot: V3[] = [], K1 = 15;
  for (let k = 0; k <= K1; k++) { const z = lerp(-0.082, 0.184, k / K1); foot.push([midX(z) - halfW(z), 0, z]); }
  foot.push([midX(0.192) - 0.0105, 0, 0.1912], [midX(0.192) + 0.0085, 0, 0.1912]);
  for (let k = K1; k >= 0; k--) { const z = lerp(-0.082, 0.184, k / K1); foot.push([midX(z) + halfW(z), 0, z]); }
  foot.push([0.0125, 0, -0.0888], [-0.0125, 0, -0.0888]);
  const loopF = path(foot, true);
  const out = (t: number, o: number): V3 => {
    const q = ((t % 1) + 1) % 1, p = loopF(q), e = 0.004, a = loopF((q + e) % 1), b = loopF((q - e + 1) % 1), n = norm([-(a[2] - b[2]), 0, a[0] - b[0]]);
    return [p[0] + n[0] * o, 0, p[2] + n[2] * o];
  };
  // Heights along the foot: the lip dips at the arch, the tread lifts off the ground under the toes
  const lip = curve([[-0.09, 0.0365], [-0.03, 0.0345], [0.06, 0.0315], [0.13, 0.0325], [0.2, 0.0365]]);
  const tread = curve([[-0.09, 0.0058], [-0.06, 0.0045], [0.08, 0.0045], [0.13, 0.0065], [0.17, 0.0105], [0.2, 0.0145]]), floor = curve([[-0.09, 0.0016], [-0.07, 0], [0.12, 0], [0.16, 0.0022], [0.2, 0.0085]]);
  type Pt = [number, (z: number) => number];
  const ring = (prof: Pt[], NU: number, col?: V3) => grid(NU, prof.length - 1, (u, v) => {
    const [o, y] = prof[Math.round(v * (prof.length - 1))], p = out(1 - u, o); return [p[0], y(p[2]), p[2]];
  }, { wrapU: true, c: col ? () => col : undefined });
  const L = (d: number) => (z: number) => lip(z) - d, T = (d: number) => (z: number) => tread(z) + d, F = (d: number) => (z: number) => floor(z) + d;
  const side = (g: Geo) => { const i = Math.floor(g.count / 2), m = g.N(20); void i; const p = g.P(20), n0 = out(1 - 20 / 112, 0.01), q0 = out(1 - 20 / 112, 0); void p; if (dot(m, sub(n0, q0)) < 0) g.flip(); return g; };
  // Flat-sided: separate strips keep the top bevel, wall and tread crisp
  const rubber = side(ring([[-0.006, L(-0.0002)], [0.0022, L(0)], [0.0036, L(0.0006)]], 112)).add(side(ring([[0.0036, L(0.0006)], [0.0047, L(0.002)], [0.0056, (z) => (lip(z) + tread(z)) / 2], [0.0058, T(0)]], 112)));
  const sole = side(ring([[0.0058, T(0.0003)], [0.0062, T(-0.0004)], [0.0056, (z) => (tread(z) + floor(z)) / 2], [0.0028, F(0.0002)]], 112)).add(side(ring([[0.0028, F(0.0002)], [-0.01, F(0)], [-0.045, F(0.0002)]], 112)));
  // The stitched groove under the lip, and the seam where upper meets rubber
  const groove = (o: number, y: (z: number) => number, w: number, h: number) => { const f = (t: number): V3 => { const p = out(t % 1, o); return [p[0], y(p[2]), p[2]]; }; return tube(f, { seg: 112, sides: 4, closed: true, up: () => [0, 1, 0], r: () => [w, h], color: () => INK }); };
  stitch.add(groove(0.0048, L(0.0072), 0.0005, 0.00055)).add(groove(0.0004, L(-0.0008), 0.0018, 0.0009));

  /* Tongue: follows the instep, then stands up in front of the ankle */
  const spine = path([[0, 0.079, 0.111], [0, 0.0935, 0.096], [0, 0.11, 0.08], [0, 0.1265, 0.064], [0, 0.143, 0.0475], [0, 0.16, 0.0395], [0, 0.178, 0.0365], [0, 0.2, 0.0375]] as V3[]);
  const hw = curve([[0, 0.0145], [0.3, 0.0175], [0.55, 0.027], [0.72, 0.0325], [0.93, 0.0335], [1, 0.031]]), tongue = new Geo(), tn = (v: number) => norm(cross([1, 0, 0], norm(sub(spine(clamp(v + 0.03)), spine(clamp(v - 0.03))))));
  const TU = 16, TV = 40, face = (back: number) => {
    const g = grid(TU, TV, (u, v) => {
      const x = (u * 2 - 1), c = spine(v), n = tn(v), corner = 0.012 * Math.max(0, Math.abs(x) - 0.62) ** 2 * 6.9 * sstep(0.8, 1, v);
      const th = (0.0045 + 0.0012 * sstep(0.6, 0.8, v)) * Math.pow(Math.max(0, 1 - Math.abs(x) ** 5), 0.5) * Math.sqrt(sstep(1.012, 0.94, v)) + 0.0006;
      const w = x * hw(v), bow = -(w * w) * lerp(6, 15, sstep(0.35, 0.7, v));
      const p: V3 = [w, c[1] - corner, c[2]]; return mad(p, n, bow + 0.0025 + (back ? -th : th));
    }, { uv: (u, v) => [u, back ? 0.01 : v] });
    const i = 20 * (TU + 1) + TU / 2, m = g.N(i), n = tn(0.5); if (dot(m, n) < 0 !== !!back) g.flip();
    return g;
  };
  tongue.add(face(0)).add(face(1).tint(() => [0.3, 0.28, 0.32]));

  /* Laces */
  const lace = new Geo(), eye: V3[][] = [], up = (p: V3) => norm(mad(gradient(upper, p, 0.001), [0, 0.5, 1], 0.4));
  const drop = (x: number, z: number, h: number): V3 => { let y = 0.17; while (y > 0.05 && upper(x, y, z) > 0) y -= 0.0008; return project(upper, [x, y, z], h, 3); };
  for (let k = 0; k < 6; k++) { const z = lerp(0.1035, 0.043, k / 5), x = slot(z) + 0.0062; eye.push([-1, 1].map((s) => drop(s * x + midX(z), z, 0.0042))); }
  const ear = [-1, 1].map((s) => project(upper, [s * 0.0375, 0.147, 0.014], 0.0062, 4));
  const W = 0.0037, TH = 0.0014, LC: V3 = [1, 1, 1];
  const strap = (pts: V3[], seg = 16, w = W, u: (t: number, p: V3) => V3 = (_t, p) => up(p)) => lace.add(tube(path(pts), { seg, sides: 8, pow: 3.4, up: u, r: () => [w, TH], color: () => LC }));
  const eyelet = (p: V3, n: V3) => { black.add(turned(lathe([[0.0042, -0.0008], [0.004, 0.0006], [0.0029, 0.0009], [0.0022, 0.0]], 12), n, p).tint(() => [2.1, 2.0, 2.2])); };
  const across = (a: V3, b: V3, l: number): V3[] => { const q = (t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)], lift = (p: V3, h: number) => mad(p, up(p), h); return [a, lift(q(0.18), l * 0.62), lift(q(0.5), l), lift(q(0.82), l * 0.62), b]; };
  eye.forEach((e) => e.forEach((p) => eyelet(mad(p, gradient(upper, p, 0.001), -0.0014), gradient(upper, p, 0.001))));
  ear.forEach((p) => eyelet(mad(p, gradient(upper, p, 0.001), -0.0012), gradient(upper, p, 0.001)));
  strap(across(eye[0][0], eye[0][1], 0.0085));
  for (let k = 0; k < 5; k++) { strap(across(eye[k][0], eye[k + 1][1], 0.0088)); strap(across(eye[k][1], eye[k + 1][0], 0.0116)); }
  // Knot, two loops and two loose ends
  const kn: V3 = [0, 0.1525, 0.066], fw = (_t: number, p: V3) => norm([p[0] * 8, 0.25, 1]);
  for (const s of [0, 1]) { const e = ear[s], d = s ? 1 : -1; strap([e, [d * 0.0375, 0.148, 0.041], [d * 0.023, 0.15, 0.0605], [d * 0.004, 0.152, 0.0675]], 16, W, (_t, p) => norm([p[0] * 26, 0.2, 1])); strap([eye[5][s], [d * 0.013, 0.1455, 0.062], [d * 0.002, 0.151, 0.065]], 10, W, fw); }
  for (const d of [-1, 1]) {
    const o = d > 0 ? 0 : 0.004, fl = (_t: number, p: V3) => norm([p[0] * 10, 0.5, 1]);
    strap([kn, [d * 0.012, 0.1565, 0.0715], [d * 0.0255, 0.1525 - o, 0.0715], [d * 0.0335, 0.14 - o, 0.0745], [d * 0.0335, 0.1265 - o, 0.0785], [d * 0.0275, 0.1285 - o, 0.0795], [d * 0.0165, 0.1415, 0.0765], kn], 40, 0.0029, fl);
    strap([kn, [d * 0.006, 0.143, 0.0765], [d * 0.0095, 0.1275, 0.0875], [d * 0.0125 + 0.003, 0.112 + o, 0.099]], 18, 0.0028, fw);
  }
  lace.add(tube(path([[-0.0062, 0.1535, 0.0675], [0, 0.1525, 0.0715], [0.0062, 0.1515, 0.0675]]), { seg: 10, sides: 10, up: () => [0, 1, 0], caps: true, r: (t) => { const m = Math.sin(Math.PI * clamp(t, 0.05, 0.95)) ** 0.5; return [0.0052 * m, 0.0064 * m]; } }));

  /* Sock between cuff and collar */
  const sock = grid(28, 10, (u, v) => { const a = u * Math.PI * 2, y = lerp(0.245, 0.125, v); return [Math.sin(-a) * 0.033, y, -0.0185 + Math.cos(-a) * 0.0445]; }, { wrapU: true });
  if (sock.N(100)[0] * sock.P(100)[0] < 0) sock.flip();
  return { white, black, rubber, sole, lace, stitch, tongue, sock };
}
/** Stand a lathed piece on point p along normal n. */
const turned = (g: Geo, n: V3, p: V3) => g.xf(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...n)))).map((q) => [q[0] + p[0], q[1] + p[1], q[2] + p[2]]);

/** Place a shoe-space mesh on the character's foot, undoing the leg stretch above the ankle. */
export function placeShoe(g: Geo, side: number): Geo {
  const f = J.foot(1), a = 0.12, c = Math.cos(a), s = Math.sin(a), k = 1.178;
  for (let i = 0; i < g.count; i++) {
    const p = g.P(i), n = g.N(i); p[1] += 0.11 * Math.max(0, p[1] - 0.085); // the ankle stands a little taller in the art
    const hi = p[1] > f[1];
    g.setP(i, [f[0] + p[0] * c + (p[2] + 0.018) * s, hi ? f[1] + (p[1] - f[1]) / k : p[1], f[2] + (p[2] + 0.018) * c - p[0] * s]);
    g.setN(i, norm([n[0] * c + n[2] * s, n[1] * (hi ? k : 1), n[2] * c - n[0] * s]));
  }
  return side < 0 ? g.mirror() : g;
}
