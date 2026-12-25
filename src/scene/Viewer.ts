import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Character } from '../character/Character';
import { hairColors, shared } from '../character/materials';
import { Animator } from '../animation/Animator';
import { Environment } from './environment';
import { Lighting } from './lights';
import { Post } from './post';
import { compileInSteps, drawOneByOne } from './prime';

export type View = 'front' | 'quarter' | 'left' | 'right' | 'back' | 'face';
/** azimuth (deg, 0 = in front, + = toward his left), height offset, distance, target height */
const WHITE = new THREE.Color(0xffffff);
export const VIEWS: Record<View, { az: number; el: number; d: number; y: number; turn?: number }> = {
  front: { az: -30, el: -7.6, d: 5.35, y: 0.862 }, quarter: { az: 30, el: -7.6, d: 5.35, y: 0.862, turn: 1.15 }, left: { az: 84, el: -6.5, d: 5.35, y: 0.862 },
  right: { az: -95, el: -6.5, d: 5.35, y: 0.862 }, back: { az: 168, el: -7.6, d: 5.35, y: 0.862, turn: -0.95 }, face: { az: -26, el: -5, d: 1.5, y: 1.75 },
};
export type Quality = 'auto' | 'high' | 'low';

export class Viewer {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(24, 1, 0.15, 220);
  controls: OrbitControls;
  env: Environment; lights: Lighting;
  character!: Character; animator!: Animator;
  autoRotate = false;
  headFollows = true;
  view: View | null = 'front';
  onView: (v: View | null, azimuth: number) => void = () => {};
  onFrame: (fps: number) => void = () => {};
  fps = 60;
  private post: Post;
  private fly: { t: number; d: number; from: THREE.Spherical; to: THREE.Spherical; a: THREE.Vector3; b: THREE.Vector3 } | null = null;
  private last = 0; private quality: Quality = 'auto'; private scale = 1; private slow = 0; private quick = 0;
  private skeletonHelper?: THREE.SkeletonHelper; private running = false; private w = 1; private h = 1;
  wide = 1;

  static renderer(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) { return new THREE.WebGLRenderer({ canvas, context, antialias: false, powerPreference: 'high-performance' }); }

  constructor(private host: HTMLElement, readonly renderer: THREE.WebGLRenderer) {
    const r = this.renderer;
    r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    r.domElement.setAttribute('aria-label', 'Interactive 3D view of the character. Drag to rotate, scroll to zoom, right-drag to pan.'); r.domElement.setAttribute('role', 'img'); r.domElement.tabIndex = 0;
    host.append(r.domElement);
    this.camera.layers.enable(1);
    this.lights = new Lighting(this.scene, r); this.env = new Environment(r, this.scene);
    this.controls = new OrbitControls(this.camera, r.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.07, minDistance: 0.7, maxDistance: 10, maxPolarAngle: Math.PI * 0.56, minPolarAngle: 0.25, rotateSpeed: 0.7, zoomSpeed: 0.8, panSpeed: 0.6 });
    this.controls.addEventListener('start', () => { this.fly = null; this.view = null; this.onView(null, this.azimuth); });
    this.post = new Post(r);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize(); this.jump('front');
  }
  attach(c: Character, a: Animator) {
    this.character = c; this.animator = a; this.scene.add(c.root); this.setInk(true);
  }

  /**
   * Compile shaders and upload everything in the background. The scene target must be bound, or the wrong variants are built.
   * Drivers finish a shader only when it first draws, so each object is then drawn once by itself, waiting for the GPU in between without holding the page.
   */
  async warmUp() {
    await Promise.all([this.env.ready, this.lights.ready]); const r = this.renderer;
    if (this.character) { this.animator.update(0); this.env.update(0, this.camera, this.azimuth, this.feet); this.lights.update(this.azimuth, this.camera, this.env.moonSide); }
    await compileInSteps(r, this.scene, this.camera, this.post.scene); await this.post.warmUp();
    if (this.character) await drawOneByOne(r, this.scene, this.camera, this.post.scene, this.env.ground);
  }

  get azimuth() { const d = this.camera.position.clone().sub(this.controls.target); return Math.atan2(d.x, d.z); }
  /** Framing distance grows on narrow screens so the whole figure stays visible. */
  private fit(d: number, face: boolean) { const a = this.w / this.h; return face ? d * Math.max(1, 0.62 / a) : d * Math.max(1, (0.62 / a) * 1.0); }
  private place(v: View): [THREE.Spherical, THREE.Vector3] {
    const q = VIEWS[v], s = new THREE.Spherical(this.fit(q.d, v === 'face'), Math.PI / 2 - THREE.MathUtils.degToRad(q.el), THREE.MathUtils.degToRad(q.az)), t = new THREE.Vector3(0, q.y, 0);
    if (v === 'face' && this.character) { const h = this.character.rig.get('head').getWorldPosition(new THREE.Vector3()); t.set(h.x, h.y + 0.075, h.z + 0.02); }
    return [s, t];
  }
  jump(v: View) { const [s, t] = this.place(v); this.controls.target.copy(t); this.camera.position.setFromSpherical(s).add(t); this.controls.update(); this.view = v; }
  go(v: View) {
    const [to, b] = this.place(v), from = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    // Shortest way round
    let d = to.theta - from.theta; d = Math.atan2(Math.sin(d), Math.cos(d)); to.theta = from.theta + d;
    this.fly = { t: 0, d: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.01 : 1.05, from, to, a: this.controls.target.clone(), b };
    this.view = v; this.onView(v, this.azimuth);
  }

  setQuality(q: Quality) {
    this.quality = q; this.scale = q === 'low' ? 0.7 : 1; const hi = q !== 'low';
    this.env.setReflectionSize(hi ? 768 : 384);
    this.lights.key.shadow.mapSize.setScalar(hi ? 2048 : 1024); this.lights.key.shadow.map?.dispose(); this.lights.key.shadow.map = null as never;
    this.resize();
  }
  resize() {
    this.w = Math.max(1, this.host.clientWidth); this.h = Math.max(1, this.host.clientHeight);
    this.camera.aspect = this.w / this.h; this.camera.updateProjectionMatrix();
    const pr = Math.min(devicePixelRatio, this.quality === 'high' ? 2 : 1.5) * this.scale;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(this.w, this.h); const px = this.renderer.getDrawingBufferSize(new THREE.Vector2()); this.post.setSize(px.x, px.y, this.quality === 'low' ? 0 : 4);
  }
  /** Auto quality: trade resolution for frame rate, with hysteresis. */
  private adapt(dt: number) {
    this.fps += (1 / Math.max(dt, 1e-3) - this.fps) * 0.05;
    if (this.quality !== 'auto') return;
    this.slow = this.fps < 44 ? this.slow + dt : 0; this.quick = this.fps > 57 ? this.quick + dt : 0;
    if (this.slow > 1.5 && this.scale > 0.6) { this.scale = Math.max(0.6, this.scale - 0.12); this.slow = 0; this.resize(); }
    else if (this.quick > 9 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.08); this.quick = 0; this.resize(); }
  }

  setWireframe(on: boolean) { for (const m of Object.values(this.character.materials)) m.wireframe = on; this.character.setInk(!on && this.inkOn); }
  private inkOn = true;
  setInk(on: boolean) { this.inkOn = on; this.character.setInk(on); }
  setSkeleton(on: boolean) {
    if (on && !this.skeletonHelper) {
      const h = (this.skeletonHelper = new THREE.SkeletonHelper(this.character.rig.root)), m = h.material as THREE.LineBasicMaterial;
      m.depthTest = false; m.transparent = true; m.opacity = 0.9; m.toneMapped = false; h.renderOrder = 50; h.layers.set(1); this.scene.add(h);
      h.setColors(new THREE.Color(0xff9ec4), new THREE.Color(0xb9a4ff));
    }
    if (this.skeletonHelper) this.skeletonHelper.visible = on;
  }

  start() { if (this.running) return; this.running = true; this.last = performance.now(); this.renderer.setAnimationLoop((t) => { const dt = Math.min(0.1, (t - this.last) / 1000); this.last = t; this.frame(Math.max(0, dt)); this.adapt(dt); this.onFrame(this.fps); }); }
  stop() { this.running = false; this.renderer.setAnimationLoop(null); }

  private tick = 0;
  private feet = [new THREE.Vector3(), new THREE.Vector3()];
  /** While a GLB is written the figure is stripped to what the file needs, so the last picture stays up. */
  private exporting = false;
  frame(dt: number) {
    if (this.exporting) return;
    if (this.fly) {
      const f = this.fly; f.t = Math.min(1, f.t + dt / f.d); const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      const s = new THREE.Spherical(THREE.MathUtils.lerp(f.from.radius, f.to.radius, e), THREE.MathUtils.lerp(f.from.phi, f.to.phi, e), THREE.MathUtils.lerp(f.from.theta, f.to.theta, e));
      this.controls.target.lerpVectors(f.a, f.b, e); this.camera.position.setFromSpherical(s).add(this.controls.target); if (f.t >= 1) this.fly = null;
    } else if (this.autoRotate) { const o = this.camera.position.clone().sub(this.controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.35); this.camera.position.copy(this.controls.target).add(o); }
    this.controls.target.clamp(new THREE.Vector3(-1.2, 0.1, -1.2), new THREE.Vector3(1.2, 2, 1.2));
    this.controls.update();
    this.camera.position.y = Math.max(0.06, this.camera.position.y); this.camera.updateMatrixWorld();
    const az = this.azimuth;
    if (this.character) {
      this.animator.gaze = this.headFollows ? this.camera.position : null; this.animator.turn = (this.headFollows && this.view && VIEWS[this.view].turn) || null; this.animator.update(dt); this.character.root.updateMatrixWorld(true);
      this.character.rig.get('footL').getWorldPosition(this.feet[0]); this.character.rig.get('footR').getWorldPosition(this.feet[1]);
      // Ink keeps a steady apparent weight as the camera moves
      const d = this.camera.position.distanceTo(this.controls.target); const px = this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(12)) * d); shared.outline.value = Math.max(THREE.MathUtils.clamp(d / 4.2, 0.28, 1.25), 1.35 / px / 0.0016);
      this.character.eyelight.color.set(0x24110c).lerp(WHITE, THREE.MathUtils.smoothstep(px, 550, 1300));
    }
    this.env.update(dt, this.camera, az, this.feet); this.lights.update(az, this.camera, this.env.moonSide);
    // Low quality refreshes the shadow map and the floor reflection on alternate frames.
    const low = this.quality === 'low'; this.tick ^= 1;
    this.renderer.shadowMap.autoUpdate = !low; if (low && this.tick) this.renderer.shadowMap.needsUpdate = true;
    this.env.reflectNow = !low || !this.tick;
    this.renderer.info.reset(); this.post.render(this.scene, this.camera, this.camera.position.distanceTo(this.controls.target), this.renderer.toneMappingExposure);
    this.onView(this.view, az);
  }

  /** Binary glTF with skeleton, skin weights, blink shape and every clip. */
  async exportGLB(): Promise<ArrayBuffer> {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const c = this.character, was = this.animator.playing; this.animator.playing = false; this.exporting = true;
    const vis = c.inks.map((o) => o.visible); c.inks.forEach((o) => (o.visible = false));
    // The coat's view-dependent shapes mean nothing outside this viewer: export its rest shape alone.
    const hang = c.rig.root.userData.hang, hung = c.meshes.filter((m) => hang && m.morphTargetInfluences === hang); hung.forEach((m) => (m.morphTargetInfluences = undefined)); c.eyelight.color.copy(WHITE);
    const hair = c.meshes.find((m) => m.name === 'hair')!.geometry, data = hair.attributes.color; hair.setAttribute('color', hairColors(hair));
    try { return (await new GLTFExporter().parseAsync(c.root, { binary: true, onlyVisible: true, animations: Object.values(this.animator.clips), maxTextureSize: 2048 })) as ArrayBuffer; }
    finally { this.exporting = false; hair.setAttribute('color', data); hung.forEach((m) => (m.morphTargetInfluences = hang)); c.inks.forEach((o, k) => (o.visible = vis[k])); this.animator.playing = was; }
  }
  async screenshot(): Promise<Blob> { this.frame(0); return new Promise((ok, no) => this.renderer.domElement.toBlob((b) => (b ? ok(b) : no(new Error('The browser returned an empty image'))), 'image/png')); }
}
