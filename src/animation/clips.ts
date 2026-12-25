import * as THREE from 'three';
import { DEG, FootPose, Pose, Solver, SwordPose, XYZ, eul } from './solver';
import { GRIP, leftGrip, swordQuat } from '../character/grip';
import { RAISE, handFrame } from '../character/spec';
import { KAT, arc } from '../character/parts/katana';
import { curve, lerp, sstep } from '../core/math';

const TAU = Math.PI * 2;
const ankle = 0.112;
const L3 = (a: XYZ, b: XYZ, t: number): XYZ => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const slerpDir = (a: XYZ, b: XYZ, t: number): XYZ => { const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...a).normalize(), new THREE.Vector3(...b).normalize()); return new THREE.Vector3(...a).normalize().applyQuaternion(new THREE.Quaternion().slerp(q, t)).toArray() as XYZ; };

/** Hand rotation that points the fingers along `d` with the thumb side toward `b`. */
const handQ = (side: number, d: XYZ, b: XYZ) => {
  const m = (x: THREE.Vector3, y: THREE.Vector3) => { const X = x.clone().normalize(), Z = new THREE.Vector3().crossVectors(X, y).normalize(); return new THREE.Matrix4().makeBasis(X, new THREE.Vector3().crossVectors(Z, X), Z); };
  const f = handFrame(side), v = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);
  return new THREE.Quaternion().setFromRotationMatrix(m(v(d), v(b)).multiply(m(v(f.d), v(f.b)).transpose()));
};
/** Left hand in the trouser pocket, as in the references. */
const pocket = { p: [0.219, 0.991, 0.062] as XYZ, pole: [0.7, 0.0, -0.71] as XYZ, q: handQ(1, [-0.65, -0.64, -0.46], [-0.42, -0.1, 0.9]) };
/** Left hand steadying the scabbard mouth. */
const sayaHold = (mouth: THREE.Vector3, q: THREE.Quaternion) => {
  const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q), f = new THREE.Vector3(-0.72, -0.55, 0.1);
  return leftGrip(mouth.clone().addScaledVector(dir, 0.09), dir.negate(), f);
};
const rs = sayaHold(new THREE.Vector3(0.152, 1.052, 0.112), GRIP.sayaRest);
const onSaya = { p: rs.p.toArray() as XYZ, pole: [0.8, -0.1, -0.75] as XYZ, q: rs.q };

/** The signature pose: sword low across the legs, other hand pocketed, weight on the right leg. */
export const LOW: SwordPose = { p: [-0.31, 0.749, 0.12], blade: [0.657, -0.698, 0.274], edge: [-0.51, -0.82, -0.26] };
export function stance(t: number): Pose {
  const b = Math.sin(t * TAU), b2 = Math.sin(t * TAU + 0.9), s = Math.sin(t * TAU + 2);
  return {
    hips: [-0.018 + 0.003 * s, -0.022 + 0.0035 * b, 0], hipsRot: [0, -7, 1.6], spine: [-1.5 + 0.5 * b, 2, -0.6], chest: [-2.5 + 1.2 * b, 5, -0.4], neck: [-0.5 - 0.5 * b, 2, 0.6], head: [-1.5 - 0.6 * b2, 2 + s, 2],
    footL: { p: [0.172, ankle, -0.125], yaw: 45 }, footR: { p: [-0.162, ankle, -0.092], yaw: 34 },
    shoulderL: [0, 0, -0.5 + 0.9 * b], shoulderR: [0, 0, 4 - 0.9 * b],
    armL: { ...pocket, p: [pocket.p[0], pocket.p[1] + 0.003 * b, pocket.p[2]] }, armR: { out: 10, fwd: 0, bend: 10 },
    sword: { p: [LOW.p[0], LOW.p[1] + 0.006 * b2, LOW.p[2]], blade: [LOW.blade[0], LOW.blade[1] + 0.012 * b, LOW.blade[2]], edge: LOW.edge }, elbowR: [-0.75, 0.0, -0.65],
    gripL: 0.12, gripR: 1, thumbL: 1.2, thumbR: 0.95, kneeOut: 10,
  };
}
/** Sheathed idle. */
function idle(t: number): Pose {
  const b = Math.sin(t * TAU), b2 = Math.sin(t * TAU - 0.8), w = Math.sin(t * TAU * 1 + 1.7);
  return {
    hips: [0.014 + 0.007 * w, -0.016 + 0.004 * b, 0], hipsRot: [0, 5, -1.4 - 0.5 * w], spine: [-1 + 0.6 * b, -1, 1], chest: [-2 + 1.5 * b, -3, 0.8], neck: [1 - 0.6 * b, -1, -0.4], head: [1 - 0.7 * b2, -2 + 1.5 * w, -0.8],
    footL: { p: [0.155, ankle, 0.055], yaw: 14 }, footR: { p: [-0.165, ankle, -0.045], yaw: 24 },
    shoulderL: [0, 0, 2 + 1.1 * b], shoulderR: [0, 0, -1.1 * b],
    armL: { ...onSaya, p: [onSaya.p[0], onSaya.p[1] + 0.003 * b, onSaya.p[2]] },
    armR: { out: 13 + 0.8 * b, fwd: -3 + 1.2 * w, bend: 14 + 1.5 * b2, roll: 12, wrist: [6, 0, 8] },
    gripL: 0.55, thumbL: 0.25, gripR: 0.24 + 0.03 * b2, thumbR: 0.3, kneeOut: 9,
  };
}
/** Looks left, right, up at the moon, then back. */
function look(t: number): Pose {
  const p = idle(t), yaw = curve([[0, 0], [0.12, 0], [0.28, 46], [0.4, 48], [0.58, -44], [0.7, -46], [0.86, -4], [1, 0]])(t), pit = curve([[0, 0], [0.4, -2], [0.49, 6], [0.58, -8], [0.7, -12], [0.88, 1], [1, 0]])(t);
  p.head = [p.head[0] + pit * 0.6, p.head[1] + yaw * 0.62, p.head[2] - yaw * 0.05]; p.neck = [p.neck[0] + pit * 0.4, p.neck[1] + yaw * 0.32, 0]; p.chest = [p.chest[0], p.chest[1] + yaw * 0.16, p.chest[2]];
  return p;
}

/* ---------- Locomotion ---------- */
interface Gait { stride: number; stance: number; lift: number; width: number; run: boolean }
/** One foot over a cycle; phase 0 = heel strike. The planted foot slides back at constant speed. */
function gaitFoot(ph: number, s: number, g: Gait): FootPose {
  ph = ((ph % 1) + 1) % 1;
  const f = g.stride / 2, x = s * g.width;
  if (ph < g.stance) {
    const u = ph / g.stance, z = lerp(f, -f, u), off = sstep(0.62, 1, u), land = 1 - sstep(0, 0.17, u);
    const pitch = g.run ? 10 * land * -1 + 46 * off : -20 * land + 40 * off;
    // Roll over the ball of the foot: the ankle rises as the heel lifts
    const lift = off * (g.run ? 0.1 : 0.088);
    return { p: [x, ankle + lift + land * 0.016, z - 0.02 + off * 0.045], pitch, toe: off * 34, yaw: 5 };
  }
  const u = (ph - g.stance) / (1 - g.stance), e = u * u * (3 - 2 * u);
  const z = lerp(-f + 0.045, f, e), y0 = g.run ? 0.1 : 0.088, arcY = Math.sin(Math.PI * Math.pow(u, 0.8)) * g.lift;
  return { p: [x, ankle + lerp(y0, 0.016, sstep(0, 0.9, u)) + arcY, z - 0.02 + (g.run ? 0.05 * Math.sin(Math.PI * u) : 0)], pitch: g.run ? lerp(62, -10, sstep(0.1, 0.9, u)) : lerp(40, -20, sstep(0.05, 0.85, u)), toe: 34 * (1 - sstep(0, 0.25, u)), yaw: 5 };
}
const WALK: Gait = { stride: 0.76, stance: 0.61, lift: 0.045, width: 0.092, run: false };
const RUN: Gait = { stride: 1.0, stance: 0.36, lift: 0.27, width: 0.07, run: true };

function walk(t: number, armed: boolean): Pose {
  const a = t * TAU, c = Math.cos(a), s = Math.sin(a), bob = Math.cos(a * 2 - 0.55);
  const p: Pose = {
    hips: [0.02 * Math.sin(a + 0.35), -0.052 - 0.019 * bob, 0.006], hipsRot: [2.5, 8 * c, 3.2 * Math.sin(a + 0.4)], spine: [1.5, -5 * c, -2 * Math.sin(a + 0.4)], chest: [0.5 + 0.8 * bob, -9 * c, -1.4 * Math.sin(a + 0.4)],
    neck: [-1, 3 * c, 0.4 * s], head: [-1 - 0.8 * Math.cos(a * 2 - 1.1), 3 * c, 0.3 * s],
    footL: gaitFoot(t, 1, WALK), footR: gaitFoot(t + 0.5, -1, WALK),
    shoulderL: [0, -3 * c, 0.5], shoulderR: [0, -3 * c, -0.5],
    armL: { out: 11, fwd: -4 - 23 * Math.cos(a - 0.12), bend: 20 - 11 * Math.cos(a - 0.5), roll: 14, wrist: [6 + 5 * Math.cos(a - 1), 0, 6] },
    armR: { out: 11, fwd: -4 + 23 * Math.cos(a - 0.12), bend: 20 + 11 * Math.cos(a - 0.5), roll: 14, wrist: [6 - 5 * Math.cos(a - 1), 0, 6] },
    gripL: 0.3, gripR: 0.3, kneeOut: 3,
  };
  if (armed) {
    const w = Math.cos(a - 0.2);
    p.sword = { p: [-0.29, 0.862 + 0.012 * bob, 0.12 + 0.075 * w], blade: [0.12 + 0.05 * w, -0.6 + 0.05 * w, 0.78], edge: [0.05, -0.8, -0.6] };
    p.elbowR = [-0.8, 0, -0.6]; p.gripR = 1; p.thumbR = 0.95;
  }
  return p;
}
function run(t: number, armed: boolean): Pose {
  const a = t * TAU, c = Math.cos(a - 0.25), bob = Math.cos(a * 2 - 1.5);
  const p: Pose = {
    hips: [0.012 * Math.sin(a), -0.085 - 0.034 * bob, -0.02], hipsRot: [11, 11 * c, 3 * Math.sin(a)], spine: [5, -7 * c, -1.5 * Math.sin(a)], chest: [4 + 1.5 * bob, -13 * c, -1.5 * Math.sin(a)],
    neck: [-7, 5 * c, 0], head: [-9 - 1.2 * bob, 5 * c, 0],
    footL: gaitFoot(t, 1, RUN), footR: gaitFoot(t + 0.5, -1, RUN),
    shoulderL: [0, -6 * c, 2], shoulderR: [0, -6 * c, -2],
    armL: { out: 15, fwd: -8 - 40 * c, bend: 86 - 16 * c, roll: 22, wrist: [4, 0, 0] }, armR: { out: 15, fwd: -8 + 40 * c, bend: 86 + 16 * c, roll: 22, wrist: [4, 0, 0] },
    gripL: 0.88, gripR: 0.88, kneeOut: 1,
  };
  if (armed) {
    // Trailing blade, swept back past the hip
    p.sword = { p: [-0.36, 0.93 - 0.016 * bob, -0.06 + 0.07 * c], blade: [-0.38, -0.33 + 0.04 * bob, -0.86], edge: [0.1, -0.93, 0.3] };
    p.elbowR = [-0.7, 0.3, -0.65]; p.gripR = 1; p.thumbR = 0.95;
  }
  return p;
}

/* ---------- Turning on the spot: eight steps through a full circle ---------- */
function turn(t: number): Pose {
  const total = 360, body = total * sstep(0.03, 0.95, t), p = idle(0);
  const foot = (s: number, base: XYZ, yaw0: number, first: number): FootPose => {
    // Each foot makes four 90 degree steps, alternating with the other.
    let ang = 0, air = 0;
    for (let k = 0; k < 4; k++) { const a = 0.05 + (k * 2 + first) * 0.112, u = (t - a) / 0.105; ang += 90 * sstep(0, 1, u); if (u > 0 && u < 1) air = Math.sin(Math.PI * u); }
    const r = (ang - body) * DEG, x = base[0] * Math.cos(r) + base[2] * Math.sin(r), z = base[2] * Math.cos(r) - base[0] * Math.sin(r);
    return { p: [x, ankle + air * 0.05, z], yaw: yaw0 + (ang - body) * s, pitch: air * 14 };
  };
  const env = sstep(0, 0.1, t) * sstep(1, 0.88, t);
  p.footL = foot(1, p.footL.p, p.footL.yaw!, 0); p.footR = foot(-1, p.footR.p, p.footR.yaw!, 1);
  p.hips = [p.hips[0] * (1 - env), p.hips[1] - 0.022 * env, 0]; p.rootYaw = body;
  p.head = [p.head[0], p.head[1] + 20 * env, p.head[2]]; p.neck = [p.neck[0], p.neck[1] + 11 * env, 0]; p.chest = [p.chest[0], p.chest[1] + 7 * env, p.chest[2]];
  p.kneeOut = 6;
  return p;
}

/* ---------- Two-handed guard ---------- */
function guard(t: number): Pose {
  const b = Math.sin(t * TAU), w = Math.sin(t * TAU + 1.2);
  return {
    hips: [0, -0.075 + 0.005 * b, 0.02], hipsRot: [3, 14, 0], spine: [2, -3, 0], chest: [1 + b, -8, 0], neck: [-1, -2, 0], head: [-3 - 0.5 * b, -2, 0],
    footL: { p: [0.135, ankle + 0.025, -0.2], yaw: 14, pitch: 12, toe: 12 }, footR: { p: [-0.12, ankle, 0.2], yaw: 2 },
    shoulderL: [0, -6, 1], shoulderR: [0, 8, -1], armL: { out: 10, fwd: 30, bend: 40 }, armR: { out: 10, fwd: 30, bend: 40 },
    sword: { p: [-0.015 + 0.004 * w, 1.075 + 0.006 * b, 0.39], blade: [0.02 * w, 0.52 + 0.012 * b, 0.85], edge: [0, -0.85, 0.52] },
    elbowR: [-0.75, -0.75, -0.1], elbowL: [0.7, -0.75, -0.1], twoHands: true, gripL: 1, gripR: 1, thumbL: 0.95, thumbR: 0.95, kneeOut: 6,
  };
}

/* ---------- Draw ---------- */
export const DRAW = { duration: 1.9, attach: 0.235 };
const REST_P: XYZ = [0.152, 1.052, 0.112];
const qRest = GRIP.sayaRest;
/** Scabbard orientation while drawing: hilt turned across the body toward his right. */
/** How the blade leaves and comes round to the low guard; chosen so the wrist stays natural and the steel clears the body. */
export const SWEEP = { blade: [0.56, -0.79, -0.26] as XYZ, out: [0, 0.07, 0.09] as XYZ, edge: [0.66, 0.7, 0.27] as XYZ, midBlade: [0.81, -0.58, 0.13] as XYZ, midEdge: [-0.82, 0.57, -0.09] as XYZ, mid: [0.13, 0.98, 0.56] as XYZ, e0: [-0.79, -0.51, 0.33] as XYZ, e1: [-0.75, 0, -0.65] as XYZ };
const V3of = (a: XYZ) => new THREE.Vector3(...a);
export function draw(t: number): Pose {
  const a = idle(0), z = stance(0), e = sstep(0.0, 0.24, t), out = sstep(0.62, 1, t);
  const mix = (x: XYZ, y: XYZ, m: XYZ, k: number): XYZ => L3(L3(x, m, e), y, k);
  const p: Pose = {
    hips: mix(a.hips, z.hips, [0, -0.06, 0.01], out), hipsRot: mix(a.hipsRot, z.hipsRot, [3, lerp(16, -10, sstep(0.24, 0.55, t)), 0], out),
    spine: mix(a.spine, z.spine, [4, lerp(8, -8, sstep(0.24, 0.55, t)), 0], out), chest: mix(a.chest, z.chest, [3, lerp(14, -16, sstep(0.24, 0.56, t)), 0], out),
    neck: mix(a.neck, z.neck, [0, lerp(-10, 10, sstep(0.24, 0.55, t)), 0], out), head: mix(a.head, z.head, [lerp(8, -2, sstep(0.2, 0.4, t)), lerp(-14, 14, sstep(0.24, 0.55, t)), 0], out),
    footL: { p: L3(a.footL.p, z.footL.p, sstep(0.66, 0.86, t)), yaw: lerp(14, 45, sstep(0.66, 0.86, t)) }, footR: { p: L3(a.footR.p, z.footR.p, sstep(0.3, 0.52, t)), yaw: lerp(24, 34, sstep(0.3, 0.52, t)) },
    shoulderL: [0, 0, 1], shoulderR: L3([0, 0, 0], [0, 0, -1], out), armL: a.armL, armR: a.armR, gripL: 0.55, gripR: 1, kneeOut: 9,
  };
  const step = (u0: number, u1: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, (t - u0) / (u1 - u0)))) * 0.045;
  p.footR.p[1] += step(0.3, 0.52); p.footL.p[1] += step(0.66, 0.86);

  // Scabbard: turns out for the draw, slides back (sayabiki), then settles.
  const k = sstep(0.05, 0.24, t) * (1 - sstep(0.6, 0.86, t)), pull = sstep(0.25, 0.52, t) * (1 - sstep(0.6, 0.86, t));
  const q = qRest.clone().slerp(swordQuat(V3of(SWEEP.blade), V3of(SWEEP.edge)), k), dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const sp = V3of(SWEEP.out).multiplyScalar(k).addScaledVector(dir, 0.15 * pull);
  p.sheath = { p: sp.toArray() as XYZ, q: q.clone().multiply(qRest.clone().invert()) };

  // Everything below is in hips space, then carried by the hips.
  const hq = eul(p.hipsRot), H = new THREE.Vector3(p.hips[0], 1 + p.hips[1], p.hips[2]);
  const toWorld = (v: THREE.Vector3) => v.clone().sub(new THREE.Vector3(0, 1, 0)).applyQuaternion(hq).add(H);
  const mouth = new THREE.Vector3(...REST_P).add(sp);
  // Left hand rides on the scabbard mouth
  const lh = sayaHold(mouth, q), lw = toWorld(lh.p), po = sstep(0.68, 0.98, t), lq = hq.clone().multiply(lh.q).slerp(pocket.q, po);
  p.armL = { p: L3(lw.toArray() as XYZ, pocket.p, po), pole: L3(onSaya.pole, pocket.pole, po), q: lq };
  p.armL.p[1] += 0.05 * Math.sin(Math.PI * po); p.gripL = lerp(lerp(0.55, 0.8, e), 0.12, po); p.thumbL = lerp(0.4, 1.2, po);

  // Blade: slides out along its own curve, then sweeps down to the low guard.
  const slide = lerp(0, 0.81, Math.pow(sstep(DRAW.attach, 0.56, t), 1.15));
  const A = new THREE.Vector3(...arc(-slide)), ang = slide / KAT.R;
  const inSheath = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang));
  const gp = toWorld(A.applyQuaternion(q).add(mouth)), gq = hq.clone().multiply(inSheath);
  const fly = sstep(0.55, 0.97, t), qLow = swordQuat(new THREE.Vector3(...LOW.blade), new THREE.Vector3(...LOW.edge));
  // Go round by the right side, not through the body
  const qMid = swordQuat(V3of(SWEEP.midBlade), V3of(SWEEP.midEdge));
  const fq = fly <= 0 ? gq : fly < 0.5 ? gq.clone().slerp(qMid, sstep(0, 0.5, fly)) : qMid.clone().slerp(qLow, sstep(0.5, 1, fly));
  const mid = SWEEP.mid, g3 = gp.toArray() as XYZ, B = (i: number) => { const u = 1 - fly; return u * u * g3[i] + 2 * u * fly * mid[i] + fly * fly * LOW.p[i]; };
  const pos: XYZ = [B(0), B(1), B(2)];
  // Reach for the hilt first
  const reach = sstep(0.0, DRAW.attach, t), sw: SwordPose = { p: pos, blade: new THREE.Vector3(0, 1, 0).applyQuaternion(fq).toArray() as XYZ, edge: new THREE.Vector3(0, 0, 1).applyQuaternion(fq).toArray() as XYZ };
  p.sword = sw; p.elbowR = slerpDir(SWEEP.e0, SWEEP.e1, out);
  p.gripR = lerp(0.24, 1, sstep(0.14, DRAW.attach, t)); p.thumbR = p.gripR * 0.95;
  (p as Pose & { reach?: number }).reach = reach;
  return p;
}

export interface ClipSet { clips: Record<string, THREE.AnimationClip>; }
/** Yields between clips so the page stays responsive. */
export async function buildClips(tick: () => Promise<void>): Promise<ClipSet> {
  const s = new Solver(), c: Record<string, THREE.AnimationClip> = {};
  const add = async (n: string, d: number, f: (t: number) => Pose, loop = true) => { c[n] = s.bake(n, d, 30, f, loop); await tick(); };
  await add('stance', 4.4, stance); await add('idle', 4.6, idle); await add('look', 6.5, look);
  await add('walk', 1.08, (t) => walk(t, false)); await add('walkArmed', 1.08, (t) => walk(t, true));
  await add('run', 0.66, (t) => run(t, false)); await add('runArmed', 0.66, (t) => run(t, true));
  await add('turn', 3.6, turn, false); await add('guard', 3.8, guard);
  await add('draw', DRAW.duration, reachBlend(s), false);
  // Returning the blade is the draw run backwards, a little slower.
  c.sheathe = reversed(c.draw, 'sheathe', 2.2);
  return { clips: c };
}
/** During the reach the right hand travels from its relaxed idle placement to the hilt. */
export function reachBlend(s: Solver) {
  s.solve(idle(0));
  const R = s.rig.get('handR'), p0 = R.getWorldPosition(new THREE.Vector3()).setY(R.getWorldPosition(new THREE.Vector3()).y - RAISE), q0 = R.getWorldQuaternion(new THREE.Quaternion());
  return (t: number): Pose => {
    const p = draw(t) as Pose & { reach: number };
    if (p.reach >= 1 || !p.sword) return p;
    const q = swordQuat(new THREE.Vector3(...p.sword.blade), new THREE.Vector3(...p.sword.edge)), hq = q.multiply(GRIP.quat.clone().invert());
    const hp = new THREE.Vector3(...p.sword.p).sub(GRIP.pos.clone().applyQuaternion(hq)), u = p.reach;
    const w = p0.clone().lerp(hp, u); w.x -= 0.07 * Math.sin(Math.PI * u); w.z += 0.13 * Math.sin(Math.PI * u);
    p.armR = { p: w.toArray() as XYZ, pole: slerpDir([-0.35, 0, -0.94], SWEEP.e0, u), q: q0.clone().slerp(hq, sstep(0, 0.9, u)) };
    p.sword = undefined;
    return p;
  };
}
function reversed(c: THREE.AnimationClip, name: string, d: number) {
  return new THREE.AnimationClip(name, d, c.tracks.map((t) => {
    const n = t.times.length, k = t.getValueSize(), v = new Float32Array(t.values.length), T = new Float32Array(n);
    for (let i = 0; i < n; i++) { T[i] = (c.duration - t.times[n - 1 - i]) * (d / c.duration); for (let j = 0; j < k; j++) v[i * k + j] = t.values[(n - 1 - i) * k + j]; }
    return k === 4 ? new THREE.QuaternionKeyframeTrack(t.name, T as any, v as any) : new THREE.VectorKeyframeTrack(t.name, T as any, v as any);
  }));
}
