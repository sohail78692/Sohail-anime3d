import { Geo, ellipsoid, gradient, orient, project, roundCone, surfaceNets, grid } from '../../core/geo';
import { V3, add, axis, cross, dot, gauss, mad, mul, norm, path, sstep, sub, smax, smin, dist } from '../../core/math';
import { FINGERS, HAND, handFrame } from '../spec';

/** Finger joints in hand-local (a, b, c) space, matching spec.fingerJoints. */
export const localJoints = FINGERS.map((f) => {
  let p = f.root, d = norm(f.dir); const o: V3[] = [p];
  f.len.forEach((l, k) => { p = mad(p, d, l); o.push(p); d = f.name === 'Thumb' ? norm([d[0] + 0.12, d[1] - 0.1, d[2] - 0.02]) : norm([d[0], d[1], d[2] - 0.05 * (k + 1)]); });
  return o;
});

/** Finger segment with a slightly squared section, so the back, sides and pad read as planes. */
const boxCone = (p: V3, a: V3, b: V3, r1: number, r2: number, side: V3) => {
  const ba = sub(b, a), l2 = dot(ba, ba), pa = sub(p, a), t0 = dot(pa, ba) / l2, t = Math.min(1, Math.max(0, t0)), q = mad(pa, ba, -t), up = cross(norm(ba), side);
  const r = r1 + (r2 - r1) * t, x = Math.abs(dot(q, side)), y = Math.abs(dot(q, up)), z = Math.abs(dot(q, norm(ba))), n = 2.7;
  return Math.pow(x ** n + y ** n + z ** n, 1 / n) - r;
};
const SIDES = localJoints.map((j, k) => { const d = norm(sub(j[3], j[0])), u: V3 = k ? [0, 0, 1] : norm([-0.35, 0.35, 0.95]); return norm(cross(u, d)); });
const fingerF = (p: V3, k: number) => {
  const j = localJoints[k], r = FINGERS[k].r, S = SIDES[k];
  // Far from this finger a loose bound is enough
  const far = roundCone(p, j[0], j[3], r[0], r[0]) - 0.009;
  if (far > 0.016) return far;
  let f = 1;
  for (let s = 0; s < 3; s++) {
    const end = s === 2 ? mad(j[3], norm(sub(j[3], j[2])), -r[3]) : j[s + 1];
    const c = boxCone(p, j[s], end, r[s] * 0.97, r[s + 1] * 0.97, S); f = s ? smin(f, c, 0.003) : c;
  }
  // Knuckles swell, the phalanges between them stay slim
  const dorsal = sstep(-0.004, 0.006, k ? p[2] - j[1][2] : 0.006);
  f -= (0.0012 * gauss(dist(p, j[1]), 0.0095) + 0.0008 * gauss(dist(p, j[2]), 0.0075)) * (0.4 + 0.6 * dorsal);
  return f;
};
export const nearestFinger = (p: V3) => {
  let b = 0, m = 9;
  for (let k = 0; k < 5; k++) { const d = fingerF(p, k); if (d < m) { m = d; b = k; } }
  return [b, m] as [number, number];
};

const ROOTS = FINGERS.map((f) => mul(f.root, 1 / HAND));
const palmF = (p: V3) => palm1(mul(p, 1 / HAND)) * HAND;
function palm1(p: V3) {
  let f = 1;
  // Forearm into wrist: flattened
  const q: V3 = [p[0], p[1] * 0.86, p[2] * 1.22];
  f = roundCone(q, [-0.17, 0, 0], [-0.045, 0, 0], 0.0305, 0.0238);
  f = smin(f, roundCone(q, [-0.05, 0, 0], [0.012, 0, 0], 0.0245, 0.0235), 0.02);
  for (let k = 1; k < 5; k++) {
    const r = ROOTS[k], w: V3 = [0.012, (3 - k - 0.6) * 0.0095, 0.001];
    f = smin(f, roundCone(p, w, r, 0.0135, 0.0112), 0.014);
  }
  f = smin(f, ellipsoid(p, [0.046, 0.0235, -0.012], [0.034, 0.0165, 0.0145]), 0.014); // thenar
  f = smin(f, ellipsoid(p, [0.044, -0.024, -0.0085], [0.036, 0.0145, 0.0135]), 0.014); // hypothenar
  for (let k = 1; k < 5; k++) { const r = ROOTS[k]; f = smin(f, ellipsoid(p, [r[0] - 0.002, r[1], r[2] + 0.0065], [0.008, 0.0065, 0.006]), 0.008); } // knuckles
  f = smin(f, ellipsoid(p, [-0.012, -0.02, 0.009], [0.009, 0.0075, 0.007]), 0.012); // ulna head
  // A flat plane across the back
  f = smax(f, p[2] - 0.0132 - 0.0016 * sstep(0.02, 0.09, p[0]) + 0.10 * Math.max(0, Math.abs(p[1] + 0.001) - 0.02), 0.006);
  return f;
}
export const handField = (x: number, y: number, z: number) => {
  const p: V3 = [x, y, z];
  let f = palmF(p);
  if (x > 0.005) { const t = smin(f, fingerF(p, 0), 0.014); let g = 1; if (x > 0.06) for (let k = 1; k < 5; k++) g = Math.min(g, fingerF(p, k)); f = smin(t, g, 0.0045); }
  return f;
};

let sculpted: { g: Geo; nails: Geo } | undefined;
/** The hand in its own frame. Both sides place the same sculpt, so it is only meshed once. */
function sculptHand() {
  if (sculpted) return sculpted;
  const as = axis(-0.16, 0.22, (a) => (a < -0.02 ? 0.0078 : a < 0.075 ? 0.0034 : 0.0027)), bs = axis(-0.063, 0.097, () => 0.0027), cs = axis(-0.056, 0.043, () => 0.0028);
  const g = surfaceNets(handField, as, bs, cs, 1.6, handField, 0.0004);
  g.tint((p, n) => {
    // Drawn separation: the flanks where two fingers meet darken to a line; palms and tips are a little warmer
    let line = 0, shade = 0; const [k, d] = p[0] > 0.075 ? nearestFinger(p) : [0, 1];
    if (k && d < 0.004) {
      const j = localJoints[k], s = SIDES[k], q = p[0] > j[2][0] ? 2 : p[0] > j[1][0] ? 1 : 0, u = norm(sub(j[q + 1], j[q])), t = dot(sub(p, j[q]), u), lat = dot(sub(p, mad(j[q], u, t)), s) / FINGERS[k].r[q];
      const mate = lat * s[1] > 0 ? k > 1 : k < 4; // a neighbour on that side
      if (mate) line = sstep(0.62, 0.92, Math.abs(lat)) * sstep(0.088, 0.102, p[0]) * sstep(0.004, 0.0015, d);
    }
    // Drawn shadow, as in the art: the folded finger joints, the little-finger side of each finger, the wedge behind the thumb
    if (k) {
      const j = localJoints[k], u = norm(sub(j[1], j[0])), t = dot(sub(p, j[0]), u), lat = dot(sub(p, mad(j[0], u, t)), SIDES[k]) * Math.sign(SIDES[k][1]) / FINGERS[k].r[0];
      shade = Math.max(sstep(0.004, 0.009, dot(sub(p, j[1]), u)), sstep(-0.25, -0.5, lat) * sstep(0.1, 0.112, p[0]));
    }
    shade = Math.max(shade, sstep(0.0215, 0.0245, p[1] + 0.12 * Math.max(0, p[0] - 0.05)) * sstep(0.03, 0.045, p[0]) * sstep(0.006, 0.001, p[2]), sstep(-0.35, -0.6, n[2]));
    const w = 1 - line;
    return [(1 - 0.27 * shade) * (0.38 + 0.62 * w), (1 - 0.43 * shade) * (0.24 + 0.76 * w), (1 - 0.44 * shade) * (0.24 + 0.76 * w)];
  });
  // Pen strokes on the back of the hand: between the tendons, the wrist fold and the web of the thumb
  const stroke = (pts: V3[], w: number) => {
    const P = path(pts.map((p) => mul(p, HAND))), N = 16, m = new Geo(), hf = (x: number, y: number, z: number) => handField(x, y, z);
    const at = (t: number) => project(hf, P(t), 0.00035, 4);
    for (let q = 0; q <= N; q++) {
      const t = q / N, c = at(t), T = norm(sub(at(Math.min(1, t + 0.02)), at(Math.max(0, t - 0.02)))), n = gradient(hf, c, 0.0012), s = cross(n, T), h = w * Math.sin(Math.PI * (0.12 + 0.88 * t) ** 0.8) ** 0.7 + 0.00005;
      m.v(mad(c, s, -h), n, 0, 0, [0.5, 0.3, 0.27]); m.v(mad(c, s, h), n, 0, 0, [0.5, 0.3, 0.27]); if (q) m.quad(q * 2 - 2, q * 2 - 1, q * 2 + 1, q * 2);
    }
    g.add(orient(m));
  };
  for (const k of [1, 2, 3]) { const a = ROOTS[k], b = ROOTS[k + 1], y = (a[1] + b[1]) / 2, L = [0, 0.036, 0.05, 0.042][k]; stroke([[a[0] + 0.004, y, 0.012], [a[0] - 0.012, y * 0.95, 0.014], [a[0] - L, y * 0.82, 0.015]], 0.0007); }
  stroke([[0.004, 0.022, 0.006], [0.012, 0.0215, 0.009], [0.022, 0.0245, 0.0085]], 0.0005);
  stroke([[-0.004, -0.0215, 0.006], [0.008, -0.0225, 0.0085], [0.018, -0.021, 0.0095]], 0.0005);
  const nails = new Geo();
  localJoints.forEach((j, k) => {
    const tip = j[3], d = norm(sub(j[3], j[2])), up0: V3 = k ? [0, 0, 1] : norm([-0.35, 0.35, 0.95]);
    const up = norm(mad(up0, d, -dot(up0, d))), s = cross(d, up), r = FINGERS[k].r[3], L = r * 1.75, W = r * 0.82;
    const c = mad(tip, d, -r * 1.25);
    const n = grid(8, 8, (u, v) => {
      const x = u * 2 - 1, y = v * 2 - 1, round = Math.sqrt(1 - 0.55 * Math.max(0, Math.abs(y) - 0.35) ** 2);
      const q = mad(mad(c, d, y * L * 0.62), s, x * W * round);
      // Drop onto the surface, then lift a hair
      let h = 0.02; while (h > -0.01 && handField(q[0] + up[0] * h, q[1] + up[1] * h, q[2] + up[2] * h) > 0) h -= 0.0003;
      return mad(q, up, h + 0.00055 - 0.0008 * Math.max(Math.abs(x), Math.abs(y)) ** 6);
    });
    if (dot(n.N(40), up) < 0) n.flip();
    n.tint(() => [1.06, 0.93, 0.92]);
    nails.add(n);
  });
  return (sculpted = { g, nails });
}

/** Hand and forearm. `local` keeps hand-space positions for skinning. */
export function buildHand(side: number) {
  const base = sculptHand(), g = base.g.clone(), nails = base.nails.clone(), F = handFrame(side);
  const local = g.clone();
  const M = (h: V3): V3 => add(mul(F.d, h[0]), add(mul(F.b, h[1]), mul(F.c, h[2])));
  const nl = nails.clone();
  for (const m of [g, nails]) {
    for (let i = 0; i < m.count; i++) { m.setP(i, add(F.o, M(m.P(i)))); m.setN(i, M(m.N(i))); }
    // The (d, b, c) frame is left-handed on one side
    if (dot(cross(F.d, F.b), F.c) < 0) for (let k = 0; k < m.i.length; k += 3) { const t = m.i[k]; m.i[k] = m.i[k + 1]; m.i[k + 1] = t; }
  }
  for (let i = 0; i < g.count; i++) { g.uv[i * 2] = g.uv[i * 2 + 1] = 0.002; }
  for (let i = 0; i < nails.count; i++) { nails.uv[i * 2] = nails.uv[i * 2 + 1] = 0.002; }
  return { geo: g.add(nails), local: local.add(nl) };
}
