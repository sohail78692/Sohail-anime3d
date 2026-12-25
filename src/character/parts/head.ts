
import { Geo, Field, clip, grid, project, skirt, surfaceNets } from '../../core/geo';
import { V3, axis, clamp, curve, gauss, lerp, norm, path, sstep } from '../../core/math';
import { CHIN, H, headToWorld } from '../spec';
import { EYE, blinkY, eyeOpening, eyeX, faceZ, jawLine, lidBot, lidTop, mouthY, skinField } from './headField';
import { earUV, faceUV } from './faceMap';

export interface Morphed { geo: Geo; closed: Geo }
const toHead = (p: V3): V3 => [(p[0] - CHIN[0]) / H, (p[1] - CHIN[1]) / H, (p[2] - CHIN[2]) / H];

/* ---------- Eyeball placement, shared by sockets, eyes and the eye bones ---------- */
export const EYE_RADIUS = 0.21;
const YAW = 0.5;
/** Eyeball centre in head units for the character's left eye. */
export const eyeCentre: V3 = (() => {
  const mx = lerp(EYE.in, EYE.out, 0.5), cx = mx - EYE_RADIUS * Math.sin(YAW), cy = 0.487;
  let cz = 9;
  for (let k = 0; k <= 40; k++) {
    const u = -1 + (2 * k) / 40, x = eyeX(u);
    for (const y of [lidTop(u), lidBot(u)]) {
      const s = EYE_RADIUS ** 2 - (x - cx) ** 2 - (y - cy) ** 2;
      cz = Math.min(cz, faceZ(x, y) - 0.0045 - Math.sqrt(Math.max(0, s)));
    }
  }
  return [cx, cy, cz];
})();
export const eyeYaw = YAW;
const ballZ = (ax: number, y: number) => {
  const s = EYE_RADIUS ** 2 - (ax - eyeCentre[0]) ** 2 - (y - eyeCentre[1]) ** 2;
  return s > 0 ? eyeCentre[2] + Math.sqrt(s) : -1;
};

/** Skin mesh: head, neck and the part of the chest visible in the neckline. */
export function buildHead(): Morphed {
  const f: Field = (x, y, z) => skinField(x, y, z, 1);
  const Y = (t: number) => CHIN[1] + t * H;
  // Planes straddle x = 0 so that a column of vertices runs exactly down the ridge of the nose.
  const half = axis(0.0013, 0.2, (x) => (x < 0.058 ? 0.0026 : x < 0.085 ? 0.0042 : 0.0092));
  const xs = [...half.map((v) => -v).reverse(), ...half];
  const ys = axis(1.3, Y(1.04), (y) => (y < Y(-0.12) ? 0.0062 : y < Y(0.03) ? 0.0036 : y < Y(0.38) ? 0.0024 : y < Y(0.56) ? 0.0022 : y < Y(0.66) ? 0.0036 : 0.0085));
  const zs = axis(-0.15, 0.17, (z) => (z < -0.02 ? 0.0095 : z < 0.045 ? 0.0055 : 0.0029));
  const g = surfaceNets(f, xs, ys, zs, 2.8);
  // Settle the face on its exact surface; the nose and mouth are a height field, so they keep clean columns.
  g.map((p) => {
    const h = toHead(p);
    if (h[2] < 0.17 || h[1] < 0.02) return p;
    if (h[2] > 0.3 && Math.abs(h[0]) < 0.12 && h[1] > 0.08 && h[1] < 0.62) { const x = Math.abs(h[0]) < 0.004 ? 0 : h[0]; return headToWorld([x, h[1], faceZ(x, h[1], 1)]); }
    return project(f, p, 0, 2);
  });
  // Cut the eye openings on their exact curves.
  const cut = clip(g, (p) => {
    const h = toHead(p);
    return h[2] > 0.1 ? -eyeOpening(h[0], h[1]) : -0.05;
  });
  const m = cut.geo;
  const rim = m.count;
  for (const l of cut.loops) skirt(m, l, (p) => {
    const h = toHead(p), s = Math.sign(h[0]), c: V3 = [eyeCentre[0] * s, eyeCentre[1], eyeCentre[2]];
    // Lid thickness: run back and slightly outward onto the eyeball.
    const out = norm([h[0] - lerp(EYE.in, EYE.out, 0.5) * s, (h[1] - c[1]) * 2, 0]);
    const x = h[0] + out[0] * 0.004, y = h[1] + out[1] * 0.004;
    return headToWorld([x, y, Math.min(ballZ(Math.abs(x), y), h[2]) - 0.012]);
  }, [1, 1, 1]);
  // Inside of the lids: dark under the upper lash line, eye-white below, so no raw skin shows at the corners.
  for (let i = rim; i < m.count; i++) { const h = toHead(m.P(i)); m.c.splice(i * 3, 3, ...(h[1] > lerp(0.468, 0.5, (Math.abs(h[0]) - EYE.in) / (EYE.out - EYE.in)) ? [0.02, 0.02, 0.025] : [0.78, 1.1, 1.42])); m.uv[i * 2] = m.uv[i * 2 + 1] = 0.002; }
  for (let i = 0; i < rim; i++) {
    const h = toHead(m.P(i)), [u, v] = faceUV(h[0], h[1], h[2]);
    m.uv[i * 2] = u; m.uv[i * 2 + 1] = v;
    // Cel shading reads a smooth egg instead of the sculpt, so nose, lips and sockets never cast ugly tones.
    const w = sstep(0.0, 0.05, h[1] - jawLine(h[2])) * sstep(-0.02, 0.1, h[2]);
    if (w > 0) {
      const e = norm([h[0] / 0.4 ** 2, (h[1] - 0.4) / 0.72 ** 2, (h[2] + 0.1) / 0.45 ** 2]), n = m.N(i);
      m.setN(i, norm([lerp(n[0], e[0], w), lerp(n[1], e[1], w), lerp(n[2], e[2], w)]));
    }
  }
  // Deep tone in the pocket between chin and throat.
  m.tint((p, _n, i) => {
    const h = toHead(p), k = 1 - 0.25 * gauss(h[1] - 0.03, 0.09) * gauss(h[2] - 0.17, 0.09) * sstep(0.02, -0.02, h[1] - jawLine(h[2])) * sstep(0.2, 0.08, Math.abs(h[0]));
    return [m.c[i * 3] * k, m.c[i * 3 + 1] * k, m.c[i * 3 + 2] * k];
  });
  const closed = m.clone();
  closed.map((p) => {
    const h = toHead(p);
    if (h[2] < 0.08 || h[1] < 0.35 || h[1] > 0.68 || Math.abs(h[0]) > 0.27) return p;
    return closeLid(h, p);
  });
  return { geo: m, closed };
}
function closeLid(h: V3, p: V3): V3 {
  const y = blinkY(h[0], h[1], 1), moved = Math.abs(y - h[1]);
  if (moved < 1e-5) return p;
  const z = Math.max(ballZ(Math.abs(h[0]), y) + 0.006, lerp(h[2], faceZ(h[0], y), clamp(moved * 40)));
  return headToWorld([h[0], y, lerp(h[2], z, clamp(moved * 60))]);
}

/** Ribbon lying on the face: x(t), centre y(t), half thickness(t), proud height. */
function ribbon(n: number, m: number, xy: (t: number) => [number, number], th: (t: number) => number, proud: (t: number, s: number) => number, blink = 0, dir: (t: number) => [number, number] = () => [0, 1]) {
  return grid(n, m, (t, s) => {
    const [x, y] = xy(t), w = th(t) * (s * 2 - 1), d = dir(t);
    const X = x + d[0] * w, Y0 = y + d[1] * w;
    const Y = blink ? blinkY(X, Y0, blink) : Y0;
    let z = faceZ(X, Y);
    z = Math.max(z, ballZ(Math.abs(X), Y) + (blink ? 0.006 : -1));
    return headToWorld([X, Y, z + proud(t, s)]);
  });
}

/** Upper lash line with its wing, and the lower lash line. The lid crease is painted. */
export function buildLashes(): Morphed {
  const make = (blink: number) => {
    const g = new Geo(), END = 1.24;
    const top = (u: number): [number, number] => {
      const c = Math.min(u, 1), over = Math.max(0, u - 1);
      return [eyeX(c) + over * 0.075, lidTop(c) + over * 0.06 + 0.13 * over * over];
    };
    // Solid upper line: tapered at the tear duct, heaviest over the outer third, ending in a sharp flick.
    const w = curve([[-1.06, 0.0008], [-0.85, 0.0058], [-0.3, 0.0082], [0.3, 0.0098], [0.75, 0.0105], [1.0, 0.0085], [END, 0.0004]]);
    g.add(ribbon(56, 4, (t) => {
      const u = lerp(-1.06, END, t), [x, y] = top(Math.max(u, -1)), d = Math.min(0, u + 1) * 0.1;
      return [x + d, y + w(u) * 0.75 + d * 0.9];
    }, (t) => w(lerp(-1.06, END, t)), (t, s) => 0.003 + 0.006 * Math.sin(s * Math.PI) + 0.004 * (1 - s) * sstep(0.1, 0.5, t), blink));
    // Two short lashes above the wing
    for (const [u, l, a] of [[0.72, 0.019, 0.95], [0.9, 0.021, 0.66]]) {
      const [x, y] = top(u);
      g.add(ribbon(6, 2, (t) => [x + Math.cos(a) * l * t, y + 0.006 + Math.sin(a) * l * t], (t) => 0.0042 * (1 - t) + 0.0002, (t) => 0.006 + 0.008 * t, blink, () => [-Math.sin(a), Math.cos(a)]));
    }
    // Lower line, outer half only
    g.add(ribbon(26, 2, (t) => { const u = lerp(0.05, 1.0, t); return [eyeX(u), lidBot(u) - 0.0018]; }, (t) => 0.0026 * sstep(0, 0.6, t) + 0.0002, () => 0.0028, blink));
    return g.add(g.clone().mirror());
  };
  return { geo: make(0), closed: make(1) };
}

/** Straight, heavy brows: blunt at the nose, rising to a late peak, then a sharp tail. */
export function buildBrows(): Geo {
  const g = new Geo(), X0 = 0.05, X1 = 0.268;
  const lo = curve([[X0, 0.527], [0.104, 0.546], [0.164, 0.57], [0.208, 0.59], [0.238, 0.594], [X1, 0.586]]);
  const hi = curve([[X0, 0.568], [0.099, 0.585], [0.159, 0.609], [0.2, 0.63], [0.236, 0.617], [X1, 0.5875]]);
  g.add(ribbon(48, 5, (t) => { const x = lerp(X0, X1, t); return [x, (lo(x) + hi(x)) / 2]; }, (t) => { const x = lerp(X0, X1, t); return Math.max(0.0002, (hi(x) - lo(x)) / 2 * sstep(-0.03, 0.03, t)); },
    (_t, s) => 0.0012 + 0.005 * Math.sqrt(Math.max(0, Math.sin(s * Math.PI)))));
  // One loose stroke beside the inner end
  g.add(ribbon(8, 2, (t) => [0.0425 + 0.004 * Math.sin(t * 3), lerp(0.536, 0.562, t)], (t) => 0.0018 * Math.sin(Math.PI * clamp(t * 0.96 + 0.02)), () => 0.0022, 0, () => [1, 0]));
  return g.add(g.clone().mirror());
}

/** Fine line between the lips, heavier at the corners, with the hint of a smirk. */
export function buildMouthLine(): Geo {
  const A = -0.107, B = 0.1, w = curve([[0, 0.0008], [0.045, 0.0052], [0.2, 0.0034], [0.5, 0.0034], [0.8, 0.0034], [0.95, 0.0056], [1, 0.0008]]);
  return ribbon(48, 2, (t) => { const x = lerp(A, B, t); return [x, mouthY(x) - 0.0016 * gauss(x, 0.016)]; }, w, () => 0.0022);
}

/** Eyeball centred at its bone; +z faces the iris. Returned in metres, for the left eye. */
export function buildEyeball(): Geo {
  const R = EYE_RADIUS * H, g = new Geo();
  const N = 40, M = 26, amax = 0.8;
  for (let j = 0; j <= M; j++) {
    const a = (j / M) * amax;
    for (let i = 0; i <= N; i++) {
      const w = (i / N) * Math.PI * 2, s = Math.sin(a), d: V3 = [Math.cos(w) * s, Math.sin(w) * s, Math.cos(a)];
      const k = a / amax * 0.5;
      g.v([d[0] * R, d[1] * R, d[2] * R], d, 0.5 + Math.cos(w) * k, 0.5 + Math.sin(w) * k);
    }
  }
  const W = N + 1;
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * W + i; g.quad(a, a + W, a + W + 1, a + 1); }
  return g;
}
/** Catch-lights: small raised lenses in front of the iris. */
export function buildEyeLights(): Geo {
  const R = EYE_RADIUS * H * 1.012, g = new Geo();
  const spot = (x: number, y: number, rx: number, ry: number) => {
    const at = (u: number, v: number): V3 => { const l = Math.sqrt(1 - u * u - v * v); return [u * R, v * R, l * R]; };
    const c = g.v(at(x, y), [0, 0, 1]), ids: number[] = [];
    for (let i = 0; i <= 18; i++) { const w = (i / 18) * Math.PI * 2; ids.push(g.v(at(x + Math.cos(w) * rx, y + Math.sin(w) * ry), [0, 0, 1])); }
    for (let i = 0; i < 18; i++) g.tri(c, ids[i], ids[i + 1]);
  };
  spot(-0.024, 0.062, 0.026, 0.034);
  spot(0.066, -0.014, 0.016, 0.02);
  return g;
}

/* ---------- Ear ---------- */
/** Local plane of the ear: a runs back, b runs up, h stands away from the head. The folds are painted (see faceTex). */
export function buildEars(): Geo {
  const N = 20, M = 52, RA = 0.092, RB = 0.131;
  const outline = (w: number): [number, number] => {
    // Angle 0 = back, 90deg = top: broad rounded top, tapering to a small lobe that meets the jaw.
    const c = Math.cos(w), s = Math.sin(w), low = clamp(-s);
    return [c * RA * (1 - 0.34 * low * low * (c > 0 ? 1.15 : 0.35)) - 0.012 * low * low, s * RB];
  };
  const relief = (w: number, e: number) => {
    const x = Math.cos(w) * e, y = Math.sin(w) * e, front = sstep(-0.2, -0.8, x);
    let h = 0.016 + 0.014 * gauss(e - 0.86, 0.13) * (1 - 0.8 * front);
    h -= 0.03 * gauss(Math.hypot((x + 0.1) / 0.42, (y + 0.1) / 0.4), 0.9); // concha
    h += 0.018 * gauss(Math.hypot((x + 0.72) / 0.2, (y + 0.1) / 0.2), 1); // tragus
    return h * sstep(1.02, 0.9, e) + 0.004;
  };
  const g = new Geo(), tilt = 0.62;
  const place = (a: number, b: number, h: number): V3 => {
    const a2 = a * Math.cos(0.17) + b * Math.sin(0.17) * 0.6, b2 = b * Math.cos(0.17) - a * Math.sin(0.17) * 0.4, s = a2 + 0.074;
    return headToWorld([0.268 + s * Math.sin(tilt) + h * Math.cos(tilt) + b2 * 0.1, 0.411 + b2, -0.018 - s * Math.cos(tilt) + h * Math.sin(tilt)]);
  };
  for (let j = 0; j <= N; j++) for (let i = 0; i <= M; i++) {
    const w = (i / M) * Math.PI * 2, e = Math.pow(j / N, 0.8), [a, b] = outline(i === M ? 0 : w), [u, v] = earUV((a * e) / RA, (b * e) / RB);
    // Drawn edge along the back and round the lobe
    const k = j === N && Math.cos(w) > -0.75 - 0.6 * clamp(-Math.sin(w)) ? 0.12 : 1;
    g.v(place(a * e, b * e, relief(w, e)), [1, 0, 0], u, v, k < 1 ? [0.1, 0.06, 0.06] : [1, 1, 1]);
  }
  const W = M + 1, base = g.count;
  for (let j = 0; j <= 8; j++) for (let i = 0; i <= M; i++) {
    const w = (i / M) * Math.PI * 2, e = lerp(1, 0.35, (j / 8) ** 1.3), [a, b] = outline(i === M ? 0 : w);
    g.v(place(a * e, b * e, 0.004 - 0.05 * Math.sin((j / 8) * Math.PI * 0.5)), [-1, 0, 0], 0.002, 0.002, [0.86, 0.7, 0.68]);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < M; i++) { const a = j * W + i; g.quad(a, a + 1, a + W + 1, a + W); }
  for (let j = 0; j < 8; j++) for (let i = 0; i < M; i++) { const a = base + j * W + i; g.quad(a, a + 1, a + W + 1, a + W); }
  g.smooth(1e-5);
  // Outward side must face +x
  let s = 0; for (let i = 0; i < W * N; i++) s += g.n[i * 3];
  if (s < 0) g.flip();
  // Flat, forward-leaning normals keep the painted ear evenly lit.
  for (let i = 0; i < base; i++) { const n = g.N(i), k = sstep(0.4, 1, Math.floor(i / W) / N); g.setN(i, norm([lerp(0.72, n[0], k * 0.4), lerp(0.2, n[1], k * 0.4), lerp(0.62, n[2], k * 0.4)])); }
  return g.add(g.clone().mirror());
}
