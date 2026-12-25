import * as THREE from 'three';
import { Rig } from './skeleton';
import type { PartData } from './parts';
import { AnimeOpt, anime, inkMaterial } from './materials';
import { CHIN, H, PAL, RAISE } from './spec';
import { GRIP } from './grip';

export type Layer = 'coat' | 'katana' | 'hair' | 'body';

/** Skinned parts are never culled; without this the renderer would pose every vertex on the CPU to find their centre. */
const WHOLE = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.6);

export class Character {
  root = new THREE.Group();
  rig = new Rig();
  /** sword mesh group; parented to the scabbard or the hand */
  katana = new THREE.Group();
  grip = new THREE.Group();
  meshes: THREE.Mesh[] = [];
  inks: THREE.Mesh[] = [];
  /** Catch-light in the eyes. The viewer fades it to the iris colour when it gets smaller than a pixel. */
  readonly eyelight = new THREE.MeshBasicMaterial({ color: 0xffffff });
  materials: Record<string, THREE.MeshPhysicalMaterial>;
  private blinkers: THREE.Mesh[] = [];
  private layers: Record<string, THREE.Object3D[]> = { coat: [], katana: [], hair: [], body: [], outfit: [], skin: [] };
  triangles = 0;

  static async build(parts: Map<string, PartData>, art: Map<string, THREE.Texture>, tick: () => Promise<void>) { const c = new Character(art); await tick(); await c.assemble(parts, tick); return c; }

  private constructor(art: Map<string, THREE.Texture>) {
    const paint = (n: string) => { const t = art.get(n); if (!t) throw new Error(`Missing texture: ${n}`); return t; };
    this.rig.finish();
    this.root.add(this.rig.root);
    const weave = paint('weave'), leather = paint('leather');
    const fabric = (color: number | undefined, map?: THREE.Texture, o: AnimeOpt = {}) =>
      anime({ ...(color !== undefined ? { color } : {}), map: map ?? null, roughness: 0.86, specularIntensity: 0.35 }, { toon: 0.7, ramp: [0.0, 0.42], rim: 0.8, rimExp: 2.8, lift: 1.0, micro: [weave, 34, 0.00016], ...o });
    this.materials = {
      skin: anime({ color: 0xf4cbbd, roughness: 0.75, map: paint('face') }, { rim: 0, ramp: [-0.06, 0.02], flat: { shade: [0.45, 0.27, 0.275], face: [CHIN[1] + RAISE, CHIN[2], H], rim: 0.95 } }),
      hand: anime({ color: 0xf4c8b8, roughness: 0.75 }, { rim: 0, ramp: [0.06, 0.14], flat: { shade: [0.45, 0.27, 0.275], rim: 0.6 } }),
      line: anime({ color: 0x120d0e, roughness: 0.9 }, { rim: 0, flat: { shade: [1, 1, 1] } }),
      mouth: anime({ color: 0x3a1a1b, roughness: 0.9 }, { rim: 0, flat: { shade: [1, 1, 1] } }),
      eye: anime({ map: paint('eye'), roughness: 0.6 }, { rim: 0, flat: { shade: [1, 1, 1] } }),
      hair: anime({ color: 0xffffff, roughness: 0.9, specularIntensity: 0.05 }, { toon: 0.6, rim: 0, strand: 1 }),
      scalp: anime({ color: 0x1b171c, roughness: 0.95, specularIntensity: 0.15 }, { rim: 0.25, micro: [paint('skin'), 90, 0.0004] }),
      coat: fabric(undefined, paint('coat'), { rim: 0.85, rimExp: 4 }),
      sleeve: fabric(undefined, paint('sleeve'), { rim: 0.85, rimExp: 4 }), sleeveR: fabric(undefined, paint('sleeveR'), { rim: 0.85, rimExp: 4 }),
      collar: fabric(undefined, paint('collar'), { rim: 0.85, rimExp: 4 }),
      lining: fabric(undefined, paint('lining'), { rim: 0.12, painted: 1 }), sleeveLining: fabric(undefined, paint('sleeveLining'), { rim: 0.15, painted: 1 }),
      shirt: fabric(PAL.shirt, undefined, { rim: 0.4 }),
      trousers: anime({ color: 0x211d25, map: paint('trousers'), roughness: 0.95, specularIntensity: 0.12 }, { toon: 0.85, ramp: [-0.45, 0.12], painted: 0.8, facet: 0.9, rim: 1.05, rimExp: 5, micro: [weave, 26, 0.0001] }),
      sash: anime({ color: 0xffffff, map: paint('sash'), roughness: 0.95, specularIntensity: 0.12 }, { toon: 0.8, ramp: [-0.4, 0.15], painted: 0.7, rim: 0.35, micro: [weave, 34, 0.00012] }),
      shirtCloth: anime({ color: 0x18151a, map: paint('shirt'), roughness: 0.95, specularIntensity: 0.12 }, { toon: 0.85, ramp: [-0.45, 0.12], painted: 0.8, rim: 0.5, rimExp: 3.2, micro: [weave, 34, 0.0001] }),
      leatherW: anime({ color: PAL.leatherWhite, roughness: 0.62, specularIntensity: 0.3 }, { toon: 0.9, ramp: [-0.12, 0.0], painted: 0.7, rim: 0.2, micro: [leather, 14, 0.00003] }),
      leatherB: anime({ color: PAL.leatherBlack, roughness: 0.52, specularIntensity: 0.4 }, { toon: 0.85, ramp: [0.12, 0.22], rim: 0.4, micro: [leather, 14, 0.00004] }),
      rubber: anime({ color: PAL.rubber, roughness: 0.75, specularIntensity: 0.2 }, { toon: 0.9, ramp: [-0.12, 0.0], painted: 0.7, rim: 0.15 }),
      outsole: anime({ color: PAL.outsole, roughness: 0.85 }, { rim: 0.2 }),
      lace: anime({ color: 0x37333c, roughness: 0.85, specularIntensity: 0.3 }, { toon: 0.9, ramp: [0.1, 0.25], rim: 0.35 }),
      tongue: anime({ map: paint('tongue'), roughness: 0.65, specularIntensity: 0.25 }, { toon: 0.9, ramp: [-0.12, 0.0], painted: 0.8, rim: 0.2 }),
      steel: ((map) => anime({ map, color: 0xc6c3ca, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.12, metalness: 0.1, roughness: 0.55, specularIntensity: 0.25 }, { toon: 0.8, ramp: [-0.5, 0.4], rim: 0.05, lift: 1.1 }))(paint('steel')),
      brass: anime({ color: PAL.brass, metalness: 0.6, roughness: 0.38, envMapIntensity: 1.4 }, { toon: 0.7, ramp: [0.05, 0.25], rim: 0.3 }),
      guard: anime({ color: 0x2c2420, metalness: 0.5, roughness: 0.55 }, { toon: 0.6, rim: 0.3 }),
      ray: anime({ color: 0xd8d0da, roughness: 0.75, specularIntensity: 0.2 }, { toon: 0.6, rim: 0 }),
      wrap: anime({ color: 0x131116, roughness: 0.7, specularIntensity: 0.4 }, { toon: 0.8, rim: 0.35 }),
      lacquer: anime({ color: PAL.lacquer, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 }, { toon: 0.3, rim: 0.6 }),
      cord: anime({ color: 0x3b3546, roughness: 0.9 }, { micro: [weave, 80, 0.0002] }),
      body: anime({ color: 0x9a94a6, roughness: 0.75 }, { toon: 0.5, rim: 0.5 }),
    };
    const m = this.materials;
    for (const k of ['coat', 'sleeve', 'sleeveR', 'collar', 'lining', 'sleeveLining']) m[k].specularIntensity = 0.1;
  }
  /** Put the parts together, pausing between them so the page stays responsive. */
  private async assemble(parts: Map<string, PartData>, tick: () => Promise<void>) {
    const m = this.materials;
    const add = (name: string, mat: THREE.Material, inkW = 0, layer?: string, shadow = true) => {
      const d = parts.get(name);
      if (!d) throw new Error(`Missing character part: ${name}`);
      return this.mesh(d, mat, inkW, layer, shadow);
    };
    add('head', m.skin, 0.0017, 'skin'); add('ears', m.skin, 0.0017, 'skin'); add('lashes', m.line, 0, 'skin', false); add('brows', m.line, 0, 'skin', false); add('mouth', m.mouth, 0, 'skin', false);
    await tick();
    add('hair', m.hair, 0, 'hair'); add('scalp', m.scalp, 0.0008, 'skin');
    add('coatOuter', m.coat, 0.0017, 'coat'); this.lastPair[0].onBeforeRender = (_r, _s, cam) => { this.rig.root.userData.eye = Math.atan2(cam.position.x, cam.position.z); }; add('coatLining', m.lining, 0, 'coat', false); add('collarOuter', m.collar, 0.0014, 'coat');
    for (const S of ['L', 'R']) {
      await tick();
      add('sleeveOuter' + S, S === 'L' ? m.sleeve : m.sleeveR, 0.0017, 'coat'); add('sleeveLining' + S, m.sleeveLining, 0, 'coat', false);
      add('shirtSleeve' + S, m.shirtCloth, 0.0012, 'outfit'); add('hand' + S, m.hand, 0.0012, 'skin');
      add(`shoe_white_${S}`, m.leatherW, 0.0018, 'outfit'); add(`shoe_black_${S}`, m.leatherB, 0.0016, 'outfit', false); add(`shoe_rubber_${S}`, m.rubber, 0.0018, 'outfit');
      add(`shoe_sole_${S}`, m.outsole, 0.0018, 'outfit', false); add(`shoe_lace_${S}`, m.lace, 0.001, 'outfit', false); add(`shoe_stitch_${S}`, m.leatherB, 0, 'outfit', false);
      add(`shoe_tongue_${S}`, m.tongue, 0.0016, 'outfit', false); add(`shoe_sock_${S}`, m.shirt, 0, 'outfit', false);
      const eye = this.mesh(parts.get('eye' + S)!, m.eye, 0, 'skin', false), hi = this.mesh(parts.get('eyelight' + S)!, this.eyelight, 0, 'skin', false);
      this.rig.get('eye' + S).add(eye, hi);
    }
    await tick();
    add('shirt', m.shirtCloth, 0, 'outfit'); add('shirtTrim', m.shirtCloth, 0.0009, 'outfit', false); add('sash', m.sash, 0.0012, 'outfit');
    add('trousers', m.trousers, 0.0016, 'outfit'); add('pockets', m.trousers, 0.0012, 'outfit', false);
    add('body', m.body, 0.0014, 'body');

    await tick();
    const sheath = this.rig.get('scabbard');
    // Saya direction in the bind pose: hangs back, down and slightly out. Edge up.
    const saya = new THREE.Group(); saya.quaternion.copy(GRIP.sayaRest); sheath.add(saya);
    for (const [n, mat, w] of [['saya_lacquer', m.lacquer, 0.0011], ['saya_brass', m.brass, 0.0008], ['saya_cord', m.cord, 0.0007]] as const) this.mesh(parts.get(n)!, mat, w, 'katana').parent ?? 0, this.lastPair.forEach((o) => saya.add(o));
    for (const [n, mat, w] of [['katana_steel', m.steel, 0.0012], ['katana_brass', m.brass, 0.001], ['katana_guard', m.guard, 0], ['katana_ray', m.ray, 0], ['katana_wrap', m.wrap, 0.0012]] as const) this.mesh(parts.get(n)!, mat, w, 'katana'), this.lastPair.forEach((o) => this.katana.add(o));
    this.sheathNode = saya;
    this.rig.get('handR').add(this.grip);
    this.grip.position.copy(GRIP.pos); this.grip.quaternion.copy(GRIP.quat);
    saya.add(this.katana);
    await tick(); this.dropCoveredSkin(); await tick();
    this.triangles = this.meshes.filter((q) => !this.layers.body.includes(q)).reduce((a, q) => a + q.geometry.index!.count / 3, 0);
    this.setLayer('body', false);
    this.trimUnderCoat(['shirt', 'shirtSleeveL', 'shirtSleeveR']); this.setLayer('coat', true);
  }
  sheathNode!: THREE.Group;
  private lastPair: THREE.Object3D[] = [];

  private mesh(d: PartData, mat: THREE.Material, inkW: number, layer?: string, shadow = true): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.n, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(d.c, 3));
    g.setIndex(new THREE.BufferAttribute(d.p.length / 3 < 65536 ? new Uint16Array(d.i) : d.i, 1));
    if (d.si) { g.setAttribute('skinIndex', new THREE.BufferAttribute(d.si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(d.sw!, 4)); }
    if (d.closed) { const r = d.closed.slice(); for (let k = 0; k < r.length; k++) r[k] -= d.p[k]; g.morphAttributes.position = [new THREE.BufferAttribute(r, 3)]; g.morphTargetsRelative = true; }
    if (d.dp) { const n = d.p.length, cut = (a: Float32Array) => Array.from({ length: a.length / n }, (_, k) => new THREE.BufferAttribute(a.subarray(k * n, k * n + n), 3)); g.morphAttributes.position = cut(d.dp); g.morphAttributes.normal = cut(d.dn!); g.morphAttributes.color = cut(d.dc!); g.morphTargetsRelative = true; }
    const make = (mt: THREE.Material) => {
      let o: THREE.Mesh;
      if (d.si) { const s = new THREE.SkinnedMesh(g, mt); s.bind(this.rig.skeleton, new THREE.Matrix4()); s.frustumCulled = false; s.boundingSphere = WHOLE; o = s; this.root.add(s); }
      else o = new THREE.Mesh(g, mt);
      o.name = d.name; if (d.dp) o.morphTargetInfluences = this.rig.root.userData.hang ??= [0, 0];
      if (layer) this.layers[layer].push(o);
      return o;
    };
    const o = make(mat); o.castShadow = shadow; o.receiveShadow = true; this.meshes.push(o);
    this.lastPair = [o];
    if (inkW) { const k = make(inkMaterial(inkW, mat === this.materials?.skin ? 0x2a1512 : undefined)); k.name = d.name + '_ink'; k.renderOrder = -1; this.inks.push(k); this.lastPair.push(k); if (d.closed) k.morphTargetInfluences = o.morphTargetInfluences; }
    if (d.closed) this.blinkers.push(o);
    return o;
  }

  set blink(v: number) { for (const b of this.blinkers) b.morphTargetInfluences![0] = v; }
  setLayer(l: Layer | 'outfit' | 'skin', on: boolean) {
    for (const o of this.layers[l]) o.visible = on;
    // Under the coat, skip shirt triangles at the shoulders that can never be seen.
    if (l === 'coat') for (const [g, full, less] of this.trimmed) g.setIndex(on ? less : full);
  }
  /** Skin that clothing always covers is never drawn, so it cannot show through a fold. */
  private dropCoveredSkin() {
    for (const m of this.meshes) {
      if (!['head', 'handL', 'handR'].includes(m.name)) continue;
      const g = m.geometry, ix = g.index!, P = g.getAttribute('position'), out: number[] = [];
      const hid = (i: number) => { const x = Math.abs(P.getX(i)), y = P.getY(i) - RAISE; return m.name === 'head' ? y < 1.46 && (x > 0.1 || y < 1.3) || x > 0.12 : false; };
      for (let k = 0; k < ix.count; k += 3) { const a = ix.getX(k), b = ix.getX(k + 1), c = ix.getX(k + 2); if (!(hid(a) && hid(b) && hid(c))) out.push(a, b, c); }
      ix.count !== out.length && g.setIndex(new THREE.BufferAttribute(ix.array.constructor === Uint16Array ? new Uint16Array(out) : new Uint32Array(out), 1));
    }
  }
  private trimmed: [THREE.BufferGeometry, THREE.BufferAttribute, THREE.BufferAttribute][] = [];
  private trimUnderCoat(names: string[]) {
    for (const m of this.meshes) {
      if (!names.includes(m.name)) continue;
      const g = m.geometry, full = g.index as THREE.BufferAttribute, P = g.getAttribute('position'), out: number[] = [];
      const hid = (i: number) => { const x = Math.abs(P.getX(i)), y = P.getY(i) - RAISE; return x > 0.125 && x < 0.405 && y > 1.25 - Math.max(0, x - 0.2) * 1.15; };
      for (let k = 0; k < full.count; k += 3) { const a = full.getX(k), b = full.getX(k + 1), c = full.getX(k + 2); if (!(hid(a) && hid(b) && hid(c))) out.push(a, b, c); }
      this.trimmed.push([g, full, new THREE.BufferAttribute(full.array.constructor === Uint16Array ? new Uint16Array(out) : new Uint32Array(out), 1)]);
    }
  }
  setInk(on: boolean) { for (const o of this.inks) o.layers.set(on ? 1 : 31); }
  /** Move the sword between the scabbard and the right hand. */
  equip(hand: boolean) { (hand ? this.grip : this.sheathNode).add(this.katana); this.katana.position.set(0, 0, 0); this.katana.quaternion.identity(); }
  get armed() { return this.katana.parent === this.grip; }
}
