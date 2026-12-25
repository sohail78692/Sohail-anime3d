import * as THREE from 'three';
import { sceneryUrl as atlasUrl } from '#platform';
import atlas from './data/scenery.json';

/**
 * Painted scenery on the picture plane of the reference views.
 *
 * Positions are written in reference pixels (1024 x 1536, vertical field of view 24 degrees, camera pitched up PITCH).
 * The plane travels with the camera. Orbiting pans a strip of "plates", each composed like one reference; layers pan at
 * different rates, so clouds, pagoda, moon and blossom drift apart while the view turns. Pieces that the paintings crop
 * at the border stay on the border of any window shape and slide outwards between plates.
 */
export type Scene2D = 'temple' | 'enso' | 'studio';
const F = 768 / Math.tan((12 * Math.PI) / 180), PITCH = Math.atan((0.955 - 0.14) / 4.74), D = 90, U = D / F, GROUND = 1446, LIFT = 40; // the paintings put the ground line a little lower than a true horizon
type Name = keyof typeof atlas.rect;
interface Piece { /** widen without growing taller */ sx?: number;
  n: Name; plate: number;
  /** 'L' / 'R': tied to that side of the window. Otherwise free. */
  edge?: 'L' | 'R';
  /** offset from the painted position */
  dx?: number; dy?: number;
  /** depth: 1 moves with the sky, more = nearer */
  k?: number;
  /** drawn in front of (higher) or behind others */
  o?: number;
  flip?: boolean; s?: number; a?: number; tint?: number;
  /** only for windows wider than tall; fades in */
  wide?: boolean; sway?: number;
  /** a piece cropped by the painting's border, completed with its mirror image so it can stand free; dx is then measured from the picture centre */
  twin?: boolean;
  /** railings repeat toward their vanishing point: [x, y, scale] in reference pixels */
  echo?: [number, number, number];
}
/** Plate centres along the strip, and the camera azimuths (degrees) that look at them. */
const STRIP: Record<'temple' | 'enso', { w: number; keys: [number, number][]; moon: [number, number, number, number][]; pieces: Piece[] }> = {
  temple: {
    w: 9500, keys: [[-192, -3800], [-95, -1900], [-46, -60], [-28, 60], [30, 1900], [84, 3800], [168, 5700]],
    // strip position, x, y, radius
    moon: [[-1900, 250, 180, 112], [0, -330, 172, 128], [1900, -300, 165, 107], [3800, -300, 180, 112], [5700, 309, 145, 100]],
    pieces: [
      // left.png
      { n: 'lcurl', plate: 0, edge: 'R', k: 1, o: 2 }, { n: 'lwest', plate: 0, edge: 'L', o: 2 }, { n: 'pwide', plate: 0, k: 1.25, o: 4 },
      { n: 'rtree', plate: 0, edge: 'R', flip: true, dx: 90, dy: 30, k: 1.4, o: 5, a: 0.92 }, { n: 'llowR', plate: 0, edge: 'R', k: 1.6, o: 6 }, { n: 'llowR', plate: 0, edge: 'R', k: 1.6, o: 5.9, twin: true, echo: [512, 1442, 0.5], a: 0.8 },
      { n: 'ltree', plate: 0, edge: 'L', k: 1.9, o: 8 }, { n: 'ltree', plate: 0, edge: 'L', k: 1.9, o: 7.9, echo: [590, 1442, 0.68] }, { n: 'ltree', plate: 0, edge: 'L', k: 1.9, o: 7.8, echo: [590, 1442, 0.462] }, { n: 'bbl', plate: 0, edge: 'L', k: 2.4, o: 10, sway: 1 }, { n: 'lbl2', plate: 0, edge: 'L', k: 2.4, o: 10, sway: 1 },
      { n: 'rwisp', plate: 0, dx: 60, dy: 20, o: 3 }, { n: 'rwisp', plate: 0, dx: -330, dy: 420, wide: true, o: 2, a: 0.8 }, { n: 'bwisp', plate: 0, dx: -150, dy: 330, wide: true, o: 2, flip: true },
      { n: 'btree', plate: 0, edge: 'R', wide: true, flip: true, k: 1.9, o: 8 }, { n: 'btree', plate: 0, edge: 'R', wide: true, flip: true, k: 1.9, o: 7.9, echo: [410, 1442, 0.6] }, { n: 'rbr2', plate: 0, edge: 'R', wide: true, dy: -240, k: 2.4, o: 10, sway: 1 },
      { n: 'rtree', plate: 0, twin: true, wide: true, dx: 431, s: 0.6, sx: 1.75, k: 1.25, o: 4.5 }, { n: 'llowR', plate: 0, twin: true, wide: true, dx: -520, s: 0.6, k: 1.25, o: 3.4, a: 0.75 },
      { n: 'bwisp', plate: 0, wide: true, dx: 90, dy: 690, s: 1.2, k: 1.35, o: 4.7 },
      // right.png
      { n: 'rwisp', plate: 1, o: 3 }, { n: 'ptall', plate: 1, dx: -10, dy: 95, k: 1.25, o: 4, s: 1.05 }, { n: 'rtree', plate: 1, edge: 'L', k: 1.5, o: 6 }, { n: 'llowR', plate: 1, edge: 'L', flip: true, k: 1.5, o: 5.9, twin: true, echo: [512, 1442, 0.62], a: 0.8 },
      { n: 'rrail', plate: 1, edge: 'R', k: 1.9, o: 8 }, { n: 'rrail', plate: 1, edge: 'R', k: 1.9, o: 7.9, echo: [557, 1442, 0.7] }, { n: 'rrail', plate: 1, edge: 'R', k: 1.9, o: 7.8, echo: [557, 1442, 0.49] }, { n: 'fbl', plate: 1, edge: 'L', k: 2.4, o: 10, sway: 1 }, { n: 'rbl2', plate: 1, edge: 'L', k: 2.4, o: 10, sway: 1 }, { n: 'rbr', plate: 1, edge: 'R', k: 2.4, o: 10, sway: 1 }, { n: 'rbr2', plate: 1, edge: 'R', k: 2.4, o: 10, sway: 1 },
      { n: 'bbank', plate: 1, edge: 'R', dy: 120, o: 2, a: 0.8 }, { n: 'lwest', plate: 1, dx: 230, dy: -130, o: 2, a: 0.8 }, { n: 'bwisp', plate: 1, dx: 60, dy: 60, wide: true, o: 2 }, { n: 'llowR', plate: 1, edge: 'R', wide: true, dx: -170, k: 1.4, o: 5 },
      { n: 'rtree', plate: 1, twin: true, wide: true, dx: -462, s: 0.62, sx: 1.75, k: 1.25, o: 4.5 }, { n: 'llowR', plate: 1, twin: true, wide: true, dx: 640, s: 0.7, k: 1.25, o: 3.4, a: 0.75 },
      { n: 'bwisp', plate: 1, wide: true, flip: true, dx: -730, dy: 640, s: 1.3, k: 1.35, o: 4.7 },
      // his left side
      { n: 'bstreak', plate: 2, edge: 'R', dy: 40, o: 2 }, { n: 'bbank', plate: 2, edge: 'R', o: 2 }, { n: 'pwide', plate: 2, dx: 30, dy: 40, k: 1.25, o: 4 }, { n: 'lwest', plate: 2, edge: 'L', o: 2, dy: -60 },
      { n: 'llowR', plate: 2, edge: 'R', k: 1.6, o: 6 }, { n: 'brock', plate: 2, edge: 'L', flip: true, k: 1.5, o: 6 }, { n: 'bbl', plate: 2, edge: 'L', k: 2.4, o: 10, sway: 1 }, { n: 'rbr2', plate: 2, edge: 'R', dy: -330, k: 2.4, o: 10, sway: 1 },
      { n: 'rwisp', plate: 2, dx: 20, dy: 20, o: 3 }, { n: 'rrail', plate: 2, edge: 'R', wide: true, k: 1.9, o: 8 }, { n: 'rrail', plate: 2, edge: 'R', wide: true, k: 1.9, o: 7.9, echo: [557, 1442, 0.52] }, { n: 'bwisp', plate: 2, wide: true, dx: 120, dy: 160, o: 2 },
      { n: 'rtree', plate: 2, twin: true, wide: true, dx: 461, s: 0.56, sx: 1.75, k: 1.25, o: 4.5 },
      { n: 'bwisp', plate: 2, wide: true, flip: true, dx: 40, dy: 700, s: 1.2, k: 1.35, o: 4.7 },
      // back.png
      { n: 'bstreak', plate: 3, edge: 'R', o: 2 }, { n: 'bwisp', plate: 3, dx: 0, o: 3 }, { n: 'bbank', plate: 3, edge: 'R', o: 2 }, { n: 'bbank2', plate: 3, edge: 'R', o: 2 }, { n: 'lcurl', plate: 3, edge: 'L', flip: true, dy: 260, o: 1, a: 0.7 },
      { n: 'ptall', plate: 3, k: 1.25, o: 4 }, { n: 'rtree', plate: 3, edge: 'L', s: 1.16, k: 1.4, o: 5 }, { n: 'brock', plate: 3, edge: 'R', k: 1.5, o: 6 }, { n: 'brock', plate: 3, edge: 'R', k: 1.5, o: 5.9, twin: true, echo: [512, 1442, 0.45], a: 0.7 }, { n: 'btree', plate: 3, edge: 'L', k: 1.9, o: 8 }, { n: 'btree', plate: 3, edge: 'L', k: 1.9, o: 7.9, echo: [410, 1442, 0.6] },
      { n: 'bbl', plate: 3, edge: 'L', k: 2.4, o: 10, sway: 1 }, { n: 'bbl2', plate: 3, edge: 'L', k: 2.4, o: 10, sway: 1 }, { n: 'bbr', plate: 3, edge: 'R', k: 2.4, o: 10, sway: 1 }, { n: 'bbr2', plate: 3, edge: 'R', k: 2.4, o: 10, sway: 1 },
      { n: 'rwisp', plate: 3, wide: true, dx: 130, dy: 330, o: 2, flip: true },
      { n: 'rtree', plate: 3, twin: true, wide: true, dx: -452, s: 0.68, sx: 1.75, k: 1.25, o: 4.5 }, { n: 'brock', plate: 3, twin: true, wide: true, dx: 470, s: 0.75, k: 1.25, o: 3.4, a: 0.8 },
      { n: 'bwisp', plate: 3, wide: true, dx: -790, dy: 600, s: 1.3, k: 1.35, o: 4.7 },
      // his right side: mirrored pieces, moon on the right
      { n: 'ptall', plate: 4, dx: 0, dy: 60, k: 1.25, o: 4 }, { n: 'rtree', plate: 4, edge: 'L', s: 1.08, k: 1.5, o: 6 }, { n: 'ltree', plate: 4, edge: 'R', flip: true, k: 1.9, o: 8 }, { n: 'ltree', plate: 4, edge: 'R', flip: true, k: 1.9, o: 7.9, echo: [590, 1442, 0.68] }, { n: 'llowR', plate: 4, edge: 'R', wide: true, dx: -200, k: 1.5, o: 6 },
      { n: 'lcurl', plate: 4, edge: 'L', flip: true, dy: 60, o: 2 }, { n: 'bstreak', plate: 4, edge: 'R', dy: 40, o: 2 }, { n: 'bwisp', plate: 4, dy: 120, dx: -20, o: 2 }, { n: 'rbr', plate: 4, edge: 'L', flip: true, k: 2.4, o: 10, sway: 1 }, { n: 'bbr', plate: 4, edge: 'R', k: 2.4, o: 10, sway: 1 }, { n: 'rbr2', plate: 4, edge: 'R', k: 2.4, o: 10, dy: -20, sway: 1 },
      { n: 'rtree', plate: 4, twin: true, wide: true, dx: -452, s: 0.62, sx: 1.75, k: 1.25, o: 4.5 }, { n: 'llowR', plate: 4, twin: true, wide: true, dx: 520, s: 0.7, k: 1.25, o: 3.4, a: 0.75 },
    ],
  },
  enso: {
    w: 6600, keys: [[-210, -3300], [-150, -2200], [-30, 0], [84, 2200], [150, 3300]], moon: [],
    pieces: [0, 1, 2].flatMap((p): Piece[] => {
      const m = p === 1, L = m ? 'R' : 'L', R = m ? 'L' : 'R';
      return [
        { n: 'fcurl', plate: p, edge: R, flip: m, o: 2 }, { n: 'fcurl', plate: p, edge: L, flip: !m, dx: m ? 60 : -60, dy: 170, o: 1, a: 0.55, wide: true }, { n: 'pdark', plate: p, dx: m ? -890 : 0, k: 1.25, o: 4 },
        { n: 'flowR', plate: p, twin: true, wide: true, dx: m ? -445 : 445, s: 0.78, k: 1.25, o: 4.5 }, { n: 'flowL', plate: p, twin: true, wide: true, dx: m ? 520 : -520, s: 0.6, k: 1.3, o: 4.4, a: 0.9 }, { n: 'fdrift', plate: p, wide: true, flip: !m, dx: m ? -90 : 90, dy: 640, s: 0.9, k: 1.35, o: 4.6 },
        { n: 'flowL', plate: p, edge: L, flip: m, k: 1.6, o: 6 }, { n: 'flowR', plate: p, edge: R, flip: m, k: 1.6, o: 6 }, { n: 'fdrift', plate: p, wide: true, dx: m ? 60 : -620, dy: 480, flip: !m, o: 1, a: 0.6 },
        { n: 'flowL', plate: p, edge: L, flip: m, k: 1.6, o: 5.9, twin: true, wide: true, echo: [512, 1442, 0.56] }, { n: 'flowL', plate: p, edge: L, flip: m, k: 1.6, o: 5.8, twin: true, wide: true, echo: [512, 1442, 0.3], a: 0.85 },
        { n: 'flowR', plate: p, edge: R, flip: m, k: 1.6, o: 5.9, twin: true, wide: true, echo: [512, 1442, 0.5] }, { n: 'flowR', plate: p, edge: R, flip: m, k: 1.6, o: 5.8, twin: true, wide: true, echo: [512, 1442, 0.25], a: 0.85 },
        { n: 'fbl', plate: p, edge: L, flip: m, k: 2.4, o: 10, sway: 1 }, { n: 'fbr', plate: p, edge: R, flip: m, k: 2.4, o: 10, sway: 1 },
      ];
    }),
  },
};
/** Vertical sky tones at reference rows ROWS, sampled from the paintings; one set per plate. */
const ROWS = [40, 200, 330, 540, 640, 980, 1115, 1215, 1290, 1365];
type Tones = [number, number, number][];
const mixT = (a: Tones, b: Tones, t: number): Tones => a.map((c, i) => c.map((v, k) => v + (b[i][k] - v) * t) as [number, number, number]);
const LEFT: Tones = [[8, 8, 17], [12, 13, 24], [17, 17, 30], [23, 23, 37], [29, 29, 44], [35, 34, 50], [40, 38, 55], [46, 43, 62], [58, 54, 76], [74, 68, 94]];
const RIGHT: Tones = [[10, 10, 19], [12, 14, 24], [14, 16, 28], [18, 20, 34], [23, 25, 41], [44, 44, 64], [54, 53, 77], [70, 66, 92], [82, 77, 106], [84, 77, 106]];
const BACK: Tones = [[8, 9, 17], [12, 14, 25], [14, 16, 28], [17, 20, 35], [23, 26, 43], [48, 49, 76], [51, 52, 80], [68, 65, 98], [92, 85, 120], [108, 97, 132]];
const ENSO: Tones = [[6, 5, 8], [9, 9, 12], [12, 11, 15], [23, 22, 28], [27, 26, 33], [46, 43, 53], [57, 54, 65], [72, 67, 80], [92, 83, 97], [118, 105, 121]];
const SKY: Record<Scene2D, Tones[]> = { temple: [LEFT, RIGHT, mixT(RIGHT, BACK, 0.5), BACK, mixT(LEFT, BACK, 0.4)], enso: [ENSO, ENSO, ENSO], studio: [[[24, 23, 28], [28, 27, 33], [32, 31, 37], [38, 37, 44], [41, 40, 47], [52, 50, 59], [57, 55, 64], [62, 59, 69], [70, 67, 77], [78, 74, 85]]] };
const smooth = (t: number) => t * t * (3 - 2 * t), clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

async function loadAtlas(): Promise<THREE.Texture> {
  let t: THREE.Texture;
  // Decoded off this thread where the browser can
  try { const b = await (await fetch(atlasUrl)).blob(); t = new THREE.Texture((await createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none' })) as never); t.flipY = false; }
  catch { t = await new THREE.TextureLoader().loadAsync(atlasUrl).catch(() => { throw new Error('Scenery image could not be loaded'); }); }
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}

/** Unit quad cut from the atlas; pagodas are painted as one half and mirrored about the spire. */
function cut(n: Name, flip: boolean, twin: boolean, fade = 0) {
  const [u, v, w, h, ox, , ax] = atlas.rect[n] as number[], axis = twin ? (ox < 10 ? 0 : w) : ax, [W, H] = atlas.size, g = new THREE.BufferGeometry(), p: number[] = [], t: number[] = [], ix: number[] = [];
  const quad = (x0: number, x1: number, u0: number, u1: number) => { const k = p.length / 3; p.push(x0, 0, 0, x1, 0, 0, x1, -h, 0, x0, -h, 0); const a = (u + u0) / W, b = (u + u1) / W, c = 1 - v / H, d = 1 - (v + h) / H; t.push(a, c, b, c, b, d, a, d); ix.push(k, k + 3, k + 2, k, k + 2, k + 1); };
  if (axis !== undefined) { const half = axis < w / 2 ? w - axis : axis, from = axis < w / 2 ? axis : 0, to = axis < w / 2 ? w : axis; if (axis < w / 2) { quad(0, half, from, to); quad(-half, 0, to, from); } else { quad(-half, 0, from, to); quad(0, half, to, from); } }
  else if (flip) quad(-w / 2, w / 2, w, 0); else quad(-w / 2, w / 2, 0, w);
  if (fade) {
    // Painted up to the picture's border: dissolve that side, so the piece can stand behind another one
    const left = ox < 10, e = left ? w * fade : w * (1 - fade); p.length = t.length = ix.length = 0; const s = flip ? -1 : 1, X = (x: number) => s * (x - w / 2);
    const part = (a: number, b: number) => (flip ? quad(X(b), X(a), b, a) : quad(X(a), X(b), a, b)); part(0, e); part(e, w);
    const A = (x: number) => (left ? Math.min(1, x / e) : Math.min(1, (w - x) / (w - e))), col: number[] = []; for (let i = 0; i < p.length; i += 3) col.push(1, 1, 1, A(p[i] * s + w / 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2)); g.setIndex(ix); return g;
}
/** Soft light painted by a function of radius; dithered, because a dark gradient bands in 8 bits. */
const glow = (f: string, additive: boolean) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uA: { value: 1 } }, vertexShader: 'varying vec2 vP; void main(){ vP=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `varying vec2 vP; uniform float uA; float n(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); } void main(){ float r=length(vP); vec4 c=vec4(0.); ${f} c.a*=uA*(1.+(n(gl_FragCoord.xy)-.5)*.16); gl_FragColor=c; }` });
const flat = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, ...o });

const V = new THREE.Vector3();
interface Placed { q: Piece; m: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; cx: number; top: number; seed: number }

export class Backdrop {
  group = new THREE.Group();
  readonly ready: Promise<void>;
  sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  moon = new THREE.Group();
  /** -1 when the moon hangs left of the figure, +1 when right */
  moonSide = -1;
  private plane = new THREE.Group();
  private sets: Record<'temple' | 'enso', { g: THREE.Group; items: Placed[] }> = { temple: { g: new THREE.Group(), items: [] }, enso: { g: new THREE.Group(), items: [] } };
  /** brush ring; stands in the world behind the figure */
  ring = new THREE.Mesh(new THREE.BufferGeometry(), flat({ opacity: 0.94 }));
  private kind: Scene2D = 'temple'; private t = 0; private moonOn = true;
  private mist: { m: THREE.Mesh; x: number; v: number }[] = []; mistGroup = new THREE.Group();

  constructor() {
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(120, 32, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uRow: { value: ROWS }, uTone: { value: Array.from({ length: 10 }, () => new THREE.Color()) }, uStars: { value: 1 } },
      vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `varying vec3 vD; uniform float uRow[10]; uniform vec3 uTone[10]; uniform float uStars;
      float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
      void main(){
        vec3 d=normalize(vD); float el=asin(clamp(d.y,-1.,1.)), y=768.-${F.toFixed(1)}*tan(clamp(el-${PITCH.toFixed(5)},-1.2,1.2));
        float az=atan(d.x,d.z); vec2 q=vec2(sin(az),cos(az)); y+=46.*(vn(q*5.+y*.004)-.5)+20.*(vn(q*17.+y*.012)-.5);
        vec3 c=uTone[0]; for(int i=1;i<10;i++) c=mix(c,uTone[i],smoothstep(uRow[i-1],uRow[i],y)*step(uRow[i-1],y));
        vec2 g=vec2(az*150.,el*150.); vec2 id=floor(g); float s=h21(id+vec2(400.)); vec2 o=vec2(h21(id+3.),h21(id+9.))*.6+.2; float r=length(fract(g)-o);
        c+=uStars*step(.985,s)*smoothstep(.09,.02,r)*vec3(.16,.16,.22)*smoothstep(900.,300.,y);
        c*=1.+(h21(gl_FragCoord.xy)-.5)*.07;
        gl_FragColor=vec4(max(c,0.),1.); }`,
    }));
    this.sky.renderOrder = -100; this.plane.rotation.x = PITCH; this.plane.position.set(0, 0, 0);
    this.group.add(this.sky, this.plane); this.plane.add(this.sets.temple.g, this.sets.enso.g, this.moon, this.mistGroup);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), glow('float d=r*4.; c=vec4(.42,.37,.60,.34*exp(-max(d-1.,0.)*4.2)+.10*exp(-max(d-1.,0.)*1.25)); c.a*=smoothstep(1.,.72,r)*step(.97,d);', true));
    halo.renderOrder = -90; this.moon.add(halo);
    for (let k = 0; k < 7; k++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1500, 210 + 60 * (k % 3)), glow('float d=max(0.,1.-r); c=vec4(.30,.27,.42,.30*d*d*(1.4-.4*d));', false)); m.renderOrder = -84.5 + (k % 2) * 3.8; this.mist.push({ m, x: (k - 3) * 520, v: 5 + 3 * (k % 3) }); this.mistGroup.add(m); }
    this.ready = loadAtlas().then((map) => this.build(map));
    this.set('temple');
  }
  private build(map: THREE.Texture) {
    const base = flat({ map }), by = new Map<string, THREE.BufferGeometry>();
    const geo = (n: Name, f = false, t = false, fade = 0) => { const k = n + f + t + fade; if (!by.has(k)) by.set(k, cut(n, f, t, fade)); return by.get(k)!; };
    for (const k of ['temple', 'enso'] as const) for (const q of STRIP[k].pieces) {
      const r = atlas.rect[q.n] as number[], mat = base.clone(); mat.opacity = q.a ?? 1; mat.map = map; const cutOff = r[4] < 10 || r[4] + r[2] > 1014, fade = !q.twin && r[6] === undefined && cutOff && (q.echo || !q.edge) ? 0.26 : 0; mat.vertexColors = !!fade;
      const m = new THREE.Mesh(geo(q.n, !!q.flip, !!q.twin, fade), mat); m.renderOrder = -88 + (q.o ?? 0); m.frustumCulled = false; this.sets[k].g.add(m);
      this.sets[k].items.push({ q, m, cx: q.twin ? 0 : r[4] + (r[6] ?? r[2] / 2) - 512, top: r[5], seed: q.sway ? q.plate * 2.3 + (q.edge === 'L' ? 0 : 1.1) : this.sets[k].items.length * 1.7 });
    }
    const mr = atlas.rect.moon as number[], disc = new THREE.Mesh(geo('moon'), base.clone()); disc.scale.setScalar(2 / mr[2] * 1.025); disc.position.set(0, (mr[3] / 2) * disc.scale.y, 0); disc.renderOrder = -89; this.moon.add(disc);
    const rr = atlas.rect.ring as number[]; this.ring.geometry = geo('ring'); this.ring.material.map = map; this.ring.material.needsUpdate = true;
    this.ringC = [rr[4] + rr[2] / 2 - 512, 768 - rr[5]]; this.ring.renderOrder = -70;
  }
  private ringC: [number, number] = [0, 0];
  set(k: Scene2D) {
    this.kind = k; const u = this.sky.material.uniforms;
    u.uStars.value = k === 'temple' ? 1 : 0; this.sets.temple.g.visible = k === 'temple'; this.sets.enso.g.visible = this.ring.visible = k === 'enso'; this.moonVisible = this.moonOn;
  }
  set moonVisible(v: boolean) { this.moonOn = v; this.moon.visible = v && this.kind === 'temple'; }
  get moonVisible() { return this.moonOn; }

  private shade(k: Scene2D, at: number) {
    const S = SKY[k], n = S.length, i = Math.floor(at), f = smooth(at - i), a = S[((i % n) + n) % n], b = S[(((i + 1) % n) + n) % n], u = this.sky.material.uniforms.uTone.value as THREE.Color[];
    for (let r = 0; r < 10; r++) { const L = (c: number) => (a[r][c] + (b[r][c] - a[r][c]) * f) / 255; u[r].setRGB(L(0), L(1), L(2), THREE.SRGBColorSpace); }
  }
  /** Camera azimuth (radians) to a place on the strip, easing to a standstill around each composed view. */
  private pan(k: 'temple' | 'enso', az: number) {
    const { keys } = STRIP[k]; let d = (az * 180) / Math.PI; const a0 = keys[0][0]; d = ((((d - a0) % 360) + 360) % 360) + a0;
    let i = 0; while (i < keys.length - 2 && d > keys[i + 1][0]) i++;
    const [a, p] = keys[i], [b, q] = keys[i + 1], t = clamp((d - a) / (b - a), 0, 1); return p + (q - p) * (0.55 * t + 0.45 * smooth(t));
  }
  update(dt: number, cam: THREE.PerspectiveCamera, az: number, wind: number) {
    this.t += dt; const t = this.t, half = 768 * cam.aspect, wide = clamp((cam.aspect - 0.667) / 0.9, 0, 1), big = 1 + 0.32 * wide;
    this.group.position.copy(cam.position); this.group.rotation.y = az;
    // When the camera looks up more or less than in the paintings, the horizon moves but the top of the picture stays composed
    const look = -Math.asin(clamp(cam.getWorldDirection(V).y, -0.9, 0.9)), drop = clamp(F * (Math.tan(PITCH) + Math.tan(look)), -120, 260), hang = (y: number) => y + drop * clamp(1 - y / 1389, 0, 1.2);
    const put = (o: THREE.Object3D, x: number, y: number, s: number) => { o.position.set(x * U, (768 - y) * U, -D); o.scale.setScalar(s * U); };
    if (this.kind !== 'studio') {
      const S = STRIP[this.kind], P = this.pan(this.kind, az), W = S.w, step = W / SKY[this.kind].length, wrap = (x: number) => ((((x + W / 2) % W) + W) % W) - W / 2;
      this.shade(this.kind, P / step);
      for (const { q, m, cx, top, seed } of this.sets[this.kind].items) {
        const rel = wrap(q.plate * step - P), k = q.k ?? 1, s = (q.s ?? 1) * (q.edge ? big : 1 + 0.2 * wide), r = atlas.rect[q.n] as number[];
        const x0 = (q.flip && q.edge ? -cx : cx) + (q.dx ?? 0); let x: number;
        if (q.edge) { const e = q.edge === 'L' ? -1 : 1, inset = q.twin ? 0 : 512 - Math.abs(x0) - 10, away = Math.max(0, Math.abs(rel) - 60); x = e * (half - inset * s) + e * away * 0.42 * k; m.visible = away * 0.42 * k < r[2] * s * 1.6 + 200; }
        else { x = x0 * (1 + (r[6] || q.twin ? 0.36 : 0.6) * wide) + rel * k; m.visible = Math.abs(x) < half + r[2] * s; }
        if (q.wide) { m.material.opacity = (q.a ?? 1) * smooth(clamp(wide * 2.6 - 0.3, 0, 1)); if (m.material.opacity < 0.01) m.visible = false; }
        if (!m.visible) continue;
        const h = r[3], low = top + h > 1380; let y = top + (q.dy ?? 0); y = low ? GROUND - (GROUND - y) * s : y < 500 && q.edge ? y * s : y + (h * (1 - s)) / 2;
        if (!q.sway && !low && !r[6]) x += 14 * Math.sin(t * 0.045 + seed);
        if (q.echo) {
          // Same railing, scaled about the point it runs to
          const [vx, vy, es] = q.echo, e = q.edge === 'L' ? -1 : 1, slide = Math.max(0, Math.abs(rel) - 60) * 0.42 * k, V = (q.flip ? -1 : 1) * (vx - 512), vX = e * half - e * (512 - e * V) * s + e * slide, vY = GROUND - (GROUND - vy) * s;
          put(m, vX + (x - vX) * es, vY + (y - vY) * es - LIFT, s * es); continue;
        }
        const turn = q.sway ? 0.011 * wind * Math.sin(t * 0.8 + seed) + 0.006 * Math.sin(t * 1.9 + seed * 2) : 0, mid = q.sway && top < 500 ? 250 : y + (h * s) / 2;
        put(m, x + Math.sin(turn) * top * s, low ? y - LIFT : y + hang(mid) - mid, s); if (q.sx) m.scale.x *= q.sx; m.rotation.z = turn;
      }
      if (S.moon.length) {
        const M = S.moon, q = ((P + 1900 + W * 4) % W) - 1900; let i = 0; while (i < M.length - 1 && q > M[i + 1][0]) i++;
        const a = M[i], b = i + 1 < M.length ? M[i + 1] : [M[0][0] + W, ...M[0].slice(1)], f = smooth(clamp(((q - a[0]) / (b[0] - a[0]) - 0.15) / 0.7, 0, 1)), L = (j: number) => a[j] + (b[j] - a[j]) * f;
        put(this.moon, L(1) * (1 + 0.6 * wide), hang(L(2)) + 24 * wide, L(3) * (1 + 0.25 * wide)); this.moonSide = clamp(L(1) / 200, -1, 1);
      } else this.moonSide = -1;
    } else { this.moonSide = -1; this.shade('studio', 0); }
    for (const o of this.mist) { const span = 3640; let x = o.x + t * o.v * (0.4 + wind); x = ((((x + span / 2) % span) + span) % span) - span / 2; put(o.m, x, 1345, 1); }
    // The ring keeps its place behind the head
    const dist = 4.74 + 1.6, w = dist / Math.cos(PITCH) / F, s = Math.sin(az), c = Math.cos(az), [rx, ry] = this.ringC, back = 1.6 - Math.sin(PITCH) * ry * w;
    this.ring.scale.setScalar(w); this.ring.rotation.set(PITCH, az, 0, 'YXZ'); this.ring.position.set(-s * back + c * rx * w, 0.14 + Math.tan(PITCH) * dist + ry * w * Math.cos(PITCH), -c * back - s * rx * w);
  }
}
