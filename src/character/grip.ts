import * as THREE from 'three';
import { handFrame } from './spec';

const v = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);
/** Rotation taking the sword frame (Y = blade, Z = edge) onto given directions. */
export function swordQuat(blade: THREE.Vector3, edge: THREE.Vector3) {
  const y = blade.clone().normalize(), x = new THREE.Vector3().crossVectors(y, edge).normalize(), z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
/** Fist centre in hand-local (fingers, thumb, back) metres. */
const FIST = [0.101, 0.0, -0.034];
function attach(side: number, along: number) {
  const f = handFrame(side), d = v(f.d), b = v(f.b), c = v(f.c);
  const blade = b.clone().multiplyScalar(0.94).addScaledVector(d, 0.3).normalize();
  const edge = d.clone().multiplyScalar(0.94).addScaledVector(b, -0.3).addScaledVector(c, 0.0);
  const pos = new THREE.Vector3().addScaledVector(d, FIST[0]).addScaledVector(b, FIST[1]).addScaledVector(c, FIST[2]).addScaledVector(blade, along);
  return { pos, quat: swordQuat(blade, edge) };
}
const R = attach(-1, 0.066), L = attach(1, 0.2), L0 = attach(1, 0);
/** Left-hand wrist placement for gripping a rod at `at`, thumb toward `axis`, fingers toward `fingers`. */
export function leftGrip(at: THREE.Vector3, axis: THREE.Vector3, fingers: THREE.Vector3) {
  const q = swordQuat(axis, fingers).multiply(L0.quat.clone().invert());
  return { p: at.clone().sub(L0.pos.clone().applyQuaternion(q)), q };
}
export const GRIP = {
  /** sword frame relative to the right hand bone */
  pos: R.pos, quat: R.quat,
  /** sword frame relative to the left hand bone when gripping near the pommel */
  leftPos: L.pos, leftQuat: L.quat,
  sayaRest: swordQuat(new THREE.Vector3(0.28, -0.72, -0.63), new THREE.Vector3(0.1, 0.65, -0.72)),
};
