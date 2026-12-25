import * as THREE from 'three';
import { Rig } from '../character/skeleton';
import { ARM, FINGERS, J, RAISE, armDir, fingerJoints, handFrame, warp } from '../character/spec';
import { GRIP, swordQuat } from '../character/grip';

export type XYZ = [number, number, number];
const V = THREE.Vector3, Q = THREE.Quaternion;
const v3 = (a: readonly number[]) => new V(a[0], a[1], a[2]);
export const DEG = Math.PI / 180;

export interface FootPose { p: XYZ; /** heel lift (+ = toe down) */ pitch?: number; yaw?: number; toe?: number; roll?: number }
export interface ArmFK {
  /** degrees away from the body, forward swing, elbow bend, and rotation of the bend plane (+ = inward) */
  out: number; fwd: number; bend: number; roll?: number;
  wrist?: XYZ;
}
export interface ArmIK { /** wrist, character space */ p: XYZ; pole: XYZ; q: THREE.Quaternion }
/** Sword placement: guard position, blade direction and edge direction in character space. */
export interface SwordPose { p: XYZ; blade: XYZ; edge: XYZ }
export interface Pose {
  hips: XYZ; hipsRot: XYZ; spine: XYZ; chest: XYZ; neck: XYZ; head: XYZ;
  footL: FootPose; footR: FootPose;
  shoulderL?: XYZ; shoulderR?: XYZ;
  armL: ArmFK | ArmIK; armR: ArmFK | ArmIK;
  sword?: SwordPose; elbowR?: XYZ; elbowL?: XYZ;
  /** left hand also holds the sword */
  twoHands?: boolean;
  /** finger curls 0..1 */
  gripL: number; gripR: number; thumbL?: number; thumbR?: number;
  sheath?: { p: XYZ; q: THREE.Quaternion };
  /** knees turned out, degrees */
  kneeOut?: number;
  rootYaw?: number;
}

const basis = (a: THREE.Vector3, b: THREE.Vector3) => {
  const x = a.clone().normalize(), z = new V().crossVectors(x, b).normalize(), y = new V().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z);
};
/** Rotation carrying the bind directions (d0, h0) onto (d, h). */
const align = (d0: THREE.Vector3, h0: THREE.Vector3, d: THREE.Vector3, h: THREE.Vector3) =>
  new Q().setFromRotationMatrix(basis(d, h).multiply(basis(d0, h0).transpose()));

export const eul = (r: XYZ) => new Q().setFromEuler(new THREE.Euler(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'YXZ'));

/** Solves a Pose into local bone rotations on a private rig. */
export class Solver {
  rig = new Rig();
  /** bones written to clips */
  animated: string[];
  private fingerAxes: Record<string, THREE.Vector3> = {};

  constructor() { this.rig.stretchArms();
    this.rig.root.updateMatrixWorld(true);
    this.animated = this.rig.bones.map((b) => b.name).filter((n) => !/^(coat|sleeve|sash|hair)_|^eye/.test(n));
    for (const [s, S] of [[1, 'L'], [-1, 'R']] as const) for (const f of FINGERS) {
      const j = fingerJoints(s, f), F = handFrame(s), d = v3(j[1]).sub(v3(j[0])).normalize();
      // Curl toward the palm (-c); the thumb folds across it.
      const palm = v3(F.c).multiplyScalar(-1);
      if (f.name === 'Thumb') palm.multiplyScalar(0.55).addScaledVector(v3(F.b), -0.8).addScaledVector(v3(F.d), 0.15);
      this.fingerAxes[f.name.toLowerCase() + S] = new V().crossVectors(d, palm).normalize();
    }
  }
  private b(n: string) { return this.rig.get(n); }
  private worldQ(n: string) { return this.b(n).getWorldQuaternion(new Q()); }
  private worldP(n: string) { return this.b(n).getWorldPosition(new V()); }
  private setWorld(n: string, q: THREE.Quaternion) {
    const b = this.b(n), pq = b.parent!.getWorldQuaternion(new Q());
    b.quaternion.copy(pq.invert().multiply(q)); b.updateMatrixWorld(true);
  }

  private leg(S: 'L' | 'R', f: FootPose, out: number) {
    const s = S === 'L' ? 1 : -1, hip = this.worldP('upperLeg' + S), t = v3(f.p);
    const jh = v3(warp(J.upperLeg(s))), jk = v3(warp(J.lowerLeg(s))), jf = v3(warp(J.foot(s))), l1 = jk.distanceTo(jh), l2 = jf.distanceTo(jk);
    const D = t.clone().sub(hip), L = Math.min(D.length(), (l1 + l2) * 0.9995), dir = D.normalize();
    const yaw = ((f.yaw ?? 0) + out) * DEG * s, pole = new V(Math.sin(yaw), 0, Math.cos(yaw)).applyQuaternion(eul([0, 0, 0]));
    const ca = THREE.MathUtils.clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1), a = Math.acos(ca);
    // Knee hinge: leg direction x forward pole
    const h = new V().crossVectors(dir, pole).normalize();
    const u = dir.clone().applyAxisAngle(h, a), knee = hip.clone().addScaledVector(u, l1), l = hip.clone().addScaledVector(dir, L).sub(knee).normalize();
    const u0 = jk.clone().sub(jh).normalize(), d0 = jf.clone().sub(jk).normalize(), z = new V(0, 0, 1);
    this.setWorld('upperLeg' + S, align(u0, new V().crossVectors(u0, z).normalize(), u, h));
    this.setWorld('lowerLeg' + S, align(d0, new V().crossVectors(d0, z).normalize(), l, h));
    this.setWorld('foot' + S, new Q().setFromEuler(new THREE.Euler((f.pitch ?? 0) * DEG, (f.yaw ?? 0) * DEG * s, (f.roll ?? 0) * DEG * s, 'YXZ')));
    this.b('toes' + S).quaternion.copy(eul([-(f.toe ?? 0), 0, 0]));
  }
  /** Orient upper and lower arm, sharing hand twist with the forearm. */
  private arm(S: 'L' | 'R', u: THREE.Vector3, h: THREE.Vector3, bend: number, hand?: THREE.Quaternion, wrist?: XYZ) {
    const s = S === 'L' ? 1 : -1, d0 = v3(armDir(s)), h0 = new V().crossVectors(d0, new V(0, 0, 1)).normalize();
    const qu = align(d0, h0, u, h), l = u.clone().applyAxisAngle(h, bend), ql = align(d0, h0, l, h);
    this.setWorld('upperArm' + S, qu);
    const qh = hand ?? ql.clone().multiply(this.wristQ(s, wrist ?? [0, 0, 0]));
    // Twist of the hand about the forearm axis, relative to the forearm
    const r = ql.clone().invert().multiply(qh), tw = new Q(d0.x * (r.x * d0.x + r.y * d0.y + r.z * d0.z), d0.y * (r.x * d0.x + r.y * d0.y + r.z * d0.z), d0.z * (r.x * d0.x + r.y * d0.y + r.z * d0.z), r.w);
    if (tw.lengthSq() < 1e-8) tw.identity(); else tw.normalize();
    if (tw.w < 0) tw.set(-tw.x, -tw.y, -tw.z, -tw.w);
    this.setWorld('lowerArm' + S, ql.multiply(new Q().slerp(tw, 0.5)));
    this.setWorld('hand' + S, qh);
  }
  /** wrist = [flex toward palm, bend toward thumb, twist], degrees */
  private wristQ(s: number, w: XYZ) {
    const f = handFrame(s), flex = new V().crossVectors(v3(f.d), v3(f.c).negate()).normalize(), dev = new V().crossVectors(v3(f.d), v3(f.b)).normalize();
    return new Q().setFromAxisAngle(v3(f.d), w[2] * DEG * s).multiply(new Q().setFromAxisAngle(flex, w[0] * DEG)).multiply(new Q().setFromAxisAngle(dev, w[1] * DEG));
  }
  private armFK(S: 'L' | 'R', a: ArmFK) {
    const s = S === 'L' ? 1 : -1, cq = this.worldQ('chest'), o = a.out * DEG, w = a.fwd * DEG;
    const u = new V(s * Math.sin(o), -Math.cos(o) * Math.cos(w), Math.cos(o) * Math.sin(w)).applyQuaternion(cq).normalize();
    // Bend plane: forearm swings toward "forward", rolled inward by `roll`.
    const f = new V(-s * Math.sin((a.roll ?? 0) * DEG), Math.sin(w) * 0.9, Math.cos((a.roll ?? 0) * DEG)).applyQuaternion(cq);
    this.arm(S, u, new V().crossVectors(u, f).normalize(), a.bend * DEG, undefined, a.wrist);
  }
  private armIK(S: 'L' | 'R', p: THREE.Vector3, pole: THREE.Vector3, q: THREE.Quaternion) {
    const s = S === 'L' ? 1 : -1, sh = this.worldP('upperArm' + S), l1 = 0.282 * ARM[0], l2 = 0.252 * ARM[1];
    const D = p.clone().sub(sh), L = THREE.MathUtils.clamp(D.length(), 0.06, (l1 + l2) * 0.9985), dir = D.normalize();
    const a = Math.acos(THREE.MathUtils.clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1));
    // The elbow goes toward the pole
    const ax = new V().crossVectors(dir, pole).normalize(), u = dir.clone().applyAxisAngle(ax, a), el = sh.clone().addScaledVector(u, l1);
    const l = sh.clone().addScaledVector(dir, L).sub(el).normalize(), h = new V().crossVectors(u, l);
    if (h.lengthSq() < 1e-6) h.copy(ax).negate();
    void s;
    this.arm(S, u, h.normalize(), u.angleTo(l), q);
  }
  private fingers(S: 'L' | 'R', c: number, th: number) {
    const s = S === 'L' ? 1 : -1; void s;
    FINGERS.forEach((f, k) => {
      const n = f.name.toLowerCase(), ax = this.fingerAxes[n + S];
      const A = k ? [35 + k * 5, 97, 44].map((a) => a * c) : [36, 34, 46].map((a) => a * th);
      // Relaxed hands fan slightly: the little finger curls most.
      const relax = k ? (1 - c) * (6 + 5 * k) : 0;
      A.forEach((a, j) => this.b(n + (j + 1) + S).quaternion.setFromAxisAngle(ax, (a + relax * (j ? 1.15 : 0.7)) * DEG));
    });
  }

  solve(p: Pose) {
    const b = (n: string, r: XYZ) => this.b(n).quaternion.copy(eul(r));
    this.b('root').quaternion.identity();
    this.b('hips').position.set(J.hips[0] + p.hips[0], J.hips[1] + RAISE + p.hips[1], J.hips[2] + p.hips[2]);
    b('hips', p.hipsRot); b('spine', p.spine); b('chest', p.chest); b('neck', p.neck); b('head', p.head);
    b('shoulderL', p.shoulderL ?? [0, 0, 0]); b('shoulderR', p.shoulderR ?? [0, 0, 0]);
    const sc = this.b('scabbard'), rest = this.rig.bindPos.scabbard, hb = this.rig.bindPos.hips;
    sc.position.set(rest[0] - hb[0], rest[1] - hb[1], rest[2] - hb[2]); sc.quaternion.identity();
    if (p.sheath) { sc.position.add(v3(p.sheath.p)); sc.quaternion.copy(p.sheath.q); }
    this.rig.root.updateMatrixWorld(true);
    this.leg('L', p.footL, p.kneeOut ?? 6); this.leg('R', p.footR, p.kneeOut ?? 6);
    this.fingers('L', p.gripL, p.thumbL ?? p.gripL * 0.8); this.fingers('R', p.gripR, p.thumbR ?? p.gripR * 0.8);
    if (p.sword) {
      const q = swordQuat(v3(p.sword.blade), v3(p.sword.edge)), P = v3(p.sword.p).setY(p.sword.p[1] + RAISE);
      const hq = q.clone().multiply(GRIP.quat.clone().invert()), hp = P.clone().sub(GRIP.pos.clone().applyQuaternion(hq));
      this.armIK('R', hp, v3(p.elbowR ?? [-0.6, -0.5, -0.6]).normalize(), hq);
      if (p.twoHands) {
        const lq = q.clone().multiply(GRIP.leftQuat.clone().invert()), lp = P.clone().sub(GRIP.leftPos.clone().applyQuaternion(lq));
        this.armIK('L', lp, v3(p.elbowL ?? [0.6, -0.6, -0.4]).normalize(), lq);
      }
    } else this.doArm('R', p.armR);
    if (!p.twoHands) this.doArm('L', p.armL);
    if (p.rootYaw) this.b('root').quaternion.copy(eul([0, p.rootYaw, 0]));
  }
  private doArm(S: 'L' | 'R', a: ArmFK | ArmIK) {
    if ('q' in a) this.armIK(S, v3(a.p).setY(a.p[1] + RAISE), v3(a.pole).normalize(), a.q); else this.armFK(S, a);
  }

  /** Sample a pose function into a clip. */
  bake(name: string, duration: number, fps: number, f: (t: number) => Pose, loop: boolean): THREE.AnimationClip {
    const n = Math.max(2, Math.round(duration * fps)), times: number[] = [], rot: Record<string, number[]> = {}, hip: number[] = [], sp: number[] = [];
    for (const b of this.animated) rot[b] = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n; times.push(t * duration);
      this.solve(f(loop && k === n ? 0 : t));
      for (const b of this.animated) {
        const q = this.b(b).quaternion, l = rot[b], o = l.length;
        // Keep neighbouring keys in the same hemisphere
        const sg = o && l[o - 4] * q.x + l[o - 3] * q.y + l[o - 2] * q.z + l[o - 1] * q.w < 0 ? -1 : 1;
        l.push(q.x * sg, q.y * sg, q.z * sg, q.w * sg);
      }
      hip.push(...this.b('hips').position.toArray()); sp.push(...this.b('scabbard').position.toArray());
    }
    const tr: THREE.KeyframeTrack[] = this.animated.map((b) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, rot[b]));
    tr.push(new THREE.VectorKeyframeTrack('hips.position', times, hip), new THREE.VectorKeyframeTrack('scabbard.position', times, sp));
    return new THREE.AnimationClip(name, duration, tr);
  }
}
