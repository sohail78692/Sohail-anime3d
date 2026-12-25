import * as THREE from 'three';
import type { Geo } from './geo';
import { V3, clamp, dot, sub, sstep } from './math';

/** Sparse influence list: [boneIndex, weight] pairs. */
export type Infl = [number, number][];
export type Skinner = (p: V3, i: number) => Infl;

/** Blend along a joint chain. bones[k] owns the segment joints[k] -> joints[k+1]. */
export function chainWeights(p: V3, joints: V3[], bones: number[], blend: number[]): Infl {
  const out: Infl = [];
  let remain = 1;
  for (let k = bones.length - 1; k > 0; k--) {
    // Signed distance past joint k along the bisecting axis.
    const a = sub(joints[k], joints[k - 1]), b = sub(joints[Math.min(k + 1, joints.length - 1)], joints[k]);
    const ax: V3 = [a[0] + b[0], a[1] + b[1], a[2] + b[2]], l = Math.hypot(...ax) || 1;
    const d = dot(sub(p, joints[k]), ax) / l;
    const w = sstep(-blend[k], blend[k], d) * remain;
    if (w > 1e-4) out.push([bones[k], w]);
    remain -= w;
    if (remain < 1e-4) return out;
  }
  out.push([bones[0], remain]);
  return out;
}
/** Blend two influence lists. */
export function mixInfl(a: Infl, b: Infl, t: number): Infl {
  t = clamp(t);
  if (t <= 0) return a;
  if (t >= 1) return b;
  const m = new Map<number, number>();
  for (const [i, w] of a) m.set(i, (m.get(i) ?? 0) + w * (1 - t));
  for (const [i, w] of b) m.set(i, (m.get(i) ?? 0) + w * t);
  return [...m];
}

export function applySkin(g: THREE.BufferGeometry, src: Geo, f: Skinner) {
  const n = src.count, idx = new Uint16Array(n * 4), wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const l = f(src.P(i), i).filter((q) => q[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = l.reduce((a, b) => a + b[1], 0) || 1;
    l.forEach(([b, w], k) => { idx[i * 4 + k] = b; wt[i * 4 + k] = w / s; });
    if (!l.length) wt[i * 4] = 1;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(wt, 4));
  return g;
}
