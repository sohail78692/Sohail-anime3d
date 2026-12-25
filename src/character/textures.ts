import * as THREE from 'three';
import { clamp, lerp, noise3, rng, sstep } from '../core/math';
import motifs from './data/motifs.json';
import haori from './data/haori.json';
import { MAP, px, py } from './parts/faceMap';
import { mouthY } from './parts/headField';
import folds from './data/trouserFolds.json';
import shirtFolds from './data/shirtFolds.json';
import { KNOT, LAPEL, sashFold, sleeveWorn } from './parts/garment';

export type Ctx = CanvasRenderingContext2D;
export const canvas = (w: number, h: number): [HTMLCanvasElement, Ctx] => {
  const c = typeof document === 'undefined' ? (new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement) : document.createElement('canvas');
  c.width = w; c.height = h;
  // In a worker, paint on the CPU: the graphics card is busy preparing shaders at that moment
  return [c, c.getContext('2d', typeof document === 'undefined' ? { willReadFrequently: true } : undefined)!];
};
export function tex(c: HTMLCanvasElement, srgb = true, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Tiling height map from a function on the unit square. */
function heightTex(n: number, f: (u: number, v: number) => number) {
  const [c, x] = canvas(n, n), d = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = clamp(f(i / n, j / n)) * 255, o = (j * n + i) * 4;
    d.data[o] = d.data[o + 1] = d.data[o + 2] = v; d.data[o + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return tex(c, false, true);
}
/** Tileable noise by wrapping the lattice. */
const tn = (u: number, v: number, f: number, s = 0) => {
  const a = u * Math.PI * 2, b = v * Math.PI * 2, r = f / (Math.PI * 2);
  return noise3(Math.cos(a) * r + s, Math.sin(a) * r + Math.cos(b) * r * 1.3, Math.sin(b) * r * 1.3 + s * 2);
};

export const weaveTex = () => heightTex(256, (u, v) => {
  const k = 16, x = u * k * 2, y = v * k * 2, over = (Math.floor(x) + Math.floor(y)) % 2;
  const a = Math.sin((x % 1) * Math.PI), b = Math.sin((y % 1) * Math.PI);
  return 0.32 + 0.42 * (over ? a * (0.6 + 0.4 * b) : b * (0.6 + 0.4 * a)) + 0.16 * tn(u, v, 20, 3) + 0.12 * tn(u, v, 5, 7);
});
export const leatherTex = () => heightTex(256, (u, v) => {
  const n = Math.abs(tn(u, v, 26, 1)) + 0.6 * Math.abs(tn(u, v, 52, 9));
  return 0.35 + 0.8 * Math.sqrt(n) * 0.6 + 0.1 * tn(u, v, 6);
});
export const skinTex = () => heightTex(256, (u, v) => 0.5 + 0.22 * tn(u, v, 60, 2) + 0.16 * tn(u, v, 30, 5));

/** Painted skin: flat colour with a few drawn features. Layout in parts/faceMap.ts; white = plain skin. */
export function faceTex() {
  const [c, x] = canvas(MAP.w, MAP.h), S = MAP.face / (2 * MAP.half);
  x.fillStyle = '#fff'; x.fillRect(0, 0, MAP.w, MAP.h);
  type P2 = [number, number];
  /** Smooth curve through points, in a given coordinate map. */
  const spline = (p: P2[], M: (q: P2) => P2, closed: boolean, n = 14) => {
    const g = (i: number) => (closed ? p[(i + p.length) % p.length] : p[Math.min(p.length - 1, Math.max(0, i))]), o: P2[] = [];
    for (let i = 0; i < (closed ? p.length : p.length - 1); i++) for (let k = 0; k < n; k++) {
      const f = k / n, [a, b, d, e] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
      o.push(M([0, 1].map((q) => 0.5 * (2 * b[q] + (d[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * d[q] - e[q]) * f * f + (3 * b[q] - a[q] - 3 * d[q] + e[q]) * f ** 3)) as P2));
    }
    if (!closed) o.push(M(p[p.length - 1]));
    return o;
  };
  const fill = (p: P2[], col: string, M: (q: P2) => P2, blur = 0) => {
    x.filter = blur ? `blur(${blur}px)` : 'none'; x.fillStyle = col; x.beginPath(); spline(p, M, true).forEach(([a, b], k) => x[k ? 'lineTo' : 'moveTo'](a, b)); x.closePath(); x.fill(); x.filter = 'none';
  };
  /** Brush stroke: thickest at `peak`, pointed at both ends. */
  const ink = (p: P2[], w: number, col: string, M: (q: P2) => P2, peak = 0.5, tip = 0.05) => {
    const q = spline(p, M, false), n = q.length - 1, L: P2[] = [], R: P2[] = [];
    q.forEach(([a, b], i) => {
      const u = q[Math.max(0, i - 1)], v = q[Math.min(n, i + 1)], l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1, t = i / n;
      const h = (w / 2) * Math.max(tip, Math.sin((Math.PI / 2) * (t < peak ? t / peak : (1 - t) / (1 - peak))) ** 0.8), nx = (-(v[1] - u[1]) / l) * h, ny = ((v[0] - u[0]) / l) * h;
      L.push([a + nx, b + ny]); R.unshift([a - nx, b - ny]);
    });
    x.fillStyle = col; x.beginPath(); [...L, ...R].forEach(([a, b], k) => x[k ? 'lineTo' : 'moveTo'](a, b)); x.closePath(); x.fill();
  };
  const glow = (a: number, b: number, rx: number, ry: number, col: string, k: number) => {
    x.save(); x.translate(px(a), py(b)); x.scale(rx * S, ry * S);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(${col},${k})`); g.addColorStop(0.6, `rgba(${col},${k * 0.45})`); g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g; x.fillRect(-1, -1, 2, 2); x.restore();
  };
  // Colours are written as they should appear and stored relative to plain skin, which the material multiplies in.
  const SKIN = [0xe9, 0xba, 0xa6], C = (hex: string) => `rgb(${SKIN.map((b, k) => Math.min(255, Math.round((parseInt(hex.slice(1 + 2 * k, 3 + 2 * k), 16) / b) * 255)))})`;
  const SHADE = C('#c48f80'), DEEP = C('#9a6858'), LINE = C('#46241f');
  for (const s of [-1, 1]) {
    const F = ([a, b]: P2): P2 => [px(a * s), py(b)];
    
    // Shapes below are traced from the art, brought back to a straight-on view of the head.
    fill([[0.04, 0.535], [0.08, 0.545], [0.13, 0.556], [0.19, 0.578], [0.24, 0.586], [0.262, 0.565], [0.254, 0.54], [0.232, 0.541], [0.205, 0.55], [0.17, 0.547], [0.13, 0.53], [0.1, 0.508], [0.086, 0.484], [0.066, 0.49], [0.048, 0.505]], C('#e0ac9b'), F, 6); // socket
    fill([[0.142, 0.558], [0.1, 0.543], [0.05, 0.529], [0.044, 0.512], [0.052, 0.502], [0.068, 0.498], [0.09, 0.508], [0.112, 0.527]], C('#c4897b'), F, 3); // shadow between brow and nose
    fill([[0.095, 0.49], [0.105, 0.514], [0.145, 0.531], [0.18, 0.5435], [0.209, 0.5445], [0.234, 0.536], [0.236, 0.52], [0.19, 0.53], [0.14, 0.515]], C('#f0cabb'), F, 1.5); // lit lid
    ink([[0.1, 0.51], [0.118, 0.5245], [0.145, 0.5345], [0.18, 0.547], [0.209, 0.548], [0.236, 0.538]], 14, C('#8b4f45'), F, 0.4); // crease
    ink([[0.108, 0.444], [0.135, 0.4405], [0.16, 0.4395], [0.19, 0.4425], [0.216, 0.453], [0.236, 0.474]], 11, C('#a8685c'), F, 0.55); // lower lid
    ink([[0.077, 0.449], [0.081, 0.459], [0.089, 0.47], [0.097, 0.482]], 10, LINE, F, 0.6); // tear duct
    // Nostril and wing
    ink([[0.05, 0.322], [0.0475, 0.311], [0.04, 0.3035], [0.033, 0.3045]], 9, C('#8d5247'), F, 0.5);
    ink([[0.036, 0.305], [0.029, 0.3105], [0.02, 0.316], [0.009, 0.3135]], 17, LINE, F, 0.45);
    // Sternomastoid and collarbone
    ink([[0.205, 0.08], [0.175, -0.07], [0.12, -0.25], [0.06, -0.4], [0.048, -0.435]], 9, C('#9c6054'), F, 0.6);
    ink([[0.028, -0.47], [0.043, -0.425], [0.082, -0.406], [0.163, -0.425], [0.29, -0.4], [0.34, -0.39]], 11, C('#7d4a40'), F, 0.2);
    ink([[0.058, -0.49], [0.106, -0.475], [0.163, -0.48]], 8, C('#a8705f'), F, 0.4);
    // Blood under the skin: outer cheek, lids
    glow(s * 0.235, 0.4, 0.07, 0.15, '255,218,212', 0.35);
    glow(s * 0.17, 0.555, 0.11, 0.03, '255,206,198', 0.4);
  }
  const F = (q: P2): P2 => [px(q[0]), py(q[1])], my = mouthY;
  fill([[-0.03, 0.302], [0, 0.312], [0.03, 0.302], [0.018, 0.291], [0, 0.287], [-0.018, 0.291]], SHADE, F, 3); // under the tip
  glow(0, 0.335, 0.05, 0.035, '255,206,198', 0.42); // nose tip
  fill([[-0.007, 0.272], [0, 0.276], [0.007, 0.272], [0.006, 0.256], [0, 0.25], [-0.006, 0.256]], C('#d6a392'), F, 3); // philtrum
  // Lips: muted rose above, soft pink below, small shadow under them
  const lip = (h: (t: number) => number, col: string) => {
    x.filter = 'blur(1.5px)'; x.fillStyle = col; x.beginPath();
    for (let k = 0; k <= 60; k++) { const a = -0.1 + (0.196 * k) / 60; x[k ? 'lineTo' : 'moveTo'](px(a), py(my(a))); }
    for (let k = 60; k >= 0; k--) { const a = -0.1 + (0.196 * k) / 60, t = Math.min(1, Math.abs(a + 0.002) / 0.098); x.lineTo(px(a), py(my(a) + h(t))); }
    x.closePath(); x.fill(); x.filter = 'none';
  };
  lip((t) => 0.03 * Math.pow(1 - t ** 1.15, 1.1) - 0.009 * Math.exp(-((t / 0.17) ** 2)), C('#c27a72'));
  lip((t) => -0.0325 * Math.pow(Math.max(0, 1 - (t * 1.2) ** 2), 0.85), C('#eea398'));
  fill([[-0.042, 0.164], [-0.012, 0.169], [0.036, 0.167], [0.024, 0.156], [0, 0.152], [-0.022, 0.155]], C('#93604f'), F, 3);
  // Tone under the fringe
  const g = x.createLinearGradient(0, py(0.7), 0, py(0.645)); g.addColorStop(0, 'rgba(230,208,202,.85)'); g.addColorStop(1, 'rgba(230,208,202,0)');
  x.globalCompositeOperation = 'multiply'; x.fillStyle = g; x.fillRect(px(-0.33), 0, px(0.33) - px(-0.33), py(0.6)); x.globalCompositeOperation = 'source-over';
  // Ear, drawn in its own square: t runs from the back edge to the front, s from the top down.
  const E = ([t, s]: P2): P2 => [MAP.face + (0.08 + 0.84 * t) * MAP.ear, (0.04 + 0.92 * s) * MAP.ear];
  const eg = x.createLinearGradient(0, 0, 0, MAP.ear); eg.addColorStop(0, '#ffcfc6'); eg.addColorStop(0.55, '#ffeae5'); eg.addColorStop(1, '#ffd8d0');
  x.fillStyle = eg; x.fillRect(MAP.face + 4, 0, MAP.ear - 4, MAP.ear);
  fill([[0.8, 0.26], [0.66, 0.13], [0.44, 0.09], [0.24, 0.16], [0.13, 0.33], [0.13, 0.5], [0.2, 0.62], [0.2, 0.45], [0.27, 0.32], [0.42, 0.27], [0.5, 0.33], [0.6, 0.27], [0.68, 0.33]], C('#c48678'), E, 5);
  fill([[0.78, 0.26], [0.62, 0.14], [0.42, 0.12], [0.3, 0.2], [0.45, 0.21], [0.6, 0.25], [0.7, 0.32]], C('#a5665b'), E, 4);
  fill([[0.72, 0.36], [0.56, 0.42], [0.42, 0.52], [0.37, 0.63], [0.44, 0.71], [0.6, 0.71], [0.74, 0.72], [0.9, 0.79], [0.84, 0.69], [0.74, 0.6], [0.7, 0.5], [0.76, 0.42]], C('#b8766a'), E, 4);
  fill([[0.74, 0.36], [0.6, 0.41], [0.47, 0.5], [0.58, 0.5], [0.7, 0.47], [0.76, 0.42]], C('#7c463e'), E, 4);
  ink([[0.8, 0.3], [0.7, 0.16], [0.5, 0.085], [0.3, 0.11], [0.14, 0.26], [0.1, 0.44], [0.16, 0.62], [0.28, 0.74], [0.4, 0.785]], 24, C('#6b3a33'), E, 0.35);
  ink([[0.8, 0.27], [0.8, 0.36], [0.72, 0.45], [0.7, 0.53], [0.78, 0.64], [0.9, 0.76], [0.93, 0.8]], 34, C('#331a18'), E, 0.72);
  ink([[0.78, 0.35], [0.58, 0.4], [0.4, 0.53], [0.36, 0.65], [0.46, 0.73], [0.64, 0.72], [0.8, 0.77], [0.92, 0.805]], 20, C('#74423a'), E, 0.4);
  return tex(c);
}

/** Dark brown iris: near-black above and at the rim, warm light pooling in the lower half. */
export function eyeTex() {
  const N = 1024, [c, x] = canvas(N, N), m = N / 2, RX = (0.175 / 0.8) * m, RY = RX * 1.22;
  const g = x.createLinearGradient(0, m - RY * 1.25, 0, m + RY);
  g.addColorStop(0, '#9c7d76'); g.addColorStop(0.3, '#c9b0a8'); g.addColorStop(0.46, '#f7ebe5'); g.addColorStop(1, '#f9efea');
  x.fillStyle = g; x.fillRect(0, 0, N, N);
  const disc = (k: number, col: string | CanvasGradient, dy = 0) => { x.fillStyle = col; x.beginPath(); x.ellipse(m, m + dy, RX * k, RY * k, 0, 0, 7); x.fill(); };
  disc(1, '#170c0e');
  const i = x.createLinearGradient(0, m - RY, 0, m + RY);
  i.addColorStop(0, '#150a0c'); i.addColorStop(0.45, '#3a1c14'); i.addColorStop(0.74, '#74402c'); i.addColorStop(1, '#a5673f');
  disc(0.85, i);
  // Crescent of light low in the iris
  x.save(); x.beginPath(); x.ellipse(m, m, RX * 0.86, RY * 0.86, 0, 0, 7); x.clip(); x.filter = 'blur(9px)';
  x.fillStyle = 'rgba(205,134,92,.65)'; x.beginPath(); x.ellipse(m, m + RY * 0.68, RX * 0.55, RY * 0.24, 0, 0, 7); x.fill();
  // Lid shadow across the top
  x.fillStyle = 'rgba(14,7,9,.88)'; x.beginPath(); x.ellipse(m, m - RY * 0.82, RX * 1.2, RY * 0.62, 0, 0, 7); x.fill(); x.restore(); x.filter = 'none';
  disc(0.46, '#0c0607', -RY * 0.03);
  return tex(c);
}

/* ================= Garment patterns ================= */
type Contours = number[][][];
interface Motif { w: number; h: number; base: Contours; light?: Contours }
const M = motifs as unknown as Record<'kanji' | 'cloudA' | 'cloudB' | 'cloudC', Motif>;
const TONE = { cloth: '#211f28', mid: '#8a8396', dark: '#5d566a', light: '#bdb5c5', line: '#4a4356' };

function trace(x: Ctx, cs: Contours, ox: number, oy: number, sx: number, sy: number) {
  x.beginPath();
  for (const c of cs) { c.forEach(([a, b], k) => x[k ? 'lineTo' : 'moveTo'](ox + a * sx, oy + b * sy)); x.closePath(); }
}
/** Like `trace`, with the drawn corners rounded into brush curves. */
function brush(x: Ctx, cs: Contours, X: (a: number) => number, Y: (b: number) => number) {
  x.beginPath();
  for (const c of cs) {
    const n = c.length, P = (k: number): [number, number] => [X(c[k % n][0]), Y(c[k % n][1])];
    for (let k = 0; k < n; k++) {
      const [a, b] = P(k), [e, f] = P(k + 1), l = Math.hypot(e - a, f - b), r = Math.min(0.5, 16 / (l || 1)); // long runs stay straight
      if (!k) x.moveTo(a + (e - a) * r, b + (f - b) * r); else x.quadraticCurveTo(a, b, a + (e - a) * r, b + (f - b) * r);
      x.lineTo(e - (e - a) * r, f - (f - b) * r);
      if (k === n - 1) x.quadraticCurveTo(e, f, e + (P(1)[0] - e) * Math.min(0.5, 16 / (Math.hypot(P(1)[0] - e, P(1)[1] - f) || 1)), f + (P(1)[1] - f) * Math.min(0.5, 16 / (Math.hypot(P(1)[0] - e, P(1)[1] - f) || 1)));
    }
    x.closePath();
  }
}
/** Wave bands unrolled from the art: x 0..1000 across the panel, y millimetres above the edge. */
interface Panel { high: number; mid: Contours; light: Contours; line: Contours }
const WAVES = haori as unknown as Record<string, Panel>;
const CLOTH = '#1e1b22', WAVE = { mid: '#83788a', light: '#aca2ac', line: '#5a5062' };
/** Lay a panel between canvas columns x0 and x1 (x1 < x0 mirrors it); `from`..`to` keep part of its width. */
function waves(x: Ctx, name: string, x0: number, x1: number, foot: number, pxm: number, from = 0, to = 1) {
  const p = WAVES[name], sx = (x1 - x0) / 1000, sy = -pxm / 1000, a = x0 + (x1 - x0) * from, b = x0 + (x1 - x0) * to;
  x.save(); x.beginPath(); x.rect(Math.min(a, b), 0, Math.abs(b - a), foot + 40); x.clip();
  for (const k of ['mid', 'light', 'line'] as const) { brush(x, p[k], (q) => x0 + q * sx, (q) => foot + q * sy); x.fillStyle = WAVE[k]; x.fill('evenodd'); }
  x.restore();
}
/** The unbroken foot of the band, at the height where every traced panel ends. */
function swell(x: Ctx, x0: number, x1: number, foot: number, pxm: number) {
  for (const [col, h] of [[WAVE.mid, 0.046], [WAVE.light, 0.034]] as const) { x.fillStyle = col; x.fillRect(x0, foot - h * pxm, x1 - x0, h * pxm + 4); }
}
const mirrored = (c: HTMLCanvasElement, ox = 0) => { const t = tex(c); t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; t.offset.x = ox; return t; };

/** One drawn fold shadow: long, straight-sided, sharp at both ends, `w` wide at its fullest, `at` along its length. */
function wedge(x: Ctx, a: [number, number], b: [number, number], w: number, at = 0.62, bow = 0) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, P = (t: number, k: number): [number, number] => [a[0] + dx * t + nx * (k + bow * Math.sin(Math.PI * t)), a[1] + dy * t + ny * (k + bow * Math.sin(Math.PI * t))];
  x.beginPath(); x.moveTo(...a); x.quadraticCurveTo(...P(at * 0.55, w * 0.1), ...P(at, w * 0.5)); x.lineTo(...b); x.lineTo(...P(at * 0.9, -w * 0.5)); x.closePath(); x.fillStyle = FOLD; x.fill();
}
const FOLD = '#08070a';

export function coatTex() {
  const W = 3072, H = 1536, [c, x] = canvas(W, H), foot = H - 2, pxm = 1070, at = (u: number) => (1 - u) * W;
  x.fillStyle = CLOTH; x.fillRect(0, 0, W, H);
  // Folds: a few long pulls of differing length, given as [u, v] on the cloth. They start at the armpit, the elbow side or the gathered waist and die away in the open cloth.
  const fold = (u0: number, v0: number, u1: number, v1: number, w: number, at = 0.5) => wedge(x, [(1 - u0) * W, v0 * H], [(1 - u1) * W, v1 * H], w, at);
  // His right side, his left side
  fold(0.225, 0.2, 0.15, 0.43, 62, 0.42); fold(0.165, 0.07, 0.178, 0.23, 24); fold(0.2, 0.5, 0.232, 0.3, 40, 0.35);
  fold(0.775, 0.2, 0.86, 0.46, 58, 0.45); fold(0.84, 0.06, 0.825, 0.2, 22); fold(0.8, 0.5, 0.762, 0.33, 34, 0.35);
  // Behind: armholes to the waist, and the cinch pulling up and down
  fold(0.305, 0.23, 0.39, 0.45, 60, 0.4); fold(0.29, 0.34, 0.35, 0.485, 40, 0.5); fold(0.7, 0.24, 0.625, 0.42, 46, 0.4); fold(0.715, 0.3, 0.655, 0.487, 64, 0.55); fold(0.43, 0.49, 0.405, 0.385, 30, 0.35); fold(0.585, 0.49, 0.6, 0.41, 22, 0.35);
  // Skirt: a shadow beside each rolled fold, and shorter ones falling from the waist
  fold(0.385, 0.53, 0.445, 0.89, 84, 0.72); fold(0.612, 0.55, 0.665, 0.87, 74, 0.68); fold(0.52, 0.505, 0.5, 0.63, 30, 0.35); fold(0.46, 0.505, 0.475, 0.7, 34, 0.4); fold(0.57, 0.51, 0.555, 0.72, 34, 0.45); fold(0.69, 0.51, 0.72, 0.7, 40, 0.4);
  fold(0.3, 0.51, 0.285, 0.74, 38, 0.4); fold(0.24, 0.52, 0.225, 0.8, 44, 0.6); fold(0.8, 0.52, 0.835, 0.86, 52, 0.6); fold(0.13, 0.52, 0.125, 0.94, 60, 0.7); fold(0.87, 0.55, 0.878, 0.95, 60, 0.7);
  // The crest lines themselves, drawn in ink
  x.fillStyle = '#050407'; for (const [u0, v0, u1] of [[0.385, 0.54, 0.372], [0.6, 0.55, 0.598]]) { x.beginPath(); x.moveTo((1 - u0) * W, v0 * H); x.lineTo((1 - u1) * W + 4, H); x.lineTo((1 - u1) * W - 4, H); x.fill(); }
  // Creases of the gathered waist
  fold(0.63, 0.482, 0.47, 0.499, 13, 0.4); fold(0.36, 0.489, 0.5, 0.496, 10, 0.5); fold(0.7, 0.497, 0.61, 0.506, 12, 0.4);
  // Centre-back and side seams
  x.strokeStyle = 'rgba(0,0,0,.85)'; x.lineWidth = 3;
  for (const u of [0.5, 0.27, 0.73]) { x.beginPath(); x.moveTo(u * W, 0); x.lineTo(u * W, H); x.stroke(); }
  // Hem: every broad panel between two rolled folds carries its own painted wave; the valley beside each lapel stays black
  const TALL = 1.22; swell(x, at(0.86), at(0.15), foot, pxm * TALL);
  for (const [n, a, b] of [['hemA', 0.86, 0.745], ['hemA', 0.76, 0.6], ['hemB', 0.6, 0.385], ['hemC', 0.375, 0.25], ['hemE', 0.255, 0.15]] as const) waves(x, n, at(a), at(b), foot, pxm * TALL);
  x.fillStyle = CLOTH; x.beginPath(); for (const [u, v] of [[0.905, 1.01], [0.861, 1.01], [0.815, 0.94], [0.806, 0.87], [0.84, 0.76], [0.905, 0.7]]) x.lineTo(at(u), v * H); x.fill(); // the roll beside the left lapel stays dark
  // Kanji
  const k = M.kanji, h = 0.235 * H, w = 0.134 * W, ox = W / 2 - w / 2, oy = 0.155 * H;
  trace(x, k.base, ox, oy, w / k.w, h / k.h); x.fillStyle = '#b0a3ae'; x.fill('evenodd');
  // Pale line on the cut edge
  x.fillStyle = WAVE.light; x.fillRect(0, 0, 3, H); x.fillRect(W - 3, 0, 3, H);
  return mirrored(c);
}
/** Sleeve cloth seen from outside: canvas centre = outer side of the arm, left and right halves front and back. */
export function sleeveTex(side: number) {
  const W = 2048, H = 1024, [c, x] = canvas(W, H), foot = H - 2, pxm = H / 0.545, TALL = 1.3, D = haori as unknown as Record<string, Panel & { deep: Contours }>;
  x.fillStyle = CLOTH; x.fillRect(0, 0, W, H);
  // Where each side-to-side position in a painting falls round the cuff, seen from that painting's camera.
  const view = (az: number) => {
    const a = az * Math.PI / 180, rx = Math.cos(a), rz = -Math.sin(a), N = 720, q = (k: number) => { const p = sleeveWorn(side, 1, (k / N) * Math.PI * 2, 0); return p[0] * rx + p[2] * rz; };
    const l = Array.from({ length: N }, (_, k) => q(k)), lo = l.indexOf(Math.min(...l)), hi = l.indexOf(Math.max(...l)), dir = side > 0 ? -1 : 1, n = (((hi - lo) * dir) % N + N) % N;
    // lo to hi through the side that faces the camera; the canvas runs the way it looks from outside
    const at = (k: number) => 0.5 + (dir * (((lo + dir * k) % N + N) % N > N / 2 ? ((lo + dir * k) % N + N) % N - N : ((lo + dir * k) % N + N) % N)) / N, x0 = at(0);
    // Share the cloth out by what the painting shows, but never let it pile up or run backwards where the cuff turns away.
    const sum = [0]; for (let k = 0; k < n; k++) sum.push(sum[k] + Math.max((l[((lo + dir * (k + 1)) % N + N) % N] - l[((lo + dir * k) % N + N) % N]) / (l[hi] - l[lo]), 0.45 / n));
    return (t: number) => { const v = t * sum[n]; let k = 0; while (k < n - 1 && sum[k + 1] < v) k++; return (x0 + (k + (v - sum[k]) / (sum[k + 1] - sum[k])) / N) * W; };
  };
  const lay = (name: string, az: number) => {
    const X = view(az), a = X(0), b = X(1);
    for (const o of [0, -W, W]) {
      x.save(); x.beginPath(); x.rect(a + o, 0, b - a, H); x.clip();
      for (const k of ['mid', 'light', 'line'] as const) { brush(x, D[name][k], (q) => X(q / 1000) + o, (q) => foot - q * TALL * pxm / 1000); x.fillStyle = WAVE[k]; x.fill('evenodd'); }
      x.restore();
    }
    return [a, b];
  };
  swell(x, 0, W, foot, pxm * TALL);
  // Folds fall from the armhole: t across the sleeve from the outer edge to the body, as each painting shows it.
  for (const [az, outer] of (side > 0 ? [[30, 1], [168, 0]] : [[-30, 0], [168, 1]]) as [number, number][]) {
    const X = view(az), T = (t: number) => X(outer ? 1 - t : t), f = (t0: number, v0: number, t1: number, v1: number, w: number, at = 0.62) => { for (const o of [0, -W, W]) wedge(x, [T(t0) + o, v0 * H], [T(t1) + o, v1 * H], w, at); };
    f(0.97, 0.14, 0.93, 0.82, 74, 0.6); f(0.68, 0.12, 0.84, 0.68, 78, 0.6); f(0.47, 0.12, 0.4, 0.62, 44, 0.55); f(0.3, 0.2, 0.17, 0.66, 32, 0.6);
  }
  // Loose puffs of a second painting, turned round, fill the dark between the painted ones.
  const puffs = (name: string, az: number, dy: number, t0: number, t1: number) => {
    const X = view(az), ys = (c: number[][], a: number) => c.map((q) => q[a]), base = D[name].mid.filter((c) => Math.min(...ys(c, 1)) > 62);
    const on = (c: number[][]) => base.some((b) => [0, 1].every((a) => Math.min(...ys(c, a)) >= Math.min(...ys(b, a)) - 2 && Math.max(...ys(c, a)) <= Math.max(...ys(b, a)) + 2)); // highlights belong to a kept puff
    for (const o of [0, -W, W]) for (const k of ['mid', 'light'] as const) { brush(x, (k === 'mid' ? base : D[name][k].filter(on)), (q) => X(lerp(t1, t0, q / 1000)) + o, (q) => foot - (q + dy) * TALL * pxm / 1000); x.fillStyle = WAVE[k]; x.fill('evenodd'); }
  };
  if (side > 0) { puffs('sleeveRl', 30, -14, 0.05, 0.95); puffs('sleeveLf', 168, 8, 0.02, 0.9); } else { puffs('sleeveLf', -44, 4, 0, 0.95); puffs('sleeveRl', 168, -10, 0.05, 0.95); }
  const [, B1] = lay(side > 0 ? 'sleeveLf' : 'sleeveRb', side > 0 ? 30 : 168), [A0, B0] = lay(side > 0 ? 'sleeveLb' : 'sleeveRl', side > 0 ? 168 : -44);
  const [A1] = [view(side > 0 ? 30 : 168)(0)];
  // Plain stretches between the two painted panels get a rolling swell and a loose curl of their own.
  for (const [p, q] of [[B1, A0], [B0, A1]]) {
    const w = (((q - p) % W) + W) % W; if (w < 40 || w > 0.6 * W) continue;
    for (const o of [0, -W, W]) {
      for (const [col, h, k] of [[WAVE.mid, 0.046, 0.042], [WAVE.light, 0.034, 0.034]] as const) {
        x.beginPath(); x.moveTo(p + o, foot + 40);
        for (let i = 0; i <= 80; i++) { const t = i / 80, m = Math.max(1, Math.round(w / 260)), f = (t * m) % 1; x.lineTo(p + o + t * w, foot - TALL * pxm * (h + k * Math.pow(Math.sin(Math.PI * Math.pow(f, 0.75)), 2))); }
        x.lineTo(p + w + o, foot + 40); x.closePath(); x.fillStyle = col; x.fill();
      }
      if (w > 150) { // a drifting curl borrowed from the back of the left cuff
        const c = D.sleeveLb.mid.filter((r) => Math.min(...r.map((v) => v[1])) > 70).sort((r, v) => v.length - r.length)[0], l = Math.min(...c.map((v) => v[0])), r = Math.max(...c.map((v) => v[0])), k = Math.min(w * 0.7, 260);
        brush(x, [c], (v) => p + o + w / 2 - k / 2 + ((v - l) / (r - l)) * k, (v) => foot - (v - 25) * TALL * pxm / 1000); x.fillStyle = WAVE.mid; x.fill('evenodd');
      }
    }
  }
  return mirrored(c, 0.5);
}
/** Inner cloth: dark up inside the coat, a drifting pale band at the hem, and the pale strip turned out along each front edge. */
export function liningTex() {
  const W = 2048, H = 1024, [c, x] = canvas(W, H), g = x.createLinearGradient(0, 0, 0, H), foot = H - 1, X = (u: number) => (1 - u) * W;
  g.addColorStop(0, '#0f0d12'); g.addColorStop(0.55, '#19161c'); g.addColorStop(0.75, '#3a343f'); g.addColorStop(1, '#4a4350');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // The inside of his right front stays in shadow
  const dusk = x.createLinearGradient(X(0.42), 0, X(0.3), 0); dusk.addColorStop(0, 'rgba(24,21,27,0)'); dusk.addColorStop(1, 'rgba(24,21,27,.9)');
  for (const [n, a, b] of [['hemA', 0.92, 0.72], ['hemB', 0.74, 0.5], ['hemC', 0.52, 0.38], ['hemB', 0.4, 0.16]] as const) for (const [k, col] of [['mid', '#756a78'], ['light', '#94889a']] as const) {
    x.save(); x.beginPath(); x.rect(X(a), 0, X(b) - X(a), H); x.clip(); brush(x, WAVES[n][k], (q) => lerp(X(a), X(b), q / 1000), (q) => foot - q * 0.9); x.fillStyle = col; x.fill('evenodd'); x.restore();
  }
  x.fillStyle = dusk; x.fillRect(X(0.42), 0, W - X(0.42), H);
  for (const s of [0, 1]) {
    // d: distance from the raw edge as a share of the strip
    const at = (d: number) => (s ? W - d * LAPEL * W : d * LAPEL * W), poly = (col: string, ...p: number[]) => { x.fillStyle = col; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(at(p[i]), p[i + 1] * H); x.fill(); };
    poly(CLOTH, -0.02, 0, 1.06, 0, 1.06, 0.3, -0.02, 0.3); poly(WAVE.light, 0.8, 0.035, 1.05, 0.035, 1.05, 1.01, -0.02, 1.01, -0.02, 0.3, 0.8, 0.29);
    // Faint planes of shade, a step darker, where the strip turns under the hand and drifts toward the hem
    poly('#978d9b', 1.05, 0.5, 0.62, 0.55, 0.3, 0.7, 0.52, 0.665, 0.42, 0.79, 0.68, 0.7, 0.74, 0.8, 1.05, 0.68); poly('#9d93a0', -0.02, 0.62, 0.1, 0.7, 0.06, 0.8, 0.2, 0.86, -0.02, 0.93);
    x.save(); x.beginPath(); x.rect(Math.min(at(0), at(1.05)), 0, LAPEL * 1.05 * W, H); x.clip(); brush(x, WAVES.hemB.mid, (q) => lerp(at(1.25), at(-0.35), q / 1000), (q) => 0.97 * H - q * 0.95); x.fillStyle = '#a095a4'; x.fill('evenodd'); x.restore();
  }
  return mirrored(c);
}
/** Stand collar: black, with a fine pale line along the top and the front edges. */
export function collarTex() {
  const [c, x] = canvas(1024, 192); x.fillStyle = WAVE.light; x.fillRect(0, 0, 1024, 192); x.fillStyle = CLOTH; x.fillRect(6, 5, 1012, 187); return tex(c);
}
/** Near-black inside of the sleeves, a little lighter at the cuff. */
export function sleeveLiningTex() {
  const [c, x] = canvas(8, 256), g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#0c0b0f'); g.addColorStop(0.7, '#15131a'); g.addColorStop(1, '#2a2631'); x.fillStyle = g; x.fillRect(0, 0, 8, 256); return tex(c);
}
/** Blade, spine to edge: light bevel, near-black flat, polished band with a white hairline. */
export function steelTex() {
  const W = 1024, H = 256, [c, x] = canvas(W, H), Y = (v: number) => (1 - v) * H;
  const band = (v0: number, v1: number, stops: [number, string][], along: boolean) => { const g = along ? x.createLinearGradient(0, 0, W, 0) : x.createLinearGradient(0, Y(v0), 0, Y(v1)); stops.forEach(([o, k]) => g.addColorStop(o, k)); x.fillStyle = g; x.fillRect(0, Y(v1), W, (v1 - v0) * H); };
  band(0, 0.21, [[0, '#d9d1d9'], [0.1, '#8f8a96'], [0.2, '#cfc7cf'], [0.42, '#efe8ed'], [0.55, '#aaa3ad'], [0.7, '#ddd5dc'], [0.88, '#fbf6f8'], [1, '#ffffff']], true);
  band(0.21, 0.69, [[0, '#0c0b0f'], [0.3, '#17161b'], [0.62, '#26252d'], [1, '#0f0e12']], false);
  band(0.69, 1, [[0, '#a7a1ae'], [0.3, '#c9c3cd'], [0.6, '#dcd6de'], [0.68, '#ffffff'], [1, '#ffffff']], false);
  // Long soft reflections drifting along the polish
  x.globalCompositeOperation = 'screen'; const g = x.createLinearGradient(0, 0, W, 0); [[0, 0], [0.12, 0.05], [0.3, 0.3], [0.42, 0.05], [0.62, 0.12], [0.8, 0.5], [0.92, 0.35], [1, 0.5]].forEach(([o, a]) => g.addColorStop(o, `rgba(235,225,235,${a})`));
  x.fillStyle = g; x.fillRect(0, 0, W, Y(0.7)); x.globalCompositeOperation = 'source-over';
  return tex(c);
}
export function tongueTex() {
  const [c, x] = canvas(256, 768); x.fillStyle = '#e8e2e8'; x.fillRect(0, 0, 256, 768);
  // Inset seam and the small label near the top edge
  x.strokeStyle = '#6f6877'; x.lineWidth = 3; x.beginPath(); x.moveTo(20, 768); x.lineTo(20, 70); x.quadraticCurveTo(22, 34, 58, 30); x.lineTo(198, 30); x.quadraticCurveTo(234, 34, 236, 70); x.lineTo(236, 768); x.stroke();
  const k = M.kanji, s = 0.6; trace(x, k.base, 128 - (k.w / 2) * s, 62, s, s * 1.12); x.fillStyle = '#17151b'; x.fill('evenodd');
  return tex(c);
}

/**
 * Trouser paint: two-tone fold shapes traced from the art into the leg chart (left leg at u 0-.45, right at .45-.9),
 * plus seams and ribs. The strip at u .9-1 holds the cargo pocket: front panel, flap and plain swatches.
 */
export function trouserTex() {
  const planes = [[19, 0.99, 25, 0.86, 20, 0.7, 14, 0.62, 13, 0.76], [-17, 0.98, -13, 0.84, -22, 0.64, -31, 0.55, -25, 0.74], [-55, 0.94, -53, 0.8, -62, 0.62, -66, 0.7, -60, 0.84], [72, 0.9, 79, 0.76, 74, 0.6, 69, 0.74], [38, 0.98, 42, 0.88, 36, 0.8], [112, 0.92, 119, 0.78, 110, 0.6, 104, 0.74], [172, 0.9, 178, 0.76, 170, 0.62, 165, 0.76], [-10, 0.5, 6, 0.45, 20, 0.37, 2, 0.41]];
  const W = 2048, HT = 2048, [c, x] = canvas(W, HT), lit = '#ffffff', dark = '#3b3740';
  x.fillStyle = lit; x.fillRect(0, 0, W, HT);
  const LW = W * 0.45, Y = (q: number) => HT * (1 - (q - 0.095) / 0.967);
  (['L', 'R'] as const).forEach((s, k) => {
    const ox = k * LW, X = (a: number) => ox + ((a + 180) / 360) * LW;
    x.save(); x.beginPath(); x.rect(ox, 0, LW, HT); x.clip();
    x.beginPath();
    for (const p of folds[s]) { for (let i = 0; i < p.length; i += 2) { const px = ox + (p[i] / 4096) * LW, py = HT * (1 - p[i + 1] / 4096); if (i) x.lineTo(px, py); else x.moveTo(px, py); } x.closePath(); }
    x.fillStyle = dark; x.fill('evenodd');
    // Sock and ribbed cuff
    x.fillStyle = dark; x.fillRect(ox, Y(0.2), LW, HT); x.fillRect(ox, Y(0.249), LW, Y(0.24) - Y(0.249));
    for (const [a, w] of [[-150, 26], [130, 20], [60, 7]]) { x.beginPath(); x.moveTo(X(a - w), Y(0.246)); x.lineTo(X(a + w), Y(0.246)); x.lineTo(X(a + w * 0.7), Y(0.2)); x.lineTo(X(a - w * 0.5), Y(0.2)); x.fill(); }
    x.lineWidth = 1.6; x.strokeStyle = '#8d8892';
    for (let a = -180; a < 180; a += 7.5) { x.beginPath(); x.moveTo(X(a), Y(0.24)); x.lineTo(X(a), Y(0.201)); x.stroke(); }
    // Outer seam with its pressed edge, and the centre seam
    const line = (pts: [number, number][], w: number, col: string) => { x.lineWidth = w; x.strokeStyle = col; x.lineJoin = 'round'; x.beginPath(); pts.forEach(([a, q], i) => (i ? x.lineTo(X(a), Y(q)) : x.moveTo(X(a), Y(q)))); x.stroke(); };
    const seam: [number, number][] = [[62, 0.6], [55, 0.52], [50, 0.46], [51, 0.42], [46, 0.38], [44, 0.35], [49, 0.315], [46, 0.29], [47, 0.262], [45, 0.243]];
    line(seam.map(([a, q]) => [a + 1.1, q]), 2, '#d9d4de'); line(seam, 2.8, '#17151a');
    line([[95, 1.05], [93, 0.9], [88, 0.82]], 2.4, '#17151a');
    // Pleats running down from the sash: a pressed line each, with a tapering shadow beside it
    const pleat = (a0: number, q1: number, da: number, w: number) => {
      const at = (t: number, o = 0): [number, number] => [a0 + da * Math.pow(t, 0.8) + o, lerp(1.055, q1, t)], T = Array.from({ length: 13 }, (_, i) => i / 12);
      const strip = (col: string, f: (t: number) => number, g: (t: number) => number) => { x.fillStyle = col; x.beginPath(); for (const t of T) x.lineTo(X(at(t, f(t))[0]), Y(at(t)[1])); for (const t of [...T].reverse()) x.lineTo(X(at(t, g(t))[0]), Y(at(t)[1])); x.fill(); };
      strip(dark, () => 0, (t) => w * Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 1.5); strip('#17151a', (t) => -0.7 * (1 - t), (t) => 0.7 * (1 - t));
    };
for (const [a, q, d] of [[66, 0.8, 5], [30, 0.7, -7], [-6, 0.62, -12], [-46, 0.66, -10], [12, 0.6, -8]]) pleat(a - 2.2, q, d, 0.3);
    // Planes that catch the moon: long, angular, one tone up
    x.globalCompositeOperation = 'multiply'; x.fillStyle = '#c0bdc3'; x.fillRect(ox, 0, LW, HT); x.globalCompositeOperation = 'lighten';
    const plane = (...p: number[]) => { x.fillStyle = '#ece8ef'; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(X(p[i]), Y(p[i + 1])); x.fill(); };
    planes.forEach((p) => plane(...p));
    // Long diagonals across the shaded inside of the leg
    for (const p of [[-134, 0.66, -127, 0.655, -96, 0.5, -84, 0.425, -99, 0.47], [-118, 0.72, -113, 0.72, -92, 0.6, -80, 0.52, -96, 0.575], [-150, 0.56, -143, 0.55, -122, 0.43, -132, 0.45]]) { x.fillStyle = '#aaa7af'; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(X(p[i]), Y(p[i + 1])); x.fill(); } x.globalCompositeOperation = 'source-over';
    const r = rng(k + 5);
    for (let a = -170; a < 180; a += 7 + 6 * r()) { const L = 0.02 + 0.05 * r() ** 2, w = 1.6 + 1.8 * r(); x.fillStyle = dark; x.beginPath(); x.moveTo(X(a - w), Y(1.06)); x.lineTo(X(a + w), Y(1.06)); x.lineTo(X(a + (r() - 0.6) * 5), Y(1.022 - L)); x.fill(); }
    x.restore();
  });
  // Cargo pocket panel (v .5-1) and flap (v .3-.5), then swatches: lit .2-.3, wall .1-.2, black 0-.1
  const px = W * 0.9, pw = W * 0.1, mid = '#a8a4ae', ink = '#17151a';
  const area = (v0: number, v1: number) => ({
    fill: (col: string, ...p: number[]) => { x.fillStyle = col; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(px + p[i] * pw, HT * (1 - lerp(v1, v0, p[i + 1]))); x.closePath(); x.fill(); },
    line: (col: string, w: number, ...p: number[]) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(px + p[i] * pw, HT * (1 - lerp(v1, v0, p[i + 1]))); x.stroke(); },
  });
  const all = [0, 0, 1, 0, 1, 1, 0, 1], B = area(0.5, 1), F = area(0.3, 0.5), sw = (v0: number, col: string) => area(v0, v0 + 0.1).fill(col, ...all);
  sw(0, ink); sw(0.1, '#6d6872');
  B.fill(lit, ...all);
  // Soft creases sagging from the flap toward the bottom corners
  B.fill(mid, 0.06, 0.17, 0.2, 0.42, 0.42, 0.7, 0.56, 0.93, 0.3, 0.72, 0.13, 0.45);
  B.fill(mid, 0.66, 0.16, 0.74, 0.45, 0.9, 0.74, 0.72, 0.58);
  B.fill(dark, 0.07, 0.95, 0.12, 0.78, 0.2, 0.9, 0.42, 0.95); B.fill(dark, 0.93, 0.6, 0.82, 0.9, 1, 0.96, 1, 0.9);
  B.fill(dark, 0.76, 0.02, 0.82, 0.2, 0.85, 0.32, 0.95, 0.52, 1, 0.45, 1, 0.02); B.fill(dark, 0.49, 0.02, 0.57, 0.12, 0.615, 0.24, 0.62, 0.02);
  B.fill(dark, 0, 0, 1, 0, 1, 0.17, 0.62, 0.135, 0, 0.15);
  B.fill(dark, 0, 0.955, 1, 0.955, 1, 1, 0, 1);
  // Inner panel with its own small flap
  B.fill(dark, 0.14, 0.4, 0.86, 0.4, 0.86, 0.425, 0.14, 0.425);
  B.line(ink, 3.6, 0.14, 0.25, 0.86, 0.25, 0.86, 0.4, 0.14, 0.4, 0.14, 0.25); B.line(ink, 3, 0.19, 0.4, 0.19, 0.87, 0.81, 0.87, 0.81, 0.4);
  B.line(ink, 2.4, 0.07, 0.15, 0.07, 0.915, 0.93, 0.915, 0.93, 0.15);
  B.line('#e6e1ea', 5, 0.035, 0.1, 0.035, 0.945, 0.97, 0.945); B.line(ink, 4.5, 0.62, 0, 0.625, 0.35, 0.605, 0.6, 0.6, 0.93, 0.58, 1); B.line(ink, 5, 0, 0, 0, 1, 1, 1, 1, 0);
  F.fill(lit, ...all); F.fill(mid, 0.68, 0, 0.7, 0.35, 0.68, 0.9, 1, 0.9, 1, 0); F.fill(dark, 0.86, 0.06, 0.89, 0.4, 0.88, 0.8, 1, 0.9, 1, 0);
  F.line('#e6e1ea', 6, 0.02, 0.03, 0.02, 0.95, 0.98, 0.95); F.line(ink, 2.6, 0.97, 0.13, 0.08, 0.13, 0.08, 0.72, 0.13, 0.82, 0.97, 0.82); F.line(ink, 5, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0);
  x.globalCompositeOperation = 'multiply'; x.fillStyle = '#c0bdc3'; x.fillRect(px, 0, pw, HT * 0.7); x.fillRect(px, HT * 0.8, pw, HT); x.globalCompositeOperation = 'source-over';
  // Edges that catch the light
  const hi = '#ffffff';
  B.line(hi, 7, 0.03, 0.16, 0.03, 0.95, 0.97, 0.95); B.line(hi, 4, 0.155, 0.27, 0.845, 0.27); B.line(hi, 4, 0.21, 0.44, 0.21, 0.855); B.line(hi, 4, 0.645, 0.45, 0.63, 0.86);
  F.line(hi, 8, 0.025, 0.04, 0.025, 0.95, 0.975, 0.95, 0.975, 0.5);
  return tex(c);
}

/** Shirt paint: body chart at u 0-.75 (azimuth, row), sleeves at .76-.99 (round, along); lit swatch along the bottom edge. */
export function shirtTex() {
  const W = 2048, HT = 1024, BW = W * 0.75, [c, x] = canvas(W, HT), mid = '#b4b0b8', dark = '#57535c', ink = '#1b191e';
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, HT);
  const paint = (ps: number[][], col: string) => { x.beginPath(); for (const p of ps) { for (let i = 0; i < p.length; i += 2) x[i ? 'lineTo' : 'moveTo']((p[i] / 4096) * BW, (p[i + 1] / 4096) * HT); x.closePath(); } x.fillStyle = col; x.fill('evenodd'); };
  paint(shirtFolds.mid, mid); paint(shirtFolds.dark, dark);
  // Long pulls running from the armpits and chest down to the sash
  const slash = (col: string, ...p: number[]) => { x.fillStyle = col; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo((p[i] / (Math.PI * 2) + 0.5) * BW, (p[i + 1] / 0.66) * HT); x.fill(); };
  slash(mid, 1.02, 0.24, 0.86, 0.36, 0.52, 0.5, 0.2, 0.58, 0.46, 0.47, 0.74, 0.35); slash(dark, 0.95, 0.33, 0.78, 0.42, 0.5, 0.52, 0.72, 0.41);
  slash(mid, 0.62, 0.21, 0.5, 0.3, 0.3, 0.4, 0.44, 0.29); slash(mid, -1.0, 0.25, -0.82, 0.38, -0.5, 0.5, -0.16, 0.57, -0.46, 0.46, -0.72, 0.35); slash(dark, -0.88, 0.37, -0.66, 0.46, -0.36, 0.54, -0.62, 0.43);
  slash(mid, -0.5, 0.24, -0.4, 0.33, -0.22, 0.42, -0.34, 0.32);
  // Placket: the overlapping edge and its stitching
  const col = (phi: number) => (phi / (Math.PI * 2) + 0.5) * BW, row = (q: number) => (q / 0.66) * HT;
  x.strokeStyle = ink; x.lineWidth = 2.6; x.beginPath(); x.moveTo(col(-0.02), row(0.2)); x.lineTo(col(-0.02), row(0.62)); x.stroke();
  x.strokeStyle = mid; x.lineWidth = 1.6; x.beginPath(); x.moveTo(col(0.085), row(0.22)); x.lineTo(col(0.085), row(0.62)); x.stroke();
  // Sleeves: slanting folds round the elbow, a shaded underside and the cuff
  const S = (u: number, l: number): [number, number] => [W * (0.76 + 0.23 * u), ((l + 0.055) / 0.565) * HT];
  const wedge = (col2: string, ...p: number[]) => { for (const o of [-1, 0, 1]) { x.save(); x.beginPath(); x.rect(W * 0.76, 0, W * 0.23, HT); x.clip(); x.fillStyle = col2; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(...S(p[i] + o, p[i + 1])); x.fill(); x.restore(); } };
  wedge(mid, 0.36, 0.02, 0.62, 0.02, 0.66, 0.2, 0.6, 0.43, 0.42, 0.43, 0.34, 0.2);
  for (const [u, l, w, h, sl] of [[0.55, 0.2, 0.34, 0.022, 0.03], [0.62, 0.245, 0.42, 0.026, -0.035], [0.45, 0.29, 0.4, 0.024, 0.035], [0.7, 0.33, 0.3, 0.018, -0.03], [0.2, 0.36, 0.3, 0.02, 0.03], [0.5, 0.43, 0.6, 0.016, 0.006], [0.0, 0.425, 0.3, 0.014, -0.01]])
    wedge(dark, u - w / 2, l - sl, u - w * 0.1, l - h * 0.4, u + w / 2, l + sl, u + w * 0.05, l + h);
  x.fillStyle = ink; const cy = S(0, 0.449)[1]; x.fillRect(W * 0.76, cy, W * 0.23, 3.2); x.fillStyle = mid; x.fillRect(W * 0.76, S(0, 0.503)[1], W * 0.23, 2);
  // Swatches: under the sash (hidden) and collar
  x.fillStyle = '#fff'; x.fillRect(0, HT * 0.955, BW, HT * 0.045);
  return tex(c);
}

/** Sash paint in its true colours: fold lines, laps and streaks gathering into the knot. */
export function sashTex() {
  const W = 2048, HT = 1024, [c, x] = canvas(W, HT), H2 = HT / 2, lit = '#7a7180', mid = '#635b69', dark = '#3e384a', ink = '#1b181f', hi = '#8b8191';
  x.fillStyle = lit; x.fillRect(0, 0, W, HT); x.lineCap = 'round'; x.lineJoin = 'round';
  const X = (phi: number) => (phi / (Math.PI * 2) + 0.5) * W, Y = (e: number) => ((1 - e) / 2) * H2, k0 = KNOT.phi;
  const P = (col: string, ...p: number[]) => { x.fillStyle = col; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(X(p[i]), Y(p[i + 1])); x.fill(); };
  // Broad tone breaks where the band turns away
  for (const [a, b] of [[-1.75, -1.0], [1.05, 1.8], [2.5, 3.0], [-2.9, -2.3]]) P(mid, a, 1, b, 1, b - 0.1, 0.1, b + 0.06, -1, a - 0.04, -1, a + 0.08, -0.2);
  const N = 160, phis = Array.from({ length: N + 1 }, (_, i) => -Math.PI + (i / N) * Math.PI * 2);
  for (const j of [0, 1] as const) {
    // Shadow under each lap
    x.fillStyle = mid; x.beginPath(); for (const p of phis) x.lineTo(X(p), Y(sashFold(p)[j])); for (const p of [...phis].reverse()) x.lineTo(X(p), Y(sashFold(p)[j] - 0.1 * Math.max(0, Math.sin(p * 2.3 + j * 2)) - 0.03)); x.fill();
    x.strokeStyle = ink; x.lineWidth = 5; x.beginPath(); for (const p of phis) x.lineTo(X(p), Y(sashFold(p)[j])); x.stroke();
  }
  // Streaks pulled toward the knot, both sides
  for (const s of [-1, 1]) for (const [d0, e0, d1, e1, w] of [[0.1, 0.6, 0.62, 0.86, 0.09], [0.1, 0.02, 0.85, -0.05, 0.1], [0.1, -0.5, 0.55, -0.78, 0.1]])
    P(dark, k0 + s * d0, e0 + w, k0 + s * d1, e1, k0 + s * d0, e0 - w);
  x.strokeStyle = ink; x.lineWidth = 7; x.strokeRect(-10, 0, W + 20, H2);
  // Knot, tuck and tails: local boxes with t running down
  const box = (u0: number, u1: number) => (col: string, ...p: number[]) => { x.fillStyle = col; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(W * lerp(u0, u1, p[i]), H2 + p[i + 1] * H2); x.fill(); };
  // The tube's face is the middle of its upper half (u about .25); t runs from bottom of the chart up
  const K = box(0.005, 0.125), T = box(0.13, 0.245);
  for (const o of [0, 0.5]) { K(mid, o + 0.02, 1, o + 0.13, 1, o + 0.1, 0.5, o + 0.12, 0, o + 0.02, 0); K(dark, o + 0.17, 0.95, o + 0.2, 0.6, o + 0.235, 0.12, o + 0.19, 0.4); K(dark, o + 0.33, 0.98, o + 0.31, 0.62, o + 0.27, 0.3, o + 0.34, 0.5); K(mid, o + 0.38, 0.1, o + 0.47, 0.1, o + 0.47, 0.9, o + 0.4, 0.6); T(mid, o + 0.02, 0, o + 0.16, 0, o + 0.12, 1, o + 0.02, 1); T(dark, o + 0.22, 0.9, o + 0.25, 0.5, o + 0.24, 0.15, o + 0.2, 0.5); }
  for (const u0 of [0.255, 0.505]) {
    const G = box(u0, u0 + 0.24), ln = (w: number, col: string, ...p: number[]) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(W * lerp(u0, u0 + 0.24, p[i]), H2 + p[i + 1] * H2); x.stroke(); };
    G(mid, 0, 0, 1, 0, 1, 0.05, 0.72, 0.12, 0.62, 0.34, 0.55, 0.12, 0.42, 0.42, 0.36, 0.14, 0.18, 0.2, 0, 0.07); G(dark, 0.4, 0, 0.56, 0, 0.52, 0.3, 0.5, 0.36, 0.45, 0.14); G(dark, 0.7, 0, 0.82, 0, 0.71, 0.17);
    G(mid, 0.0, 0.42, 0.14, 0.55, 0.1, 0.78, 0, 0.84); G(mid, 1, 0.55, 0.9, 0.7, 1, 0.8);
    ln(3, dark, 0.5, 0.34, 0.52, 0.6, 0.49, 0.74, 0.53, 0.93); ln(6, hi, 0.03, 0.1, 0.03, 0.97); ln(3.5, mid, 0.03, 0.955, 0.97, 0.955);
  }
  return tex(c);
}
