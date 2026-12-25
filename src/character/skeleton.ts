import * as THREE from 'three';
import { ARM, FINGERS, J, fingerJoints } from './spec';
import type { V3 } from '../core/math';
import { COAT_CHAINS, COAT_LEVELS, SASH_TAILS, SLEEVE_CHAINS, SLEEVE_LEVELS, coatPoint, sleevePoint, tailPoint } from './parts/garment';
import { HAIR_BONES } from './parts/hair';
import { eyeCentre } from './parts/head';
import { headToWorld, warp } from './spec';

/** A spring-bone strand: bones[k] spans joints[k] to joints[k + 1]. */
export interface Chain {
  group: 'coat' | 'sleeveL' | 'sleeveR' | 'sash' | 'hair';
  bones: string[];
  joints: V3[];
  /** order within the group, for side-to-side links */
  slot: number;
}

/**
 * Every bone has an identity rotation in the bind pose, so bone-local axes equal world axes
 * and pose code can work in plain character space.
 */
export class Rig {
  bones: THREE.Bone[] = [];
  index: Record<string, number> = {};
  bindPos: Record<string, V3> = {};
  root: THREE.Bone;
  skeleton!: THREE.Skeleton;
  chains: Chain[] = [];

  constructor() {
    this.root = this.bone('root', null, [0, 0, 0]);
    this.bone('hips', 'root', J.hips);
    this.bone('spine', 'hips', J.spine);
    this.bone('chest', 'spine', J.chest);
    this.bone('neck', 'chest', J.neck);
    this.bone('head', 'neck', J.head);
    for (const [s, S] of [[1, 'L'], [-1, 'R']] as const) {
      this.bone('shoulder' + S, 'chest', J.shoulder(s));
      this.bone('upperArm' + S, 'shoulder' + S, J.upperArm(s));
      this.bone('lowerArm' + S, 'upperArm' + S, J.lowerArm(s));
      this.bone('hand' + S, 'lowerArm' + S, J.hand(s));
      // Sleeve carriers: follow the swing of the arm without its twist (posed by Springs)
      this.bone('sleeve_up' + S, 'shoulder' + S, J.upperArm(s)); this.bone('sleeve_fore' + S, 'sleeve_up' + S, J.lowerArm(s));
      for (const f of FINGERS) {
        const j = fingerJoints(s, f);
        for (let k = 0; k < 3; k++) this.bone(f.name.toLowerCase() + (k + 1) + S, k ? f.name.toLowerCase() + k + S : 'hand' + S, j[k]);
      }
      this.bone('upperLeg' + S, 'hips', J.upperLeg(s));
      this.bone('lowerLeg' + S, 'upperLeg' + S, J.lowerLeg(s));
      this.bone('foot' + S, 'lowerLeg' + S, J.foot(s));
      this.bone('toes' + S, 'foot' + S, J.toes(s));
      this.bone('eye' + S, 'head', headToWorld([eyeCentre[0] * s, eyeCentre[1], eyeCentre[2]]));
    }
    for (let c = 0; c < COAT_CHAINS; c++) this.chain('coat', c, 'hips', COAT_LEVELS.map((v) => coatPoint(c / (COAT_CHAINS - 1), v, 0)));
    for (const [s, S] of [[1, 'L'], [-1, 'R']] as const)
      for (let c = 0; c < SLEEVE_CHAINS; c++) this.chain(('sleeve' + S) as Chain['group'], c, 'sleeve_fore' + S, SLEEVE_LEVELS.map((v) => sleevePoint(s, v, (c / SLEEVE_CHAINS) * Math.PI * 2 * s, 0)));
    SASH_TAILS.forEach((_, k) => this.chain('sash', k, 'hips', [0, 0.33, 0.66, 1].map((t) => tailPoint(k, t, 0))));
    HAIR_BONES.forEach((h, k) => this.chain('hair', k, 'head', [h.root, h.tip]));
    // Attachment points for the sword
    this.bone('scabbard', 'hips', [0.152, 1.052, 0.112]);
  }
  private chain(group: Chain['group'], slot: number, parent: string, joints: V3[]) {
    const bones = joints.slice(0, -1).map((p, k) => { const n = `${group}_${slot}_${k}`; this.bone(n, k ? `${group}_${slot}_${k - 1}` : parent, p); return n; });
    this.chains.push({ group, bones, joints, slot });
  }
  /** p is in design space; bones live in warped (final) space. */
  bone(name: string, parent: string | null, p: V3) {
    p = warp(p);
    const b = new THREE.Bone();
    b.name = name;
    const q = parent ? this.bindPos[parent] : [0, 0, 0];
    b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (parent) this.bones[this.index[parent]].add(b);
    this.index[name] = this.bones.length;
    this.bones.push(b);
    this.bindPos[name] = p;
    return b;
  }
  get(name: string) { return this.bones[this.index[name]]; }
  /** Call once the inverse bind matrices exist. */
  stretchArms() {
    for (const S of ['L', 'R']) ['lowerArm', 'hand'].forEach((b, k) => this.get(b + S).position.multiplyScalar(ARM[k]));
    this.root.updateMatrixWorld(true);
  }
  finish() {
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.bones);
    this.stretchArms();
    return this.skeleton;
  }
}
