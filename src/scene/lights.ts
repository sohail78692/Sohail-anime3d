import * as THREE from 'three';
import { shared } from '../character/materials';
import { pause } from '../core/pause';
import { filterEnvironment } from './prime';

export interface LightPreset { key: number; keyI: number; sky: number; ground: number; fill: number; rim: number; rimI: number; exposure: number }
export const LIGHT_PRESETS: Record<string, LightPreset> = {
  Moonlit: { key: 0xfff1ea, keyI: 2.5, sky: 0xb0a7b8, ground: 0x4a4046, fill: 1.2, rim: 0xc9b4c4, rimI: 1.7, exposure: 1.0 },
  Studio: { key: 0xffffff, keyI: 2.8, sky: 0xc4c4cc, ground: 0x6a686e, fill: 1.3, rim: 0xf2eff5, rimI: 1.5, exposure: 1.05 },
  Ember: { key: 0xffc08a, keyI: 2.7, sky: 0x8a6a94, ground: 0x5e3022, fill: 1.1, rim: 0xff9a62, rimI: 2.1, exposure: 1.0 },
  Blossom: { key: 0xffe2ea, keyI: 2.5, sky: 0xc09ac0, ground: 0x5c3448, fill: 1.25, rim: 0xff9cc8, rimI: 2.0, exposure: 1.02 },
};

/** Key and fill lights on a rig that can travel with the camera. The rim is an edge line drawn in post, stronger on the moon side. */
export class Lighting {
  key = new THREE.DirectionalLight();
  hemi = new THREE.HemisphereLight();
  follow = true;
  /** degrees */
  angle = -32; height = 38;
  private az = 0;
  /** resolves once the reflection map is filtered */
  readonly ready: Promise<void>;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    const k = this.key; k.castShadow = true; k.shadow.mapSize.set(1536, 1536); k.shadow.bias = -0.0009; k.shadow.normalBias = 0.012;
    const c = k.shadow.camera; c.left = c.bottom = -1.25; c.right = c.top = 1.25; c.near = 1; c.far = 9; k.target.position.set(0, 0.95, 0);
    scene.add(k, k.target, this.hemi);
    this.ready = this.env(); this.apply(LIGHT_PRESETS.Moonlit);
  }
  /** Small soft-box scene for reflections on steel, lacquer and eyes. */
  private async env() {
    await pause();
    const s = new THREE.Scene(), p = new THREE.PMREMGenerator(this.renderer);
    s.background = new THREE.Color(0x0d0c15);
    const card = (w: number, h: number, x: number, y: number, z: number, col: number, i: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    card(3, 5, -5, 3, 4, 0xfff4ee, 7); card(1.2, 7, 5, 1, 2.5, 0xcfc4ff, 5); card(6, 1.4, 0, 6, -2, 0xb9aef0, 4); card(1.6, 5, -4, 1, -5, 0xc9b8ff, 5); card(1.6, 5, 4.5, 2, -4, 0xffb9d6, 3); card(14, 14, 0, -5, 0, 0x1a1826, 1);
    this.scene.environment = await filterEnvironment(this.renderer, p, s, 0.03); p.dispose();
  }
  apply(p: LightPreset) {
    this.key.color.set(p.key); this.key.intensity = p.keyI; this.hemi.color.set(p.sky); this.hemi.groundColor.set(p.ground); this.hemi.intensity = p.fill;
    this.rimAmount = p.rimI; shared.rimColor.value.set(p.rim); this.renderer.toneMappingExposure = p.exposure;
    this.scene.environmentIntensity = 0.32 + 0.16 * p.fill;
  }
  private rimV = 1.7;
  set rimAmount(v: number) { this.rimV = v; shared.rimPower.value = v / 1.7; }
  get rimAmount() { return this.rimV; }
  /** @param moonSide -1 left, +1 right */
  update(azimuth: number, cam: THREE.Camera, moonSide = -1) {
    if (this.follow) this.az = azimuth;
    const r = this.az + THREE.MathUtils.degToRad(this.angle), e = THREE.MathUtils.degToRad(this.height), d = 5;
    this.key.position.set(Math.sin(r) * Math.cos(e) * d, 1 + Math.sin(e) * d, Math.cos(r) * Math.cos(e) * d);
    const b = this.az + THREE.MathUtils.degToRad(148), c = Math.cos(0.63); shared.backDir.value.set(Math.sin(b) * c, Math.sin(0.63), Math.cos(b) * c).transformDirection(cam.matrixWorldInverse);
    // Screen direction the edge light comes from
    shared.rimDir.value.set(moonSide * 0.86, 0.5, 0).normalize();
  }
}
