import { V3, clamp, curve, gauss, gauss2, smax, smin, sstep, lerp } from '../../core/math';
import { ellipsoid, roundCone } from '../../core/geo';
import { CHIN, H, J, armDir } from '../spec';
import { mad } from '../../core/math';

/* ---------- Skull and jaw (units of head height, chin at y = 0, +z forward) ---------- */
// The jaw tapers in two clean planes: corner to chin, then a small firm chin.
const halfWidth = curve([[-0.12, 0.07], [0, 0.106], [0.05, 0.139], [0.1, 0.171], [0.16, 0.206], [0.22, 0.237], [0.3, 0.266], [0.4, 0.284], [0.5, 0.298], [0.6, 0.306], [0.72, 0.312], [1.2, 0.312]]);
const front = curve([[-0.12, 0.35], [0, 0.398], [0.06, 0.412], [0.13, 0.402], [0.2, 0.418], [0.3, 0.413], [0.4, 0.4], [0.5, 0.399], [0.6, 0.402], [0.72, 0.392], [1.2, 0.36]]);
const back = curve([[-0.12, 0.2], [0.2, 0.3], [0.4, 0.4], [0.55, 0.45], [0.7, 0.46], [1.2, 0.44]]);
/** Height of the jaw edge at depth z. */
export const jawLine = (z: number) => 0.004 + Math.max(0, 0.34 - z) * 0.47;

const skullBase = (x: number, y: number, z: number) => {
  const w = halfWidth(y), d = z > 0 ? front(y) : back(y), n = z > 0 ? lerp(1.85, 2.4, sstep(0.18, 0.46, y)) : 2.15; // rounder round the mouth, flatter across the eyes
  const q = Math.pow(Math.pow(Math.abs(x) / w, n) + Math.pow(Math.abs(z) / d, n), 1 / n);
  let f = (q - 1) * Math.min(w, d);
  f = smax(f, ellipsoid([x, Math.max(y, 0.585), z], [0, 0.585, -0.02], [0.352, 0.415, 0.47]), 0.08);
  return smax(f, (jawLine(z) - y) * 0.9, 0.03);
};

/* ---------- Facial relief: forward displacement as a function of (x, y) ---------- */
// Only what the silhouette needs. Shading uses a smooth proxy (see buildHead) and the features are painted.
const noseH = curve([[0.27, 0], [0.292, 0.008], [0.305, 0.038], [0.318, 0.072], [0.331, 0.102], [0.343, 0.11], [0.36, 0.103], [0.385, 0.087], [0.43, 0.053], [0.47, 0.028], [0.51, 0.013], [0.56, 0.004], [0.62, 0]]);
const noseW = curve([[0.27, 0.034], [0.31, 0.037], [0.345, 0.031], [0.39, 0.0235], [0.45, 0.02], [0.51, 0.024], [0.6, 0.05]]);
/** Lip line, traced from the art: level, with the far corner lifted into a smirk. */
export const mouthY = curve([[-0.107, 0.2105], [-0.06, 0.211], [-0.015, 0.2145], [0.027, 0.2155], [0.06, 0.215], [0.1, 0.219]]);

export function relief(x: number, y: number, detail = 1) {
  const a = Math.abs(x);
  let b = noseH(y) * Math.exp(-Math.pow(a / noseW(y), 1.7) * 1.3);
  b += 0.014 * gauss2(a - 0.035, y - 0.318, 0.015, 0.016); // wings
  // Shallow sockets beside the bridge, lids bulging over the eyeball.
  b -= 0.028 * gauss2(a - 0.075, y - 0.515, 0.045, 0.045);
  b -= 0.012 * gauss2(a - 0.16, y - 0.5, 0.1, 0.06);
  b += 0.012 * gauss2(a - 0.15, y - 0.495, 0.06, 0.045);
  b += 0.014 * gauss2(a - 0.09, y - 0.58, 0.12, 0.034); // brow ridge
  // Mouth
  b += 0.012 * gauss2(x, y - 0.225, 0.11, 0.065);
  const dy = y - mouthY(x), L = sstep(0.1, 0.02, a);
  b += L * 0.017 * gauss(dy - 0.015, 0.016) + L * 0.018 * gauss(dy + 0.021, 0.02);
  b -= detail * sstep(0.09, 0.05, a) * 0.011 * gauss(dy, 0.006);
  b -= 0.009 * gauss2(x, y - 0.142, 0.07, 0.022); // under the lip
  b += 0.016 * gauss2(x, y - 0.062, 0.06, 0.04); // chin
  return b;
}

/** Head only, in head units. */
export const headShape = (x: number, y: number, z: number, detail = 1) =>
  skullBase(x, y, z - (z > 0.02 ? relief(x, y, detail) * sstep(0.02, 0.14, z) : 0));
/** Bare skull without facial relief; the hair and scalp build on this. */
export const skullShape = skullBase;

/** z of the face surface at (x, y), head units. */
export function faceZ(x: number, y: number, detail = 0) {
  let z = 0.62;
  while (z > 0 && headShape(x, y, z, detail) > 0) z -= 0.012;
  let a = z, b = z + 0.012;
  for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (headShape(x, y, m, detail) > 0) b = m; else a = m; }
  return (a + b) / 2;
}

/* ---------- Eye opening ---------- */
export const EYE = { in: 0.083, out: 0.249 };
const eyeU = (x: number) => ((x - EYE.in) / (EYE.out - EYE.in)) * 2 - 1;
export const eyeX = (u: number) => lerp(EYE.in, EYE.out, (u + 1) / 2);
const axisY = (u: number) => lerp(0.461, 0.503, (u + 1) / 2);
const arch = (u: number, c: number, p: number) => {
  // Peak at u = c, zero at both corners.
  const t = u < c ? (c - u) / (1 + c) : (u - c) / (1 - c);
  return Math.pow(Math.max(0, 1 - Math.pow(clamp(t), p)), 0.8);
};
export const lidTop = (u: number) => axisY(u) + 0.027 * arch(u, 0.08, 2.4);
export const lidBot = (u: number) => axisY(u) - 0.035 * arch(u, 0.22, 2.4);
/** < 0 inside the opening. x is taken as |x|. */
export const eyeOpening = (x: number, y: number) => {
  const u = eyeU(Math.abs(x));
  if (u <= -1 || u >= 1) return 0.02 + 0.1 * (Math.abs(u) - 1);
  return Math.max(y - lidTop(u), lidBot(u) - y);
};
/** Lid motion: returns the y of a skin point when the eye is closed by `k`. */
export const blinkY = (x: number, y: number, k: number) => {
  const u = clamp(eyeU(Math.abs(x)), -1, 1), t = lidTop(u), b = lidBot(u);
  const c = lerp(b, t, 0.16);
  if (y > (t + b) / 2) return y - k * (t - c) * sstep(0.085, 0, y - t);
  return y + k * (c - b) * sstep(0.05, 0, b - y);
};

/* ---------- Neck, trapezius, collarbones and upper chest (world metres) ---------- */
const torsoA = curve([[0.96, 0.15], [1.04, 0.138], [1.12, 0.133], [1.2, 0.143], [1.3, 0.16], [1.38, 0.162], [1.44, 0.13], [1.5, 0.07]]);
const torsoB = curve([[0.96, 0.108], [1.04, 0.095], [1.12, 0.092], [1.2, 0.1], [1.3, 0.112], [1.38, 0.108], [1.44, 0.085], [1.5, 0.05]]);
export function torsoShape(x: number, y: number, z: number) {
  const a = torsoA(y), b = torsoB(y), zz = z + 0.008;
  const q = Math.pow(Math.pow(Math.abs(x) / a, 2.4) + Math.pow(Math.abs(zz) / b, 2.4), 1 / 2.4);
  let f = (q - 1) * b;
  f = smax(f, y - 1.475, 0.06);
  f = smax(f, 0.93 - y, 0.05);
  const ax = Math.abs(x), p: V3 = [ax, y, z];
  const pec = (s: number) => ellipsoid([x * s, y, z], [0.074, 1.352, 0.058], [0.078, 0.056, 0.044]);
  f = smin(f, smin(pec(1), pec(-1), 0.05), 0.03); // pectorals, without a crease between them
  // Shoulder yoke into the deltoid
  f = smin(f, roundCone(p, [0.03, 1.475, -0.03], [0.165, 1.442, -0.014], 0.036, 0.048), 0.05);
  return f;
}
export function neckShape(x: number, y: number, z: number) {
  const ax = Math.abs(x), p: V3 = [ax, y, z];
  let f = roundCone([x * 1.05, y, z], [0, 1.43, -0.022], [0, 1.656, -0.006], 0.0475, 0.0435);
  f = smin(f, roundCone(p, [0.016, 1.548, -0.048], [0.12, 1.452, -0.034], 0.022, 0.026), 0.034); // trapezius
  f = smin(f, roundCone(p, [0.04, 1.626, -0.012], [0.011, 1.478, 0.027], 0.011, 0.0075), 0.012); // sternomastoid
  f = smin(f, roundCone(p, [0.018, 1.466, 0.042], [0.15, 1.478, 0.004], 0.0095, 0.008), 0.018); // clavicle
  f = smin(f, ellipsoid(p, [0, 1.522, 0.028], [0.011, 0.016, 0.012]), 0.02); // larynx
  f = smax(f, -ellipsoid(p, [0, 1.474, 0.062], [0.014, 0.014, 0.018]), 0.016); // notch
  return f;
}
export function armShape(p: V3) {
  const s = p[0] < 0 ? -1 : 1, a = J.upperArm(s), e = J.lowerArm(s), w = J.hand(s), d = armDir(s);
  let f = roundCone(p, a, e, 0.05, 0.04);
  f = smin(f, roundCone(p, mad(a, d, 0.08), mad(a, d, 0.2), 0.047, 0.043), 0.02);
  f = smin(f, roundCone(p, e, mad(e, d, 0.09), 0.041, 0.043), 0.02);
  return smin(f, roundCone(p, mad(e, d, 0.08), w, 0.041, 0.027), 0.02);
}
export function legShape(p: V3) {
  const s = p[0] < 0 ? -1 : 1, h = J.upperLeg(s), k = J.lowerLeg(s), a = J.foot(s);
  let f = roundCone(p, [h[0], 0.92, -0.004], [k[0], 0.56, 0.006], 0.084, 0.056);
  f = smin(f, roundCone(p, [k[0], 0.56, 0.01], [k[0], 0.49, 0.008], 0.054, 0.05), 0.02);
  f = smin(f, roundCone(p, [k[0], 0.46, -0.012], [k[0] + 0.003, 0.32, -0.018], 0.052, 0.05), 0.03);
  return smin(f, roundCone(p, [k[0] + 0.002, 0.34, -0.008], a, 0.045, 0.034), 0.03);
}

/** Skin of head + neck + chest in world space. */
export function skinField(x: number, y: number, z: number, detail = 1) {
  let f = 1;
  if (y > 1.47) f = headShape(x / H, (y - CHIN[1]) / H, (z - CHIN[2]) / H, detail) * H;
  if (y < 1.755) {
    const n = neckShape(x, y, z);
    f = y > 1.47 ? smin(f, n, 0.016) : n;
  }
  if (y < 1.6) f = smin(f, torsoShape(x, y, z), 0.03);
  return f;
}
