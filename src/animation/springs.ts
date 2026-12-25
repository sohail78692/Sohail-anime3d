import * as THREE from 'three';
import type { Rig, Chain } from '../character/skeleton';
import { armDir } from '../character/spec';
import { COAT_CHAINS, WORN } from '../character/parts/garment';

const V = THREE.Vector3;
// The skeleton's world matrices are always fresh inside update(), so they are read directly instead of walking up to the root again
const P0 = new V(), S0 = new V();
const posOf = (o: THREE.Object3D, v: THREE.Vector3) => v.setFromMatrixPosition(o.matrixWorld);
const rotOf = (o: THREE.Object3D, q: THREE.Quaternion) => (o.matrixWorld.decompose(P0, q, S0), q);
interface Node { p: THREE.Vector3; prev: THREE.Vector3; goal: THREE.Vector3; len: number }
interface Strand { chain: Chain; bones: THREE.Bone[]; parent: THREE.Object3D; nodes: Node[]; local: THREE.Vector3[]; rest: THREE.Vector3[]; stiff: number; drag: number; grav: number; wind: number; radius: number; /** gravity as felt by the authored shape, parent space; null = hangs freely */ hang: THREE.Vector3 | null }
interface Capsule { a: THREE.Vector3; b: THREE.Vector3; r: number; from: string; to: string; la: THREE.Vector3; lb: THREE.Vector3; groups: string }

const TUNE: Record<string, [stiff: number, drag: number, grav: number, wind: number]> = {
  coat: [0.055, 0.045, 2.6, 1], sleeveL: [0.2, 0.09, 2.2, 0.35], sleeveR: [0.2, 0.09, 2.2, 0.35], sash: [0.05, 0.05, 5, 0.6], hair: [0.26, 0.12, 0, 0.3],
};

/** Verlet strands with side links and capsule collision. Drives every cloth and hair bone. */
export class Springs {
  strands: Strand[] = [];
  private links: [Node, Node, number][] = [];
  private caps: Capsule[] = [];
  private acc = 0;
  private time = 0;
  wind = 1;
  enabled = true;

  constructor(private rig: Rig) {
    for (const c of rig.chains) {
      const bones = c.bones.map((b) => rig.get(b)), t = TUNE[c.group], j = c.joints.map((p) => new V(...p));
      this.strands.push({
        chain: c, bones, parent: bones[0].parent!, stiff: t[0], drag: t[1], grav: t[2], wind: t[3], radius: c.group === 'coat' ? 0.016 : 0.01,
        hang: c.group === 'coat' ? new V(0, -1, 0) : c.group === 'sleeveL' || c.group === 'sleeveR' ? new V(0, -1, 0).applyAxisAngle(new V(0, 0, 1), (c.group === 'sleeveL' ? 1 : -1) * WORN) : null,
        nodes: j.slice(1).map((p, k) => ({ p: p.clone(), prev: p.clone(), goal: p.clone(), len: p.distanceTo(j[k]) })),
        local: j.slice(1).map((p, k) => p.clone().sub(j[k])), rest: j.slice(1).map((p, k) => p.clone().sub(j[k]).normalize()),
      });
    }
    const by = (g: string) => this.strands.filter((s) => s.chain.group === g);
    for (const [g, wrap] of [['coat', false], ['sleeveL', true], ['sleeveR', true]] as const) {
      const l = by(g);
      l.forEach((s, k) => { const n = l[k + 1] ?? (wrap ? l[0] : null); if (n) s.nodes.forEach((q, i) => this.links.push([q, n.nodes[i], q.p.distanceTo(n.nodes[i].p)])); });
    }
    const cap = (from: string, to: string, r: number, groups: string, la: [number, number, number] = [0, 0, 0], lb: [number, number, number] = [0, 0, 0]) => this.caps.push({ a: new V(), b: new V(), r, from, to, la: new V(...la), lb: new V(...lb), groups });
    for (const S of ['L', 'R']) {
      cap('upperLeg' + S, 'lowerLeg' + S, 0.128, 'coat', [0, -0.06, 0]);
      cap('lowerLeg' + S, 'foot' + S, 0.12, 'coat', [0, 0, 0], [0, 0.12, 0]);
      cap('upperLeg' + S, 'lowerLeg' + S, 0.15, 'sash', [0, 0.02, 0]);
      cap('hips', 'hips', 0.14, 'sash', [-0.07, -0.1, 0], [0.09, -0.1, 0]);
      cap('lowerArm' + S, 'hand' + S, 0.055, 'sleeve' + S);
    }
    this.reset();
  }

  /** Snap every strand to its rest shape under the current pose. */
  reset() {
    for (const s of this.strands) for (const b of s.bones) b.quaternion.identity();
    this.carrySleeves();
    this.rig.root.updateMatrixWorld(true);
    for (const s of this.strands) s.nodes.forEach((n, k) => {
      const w = k + 1 < s.bones.length ? s.bones[k + 1].getWorldPosition(new V()) : s.bones[k].localToWorld(s.local[k].clone());
      n.p.copy(w); n.prev.copy(w); n.goal.copy(w);
    });
  }

  private step(dt: number) {
    this.time += dt;
    const T = this.time, w = this.wind, dt2 = dt * dt, d = new V(), root = new V(), g = new V(), q = new THREE.Quaternion();
    const gust = (0.62 + 0.38 * Math.sin(T * 0.7) * Math.sin(T * 0.43 + 1)) * w;
    for (const s of this.strands) {
      posOf(s.bones[0], root); rotOf(s.parent, q);
      // The authored shape already hangs and blows as painted, so only the change in pull and wind is added.
      g.set(0, -1, 0); if (s.hang) g.sub(d.copy(s.hang).applyQuaternion(q));
      const still = s.hang ? 0 : 1, lull = s.chain.group === 'coat' ? w - 1 : 0;
      let prev = root; const goal = root.clone();
      s.nodes.forEach((n, k) => {
        // Goal: the rest shape carried rigidly by the parent bone
        goal.add(d.copy(s.local[k]).applyQuaternion(q)); n.goal.copy(goal);
        const vel = d.copy(n.p).sub(n.prev).multiplyScalar(1 - s.drag); n.prev.copy(n.p); n.p.add(vel);
        const ph = s.chain.slot * 0.55 + k * 0.7;
        n.p.addScaledVector(g, s.grav * dt2);
        const f = gust * s.wind * (k + 1) * dt2;
        n.p.x += f * (-1.5 * still + 0.9 * Math.sin(T * 2.3 + ph)); n.p.z += f * (-0.75 * still + 0.9 * Math.sin(T * 1.9 + ph * 1.3)); n.p.y += f * 0.5 * Math.sin(T * 3.1 + ph);
        if (lull) { n.p.x += lull * (k + 1) * dt2 * 1.2; n.p.z -= lull * (k + 1) * dt2 * 2.6; }
        n.p.lerp(n.goal, s.stiff / (1 + k * 0.55));
        d.copy(n.p).sub(prev).setLength(n.len); n.p.copy(prev).add(d); prev = n.p;
      });
    }
    for (let it = 0; it < 2; it++) {
      for (const [a, b, l] of this.links) {
        d.copy(b.p).sub(a.p); const m = d.length() || 1e-6, lo = l * 0.55, hi = l * 1.12;
        const e = m > hi ? m - hi : m < lo ? m - lo : 0;
        if (e) { d.multiplyScalar((e / m) * 0.5); a.p.add(d); b.p.sub(d); }
      }
      this.collide(); this.drape(); this.sweep();
      for (const s of this.strands) { posOf(s.bones[0], root); let prev = root; for (const n of s.nodes) { d.copy(n.p).sub(prev).setLength(n.len); n.p.copy(prev).add(d); prev = n.p; } }
    }
  }
  private collide() {
    const ab = new V(), ap = new V(), c = new V();
    for (const k of this.caps) {
      k.a.copy(k.la).applyMatrix4(this.rig.get(k.from).matrixWorld); k.b.copy(k.lb).applyMatrix4(this.rig.get(k.to).matrixWorld);
      ab.copy(k.b).sub(k.a); const L2 = ab.lengthSq() || 1e-9;
      for (const s of this.strands) {
        if (s.chain.group !== k.groups) continue;
        for (const n of s.nodes) {
          const t = THREE.MathUtils.clamp(ap.copy(n.p).sub(k.a).dot(ab) / L2, 0, 1);
          c.copy(k.a).addScaledVector(ab, t); ap.copy(n.p).sub(c);
          const r = k.r + s.radius, m = ap.length();
          if (m < r && m > 1e-6) n.p.copy(c).addScaledVector(ap, r / m);
        }
      }
    }
  }
  /** The coat drapes over the scabbard: nodes near it are kept on its outer side. */
  private drape() {
    const sc = this.rig.get('scabbard'), a = new V(0, 0, 0).applyMatrix4(sc.matrixWorld), ab = this.sayaTip.clone().applyMatrix4(sc.matrixWorld).sub(a), L2 = ab.lengthSq();
    const hips = posOf(this.rig.get('hips'), new V()), c = new V(), out = new V(), d = new V(), side = new V();
    // A sleeve swung across the body slides over the scabbard mouth and the hilt
    const hilt = d.copy(a).addScaledVector(ab, -0.36).clone(), run = ab.clone().multiplyScalar(0.62), R2 = run.lengthSq();
    if (this.tuck < 0.5) for (const s of this.strands) if (s.chain.group === 'sleeveL') for (const n of s.nodes) {
      const t = THREE.MathUtils.clamp(d.copy(n.p).sub(hilt).dot(run) / R2, 0, 1); c.copy(hilt).addScaledVector(run, t); d.copy(n.p).sub(c);
      const m = d.length(); if (m < 0.055 && m > 1e-5) n.p.copy(c).addScaledVector(d, 0.055 / m);
    }
    // The strips turned out along the front edges lie in front of the scabbard already
    for (const s of this.strands) if (s.chain.group === 'coat' && s.chain.slot > 0 && s.chain.slot < COAT_CHAINS - 2) for (const n of s.nodes) {
      const t = THREE.MathUtils.clamp(d.copy(n.p).sub(a).dot(ab) / L2, 0, 1.04);
      c.copy(a).addScaledVector(ab, t); out.copy(c).sub(hips); out.y = 0; out.normalize();
      d.copy(n.p).sub(c); const o = d.dot(out), lat = side.copy(d).addScaledVector(out, -o).length();
      const want = 0.022 * (1 - lat / 0.1);
      if (lat < 0.1 && o < want && o > -0.32) n.p.addScaledVector(out, (want - o) * (1 - (lat / 0.1) ** 2));
    }
  }
  /** 0..1: how far the coat front is swept behind the pocketed hand */
  tuck = 0;
  private sweep() {
    if (this.tuck < 0.01) return;
    const h = new V(0.03, -0.03, 0).applyMatrix4(this.rig.get('handL').matrixWorld), q = rotOf(this.rig.get('hips'), new THREE.Quaternion()), back = new V(0.86, 0, -0.5).applyQuaternion(q), d = new V();
    for (const s of this.strands) if (s.chain.group === 'coat' && s.chain.slot >= COAT_CHAINS - 4) for (const n of s.nodes) {
      const dy = Math.abs(n.p.y - h.y); if (dy > 0.3) continue;
      const o = d.copy(n.p).sub(h).dot(back), want = 0.1 * (1 - dy / 0.42) * this.tuck;
      if (o < want) n.p.addScaledVector(back, (want - o) * 0.9);
    }
  }
  sayaTip = new V(0, 0.75, 0);
  /** Wide sleeves follow the direction of the arm, not its twist, and lag behind a bent elbow. */
  private carrySleeves() {
    const I = new THREE.Quaternion();
    for (const [s, S] of [[1, 'L'], [-1, 'R']] as const) {
      const d0 = new V(...armDir(s)), up = this.rig.get('sleeve_up' + S), fore = this.rig.get('sleeve_fore' + S), qu = this.rig.get('upperArm' + S).quaternion;
      const f = d0.clone().applyQuaternion(this.rig.get('lowerArm' + S).quaternion).applyQuaternion(qu);
      up.quaternion.setFromUnitVectors(d0, d0.clone().applyQuaternion(qu));
      const q = new THREE.Quaternion().setFromUnitVectors(d0, f.applyQuaternion(up.quaternion.clone().invert())), a = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
      fore.quaternion.slerpQuaternions(I, q, a < 1e-4 ? 0 : (a - 0.75 * Math.tanh(a / 0.75)) / a);
    }
  }
  /** While he stands, the coat hangs as each painting shows it: seen from his right front, or from behind. */
  private hang() {
    const r = this.rig.root.userData, s = THREE.MathUtils.smoothstep, eye = r.eye ?? 0, back = 1 - s(Math.abs(Math.atan2(Math.sin(eye - Math.PI), Math.cos(eye - Math.PI))), 0.3, 2);
    if (r.hang) { r.hang[0] = this.tuck * (1 - back) * s(-Math.sin(eye), -0.4, 0.4); r.hang[1] = this.tuck * back; }
  }
  update(dt: number) {
    this.hang();
    for (const s of this.strands) for (const b of s.bones) b.quaternion.identity();
    this.carrySleeves();
    this.rig.root.updateMatrixWorld(true);
    if (!this.enabled) return;
    const h = 1 / 60;
    this.acc = Math.min(this.acc + dt, h * 3);
    while (this.acc >= h) { this.step(h); this.acc -= h; }
    const pq = new THREE.Quaternion(), dir = new V(), o = new V();
    for (const s of this.strands) {
      rotOf(s.parent, pq); posOf(s.bones[0], o);
      let prev = o;
      s.nodes.forEach((n, k) => {
        dir.copy(n.p).sub(prev).normalize().applyQuaternion(pq.clone().invert());
        const q = new THREE.Quaternion().setFromUnitVectors(s.rest[k], dir);
        s.bones[k].quaternion.copy(q); pq.multiply(q); prev = n.p;
      });
      s.bones[0].updateMatrixWorld(true);
    }
  }
}
