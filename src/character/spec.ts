import { V3, add, cross, mad, mul, norm } from '../core/math';

/** Head height, chin to crown, in metres. Head-space features use units of H with y = 0 at the chin. */
export const H = 0.2205;
export const CHIN: V3 = [0, 1.565, 0.014];
export const headToWorld = (p: V3): V3 => [p[0] * H + CHIN[0], p[1] * H + CHIN[1], p[2] * H + CHIN[2]];

/**
 * Leg length. Geometry is authored in a compact "design space"; finished vertices and joints then pass through
 * `warp`, which stretches the span between ankle and hip and lifts everything above it. Hands and forearms
 * (far out in the A-pose) are only lifted. Poses are also written in design space; the solver adds RAISE.
 */
const LEG = { y0: 0.112, y1: 0.98, k: 1.178 };
export const RAISE = (LEG.y1 - LEG.y0) * (LEG.k - 1);
export const warp = (p: V3): V3 => {
  const lift = p[1] >= LEG.y1 ? RAISE : p[1] <= LEG.y0 ? 0 : (p[1] - LEG.y0) * (LEG.k - 1), a = Math.min(1, Math.max(0, (Math.abs(p[0]) - 0.42) / 0.05));
  return [p[0], p[1] + lift + (RAISE - lift) * a, p[2]];
};
/** Vertical stretch at a point, for normals. */
export const stretchAt = (p: V3) => (p[1] > LEG.y0 && p[1] < LEG.y1 && Math.abs(p[0]) < 0.44 ? LEG.k : 1);

const A = Math.SQRT1_2;
/** Arm direction in the bind pose (45 degree A-pose); s = +1 is the character's left. */
export const armDir = (s: number): V3 => [A * s, -A, 0];

/** The art gives him long arms: once skinned, elbow and wrist slide out by these factors (cloth stretches with them). */
export const ARM = [1.12, 1.05];

export const J = {
  hips: [0, 1.0, 0] as V3,
  spine: [0, 1.1, -0.004] as V3,
  chest: [0, 1.26, -0.012] as V3,
  neck: [0, 1.49, -0.02] as V3,
  head: [0, 1.581, 0.0] as V3,
  shoulder: (s: number): V3 => [0.035 * s, 1.448, -0.008],
  upperArm: (s: number): V3 => [0.172 * s, 1.44, -0.012],
  lowerArm: (s: number): V3 => mad(J.upperArm(s), armDir(s), 0.282),
  hand: (s: number): V3 => mad(J.lowerArm(s), armDir(s), 0.252),
  upperLeg: (s: number): V3 => [0.092 * s, 0.965, 0],
  lowerLeg: (s: number): V3 => [0.104 * s, 0.525, 0.012],
  foot: (s: number): V3 => [0.112 * s, 0.112, -0.018],
  toes: (s: number): V3 => [0.12 * s, 0.045, 0.115],
};

/** Hand-local frame: d along the fingers, b toward the thumb, c out of the back of the hand. */
export const handFrame = (s: number) => {
  const d = armDir(s), b: V3 = [0, 0, 1];
  const c = norm(s > 0 ? cross(b, d) : cross(d, b));
  return { o: J.hand(s), d, b, c };
};
export const handPoint = (s: number, a: number, b: number, c: number): V3 => {
  const f = handFrame(s);
  return add(f.o, add(mul(f.d, a), add(mul(f.b, b), mul(f.c, c))));
};

export interface FingerSpec { name: string; root: V3; dir: V3; len: [number, number, number]; r: [number, number, number, number] }
/** The art draws his hands a touch large; every hand-local length is multiplied by this. */
export const HAND = 1.07;
/** Finger chains in hand-local (a, b, c) metres. */
export const FINGERS: FingerSpec[] = ([
  { name: 'Thumb', root: [0.026, 0.026, -0.008], dir: [0.74, 0.6, -0.3], len: [0.042, 0.034, 0.027], r: [0.0138, 0.0104, 0.0096, 0.0066] },
  { name: 'Index', root: [0.093, 0.0305, 0.001], dir: [1, 0.07, -0.05], len: [0.043, 0.027, 0.021], r: [0.0098, 0.0086, 0.0079, 0.0062] },
  { name: 'Middle', root: [0.096, 0.0095, 0.003], dir: [1, 0.0, -0.05], len: [0.047, 0.031, 0.022], r: [0.0099, 0.0087, 0.008, 0.0063] },
  { name: 'Ring', root: [0.091, -0.0115, 0.001], dir: [1, -0.06, -0.05], len: [0.043, 0.029, 0.021], r: [0.0094, 0.0082, 0.0075, 0.006] },
  { name: 'Pinky', root: [0.082, -0.031, -0.003], dir: [1, -0.15, -0.06], len: [0.034, 0.021, 0.019], r: [0.0084, 0.0072, 0.0066, 0.0053] },
] as FingerSpec[]).map((f) => ({ ...f, root: mul(f.root, HAND), len: f.len.map((l) => l * HAND) as FingerSpec['len'], r: f.r.map((r) => r * HAND) as FingerSpec['r'] }));
export const fingerJoints = (s: number, f: FingerSpec): V3[] => {
  // The thumb straightens a little toward the fingers along its length.
  let p = f.root, d = norm(f.dir);
  const out: V3[] = [handPoint(s, ...p)];
  f.len.forEach((l, k) => {
    p = mad(p, d, l);
    out.push(handPoint(s, ...p));
    d = f.name === 'Thumb' ? norm([d[0] + 0.12, d[1] - 0.1, d[2] - 0.02]) : norm([d[0], d[1], d[2] - 0.05 * (k + 1)]);
  });
  return out;
};

export const PAL = {
  skin: 0xe2ae8c, skinShade: 0xa8604e, lip: 0xc07a6c,
  hair: 0x1b1719, hairTip: 0x4a4046,
  coat: 0x15131a, lining: 0x7d7686, cloud: 0x8b8497, cloudLight: 0xbcb4c4,
  shirt: 0x0f0e13, trousers: 0x131117, sash: 0x8a8396,
  leatherBlack: 0x1a171c, leatherWhite: 0xeae4e8, rubber: 0xece6ea, outsole: 0x232026,
  steel: 0xb9bcc8, brass: 0x927760, lacquer: 0x0b0a0d,
};
