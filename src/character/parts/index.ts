import { Geo } from '../../core/geo';
import { Infl, Skinner, chainWeights, mixInfl } from '../../core/skin';
import { V3, clamp, lerp, sstep } from '../../core/math';
import { FINGERS, J, armDir, fingerJoints, handPoint, stretchAt, warp } from '../spec';
import { Rig } from '../skeleton';
import { buildBrows, buildEars, buildEyeLights, buildEyeball, buildHead, buildLashes, buildMouthLine } from './head';
import { buildHair, buildScalp } from './hair';
import { buildCoatBody, buildCollar, buildSash, buildShirt, buildShirtSleeve, buildShirtTrim, buildSleeve } from './clothing';
import { buildPockets, buildTrousers } from './trousers';
import { buildHand, nearestFinger } from './hands';
import { buildShoe, placeShoe } from './shoes';
import { buildKatana, buildSaya } from './katana';
import { buildBody } from './body';
import { CoatShape, COAT_CHAINS, COAT_LEVELS, SASH_TAILS, SLEEVE, SLEEVE_CHAINS, SLEEVE_LEVELS, coatSwing, coatWorn, sleeveSwing, sleeveWorn } from './garment';

/** Transferable mesh data. */
export interface PartData {
  name: string;
  p: Float32Array; n: Float32Array; uv: Float32Array; c: Float32Array; i: Uint32Array;
  si?: Uint16Array; sw?: Float32Array;
  /** blink target (absolute positions) */
  closed?: Float32Array;
  /** further shapes of the same cloth: positions, normals and tints as offsets */
  dp?: Float32Array; dn?: Float32Array; dc?: Float32Array;
}

const rig = new Rig(), B = (n: string) => rig.index[n];
const sideOf = (s: number) => (s > 0 ? 'L' : 'R');

function pack(name: string, g: Geo, skin?: Skinner, closed?: Geo): PartData {
  const d: PartData = { name, p: new Float32Array(g.p), n: new Float32Array(g.n), uv: new Float32Array(g.uv), c: new Float32Array(g.c), i: new Uint32Array(g.i) };
  if (closed) d.closed = new Float32Array(closed.p);
  if (skin) {
    const n = g.count; d.si = new Uint16Array(n * 4); d.sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const l = skin(g.P(i), i).filter((q) => q[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4), s = l.reduce((a, b) => a + b[1], 0) || 1;
      l.forEach(([b, w], k) => { d.si![i * 4 + k] = b; d.sw![i * 4 + k] = w / s; });
      if (!l.length) d.sw[i * 4] = 1;
      // Design space to final proportions
      const p = g.P(i), q = warp(p), k = stretchAt(p), m = g.N(i), L = Math.hypot(m[0], m[1] / k, m[2]) || 1;
      d.p.set(q, i * 3); d.n.set([m[0] / L, m[1] / k / L, m[2] / L], i * 3);
      if (d.closed) d.closed.set(warp(closed!.P(i)), i * 3);
    }
  }
  return d;
}

/* ---------- Skinning rules ---------- */
const only = (n: string): Skinner => { const w: Infl = [[B(n), 1]]; return () => w; };

/** Torso column with shoulder and arm influence toward the armholes. */
const torso = (armAmount = 1): Skinner => (p) => {
  const y = p[1], s = p[0] < 0 ? -1 : 1, ax = Math.abs(p[0]);
  const hip = 1 - sstep(1.0, 1.12, y), ch = sstep(1.14, 1.3, y), nk = sstep(1.5, 1.545, y) * sstep(0.12, 0.08, ax), sp = Math.max(0, 1 - hip - ch);
  let w: Infl = [[B('hips'), hip], [B('spine'), sp], [B('chest'), ch * (1 - nk)], [B('neck'), nk]];
  const S = sideOf(s);
  w = mixInfl(w, [[B('shoulder' + S), 1]], armAmount * 0.8 * sstep(0.05, 0.16, ax) * sstep(1.3, 1.44, y) * (1 - nk));
  return mixInfl(w, [[B('upperArm' + S), 1]], armAmount * 0.72 * sstep(0.135, 0.225, ax) * sstep(1.27, 1.42, y));
};
const head: Skinner = (p) => {
  const y = p[1];
  // Follows the head above the jaw line, blends down the neck.
  const back = sstep(0.02, -0.08, p[2]), h = sstep(1.536 + back * 0.03, 1.597 + back * 0.03, y + (p[2] > 0.05 ? 0.04 : 0)), n = sstep(1.455, 1.53, y);
  const w: Infl = [[B('head'), h], [B('neck'), (1 - h) * n], [B('chest'), (1 - h) * (1 - n)]];
  return mixInfl(w, [[B('shoulder' + sideOf(p[0])), 1]], 0.7 * sstep(0.06, 0.16, Math.abs(p[0])) * sstep(1.4, 1.45, y) * sstep(1.55, 1.5, y));
};
const arm = (s: number): Skinner => {
  const S = sideOf(s), j: V3[] = [J.shoulder(s), J.upperArm(s), J.lowerArm(s), J.hand(s)], b = [B('shoulder' + S), B('upperArm' + S), B('lowerArm' + S)];
  return (p) => chainWeights(p, j, b, [0, 0.055, 0.055]);
};
const leg = (s: number, lo = 0.86, hi = 1.0): Skinner => {
  const S = sideOf(s), j: V3[] = [J.upperLeg(s), J.lowerLeg(s), J.foot(s)], b = [B('upperLeg' + S), B('lowerLeg' + S)];
  return (p) => {
    const w = chainWeights(p, j, b, [0, 0.075]);
    const t = sstep(lo, hi, p[1] + 0.35 * Math.max(0, 0.06 - Math.abs(p[0])));
    return mixInfl(w, [[B('hips'), 1]], t);
  };
};
const legs: Skinner = (p, i) => {
  const l = leg(1)(p, i), r = leg(-1)(p, i);
  const w = lerp(0.0005, 0.03, sstep(0.8, 0.9, p[1]));
  return mixInfl(r, l, sstep(-w, w, p[0]));
};

/** Trousers: each half belongs to its leg; toward the crotch the inner faces share both legs, so the seat stays closed. */
const trouserSkin = (half: number): Skinner => (p, i) => {
  const s = i < half ? 1 : -1, own = leg(s, 0.64, 0.96)(p, i), k = sstep(0.54, 0.8, p[1]);
  return k <= 0 ? own : mixInfl(leg(-s, 0.64, 0.96)(p, i), own, lerp(1, 0.5 + 0.5 * sstep(0, 0.075, Math.max(0, p[0] * s)), k));
};

/** Bilinear weights over a sheet of spring chains. */
function sheet(group: string, chains: number, wrap: boolean, levels: number[], u: number, v: number): Infl {
  const x = wrap ? (((u % 1) + 1) % 1) * chains : clamp(u) * (chains - 1), a = Math.min(Math.floor(x), wrap ? chains - 1 : chains - 2), f = x - a;
  const c0 = a, c1 = wrap ? (a + 1) % chains : a + 1;
  // Along the chain: bone k spans level k..k+1; blend around the joints.
  let k = 0; while (k < levels.length - 2 && v > levels[k + 1]) k++;
  const t = clamp((v - levels[k]) / (levels[k + 1] - levels[k])), out: Infl = [];
  const put = (kk: number, w: number) => { if (w > 0) out.push([B(`${group}_${c0}_${kk}`), w * (1 - f)], [B(`${group}_${c1}_${kk}`), w * f]); };
  if (t < 0.5 && k > 0) { const w = 0.5 + t; put(k, w); put(k - 1, 1 - w); }
  else if (t > 0.5 && k < levels.length - 2) { const w = 1.5 - t; put(k, w); put(k + 1, 1 - w); }
  else put(k, 1);
  return out;
}
/** Coat body above the waist, from its worn position (see coatBind). */
const coatTorso = (p: V3): Infl => {
  const S = sideOf(p[0]), ax = Math.abs(p[0]), y = p[1], hip = 1 - sstep(1.0, 1.12, y), ch = sstep(1.14, 1.3, y);
  const w: Infl = [[B('hips'), hip], [B('spine'), Math.max(0, 1 - hip - ch)], [B('chest'), ch]];
  return mixInfl(w, [[B('shoulder' + S), 1]], 0.8 * sstep(0.05, 0.16, ax) * sstep(1.3, 1.44, y));
};
const coatSkin = (g: Geo): Skinner => (_p, i) => {
  const u = g.uv[i * 2], v = 1 - g.uv[i * 2 + 1], q = coatWorn(u, v), t = mixInfl(coatTorso(q), [[B('sleeve_up' + sideOf(q[0])), 1]], coatSwing(q)), w = sstep(0.455, 0.545, v);
  return w <= 0 ? t : mixInfl(t, sheet('coat', COAT_CHAINS, false, COAT_LEVELS, u, Math.max(v, COAT_LEVELS[0])), w);
};
const sleeveSkin = (g: Geo, s: number): Skinner => (_p, i) => {
  const S = sideOf(s), u = g.uv[i * 2], v = 1 - g.uv[i * 2 + 1], l = lerp(SLEEVE.l0, SLEEVE.l1, v), w = sstep(0.5, 0.68, v);
  // The armhole follows the coat body, then the upper arm, then the forearm.
  const arm = mixInfl([[B('sleeve_up' + S), 1]], [[B('sleeve_fore' + S), 1]], sstep(0.19, 0.36, l));
  const base = mixInfl(coatTorso(sleeveWorn(s, v, u * Math.PI * 2 * s)), arm, sleeveSwing(v));
  return w <= 0 ? base : mixInfl(base, sheet('sleeve' + S, SLEEVE_CHAINS, true, SLEEVE_LEVELS, u, Math.max(v, SLEEVE_LEVELS[0])), w);
};
const handSkin = (local: Geo, s: number): Skinner => {
  const S = sideOf(s), names = FINGERS.map((f) => f.name.toLowerCase());
  const chains = FINGERS.map((f, k) => ({ j: [handPoint(s, k ? 0.02 : 0.0, f.root[1] * 0.6, 0), ...fingerJoints(s, f)], b: [B('hand' + S), ...[1, 2, 3].map((q) => B(names[k] + q + S))] }));
  return (p, i) => {
    const l = local.P(i), a = l[0];
    if (a < 0.005) { const w = sstep(-0.03, 0.012, a); return [[B('hand' + S), w], [B('lowerArm' + S), 1 - w]]; }
    const [k, d] = nearestFinger(l), c = chains[k];
    const f = chainWeights(p, c.j, c.b, [0, k ? 0.011 : 0.016, 0.0075, 0.0065]);
    // Palm points that merely lie near a finger stay with the hand.
    return mixInfl(f, [[B('hand' + S), 1]], sstep(0.003, 0.012, d));
  };
};
const shoeSkin = (s: number): Skinner => (p) => {
  const S = sideOf(s), t = sstep(0.075, 0.135, p[2] + p[1] * 0.25), k = sstep(0.12, 0.2, p[1]) * 0.6;
  return [[B('toes' + S), t * (1 - k)], [B('foot' + S), (1 - t) * (1 - k)], [B('lowerLeg' + S), k]];
};
const hairSkin = (sway: number[], phi: number[]): Skinner => (_p, i) => {
  const x = ((((phi[i] % 360) + 360) % 360) / 45), a = Math.floor(x) % 8, f = x - Math.floor(x), w = sway[i] * 0.85;
  return [[B('head'), 1 - w], [B(`hair_${a}_0`), w * (1 - f)], [B(`hair_${(a + 1) % 8}_0`), w * f]];
};
const sashSkin = (g: Geo): Skinner => (p, i) => {
  const u = g.uv[i * 2], v = g.uv[i * 2 + 1];
  if (v < 0.4999 && u > 0.25) {
    const k = u < 0.5 ? 0 : 1, t = clamp(1 - v * 2) * 3, a = Math.min(2, Math.floor(t)), f = t - a;
    const w: Infl = f < 0.5 && a > 0 ? [[B(`sash_${k}_${a}`), 0.5 + f], [B(`sash_${k}_${a - 1}`), 0.5 - f]] : f > 0.5 && a < 2 ? [[B(`sash_${k}_${a}`), 1.5 - f], [B(`sash_${k}_${a + 1}`), f - 0.5]] : [[B(`sash_${k}_${a}`), 1]];
    return mixInfl([[B('hips'), 1]], w, sstep(0, 0.35, t));
  }
  return mixInfl([[B('hips'), 1]], [[B('spine'), 1]], sstep(1.02, 1.1, p[1]) * 0.6);
};
const pocketSkin: Skinner = (p, i) => leg(p[0] < 0 ? -1 : 1, 0.64, 0.96)(p, i);

/* ---------- Registry: each job yields one or more parts ---------- */
/** One cloth, three ways it hangs (see HEMS): the later ones travel as offsets from the first. */
const shapes = (names: string[], build: (s: CoatShape) => Geo[], skinOf: (g: Geo) => Skinner): PartData[] => {
  const [base, ...more] = ([0, 1, 2] as const).map(build);
  return names.map((name, m) => {
    const skin = skinOf(base[m]), d = pack(name, base[m], skin), l = more.map((q) => pack(name, q[m], skin));
    const all = (f: 'p' | 'n' | 'c') => { const n = d[f].length, o = new Float32Array(n * l.length); l.forEach((q, j) => { for (let i = 0; i < n; i++) o[j * n + i] = q[f][i] - d[f][i]; }); return o; };
    d.dp = all('p'); d.dn = all('n'); d.dc = all('c'); return d;
  });
};
export const JOBS: Record<string, () => PartData[]> = {
  head: () => { const h = buildHead(); return [pack('head', h.geo, head, h.closed)]; },
  face: () => {
    const l = buildLashes(), e = buildEyeball(), hi = buildEyeLights(), out: PartData[] = [];
    out.push(pack('ears', buildEars(), only('head')), pack('lashes', l.geo, only('head'), l.closed), pack('brows', buildBrows(), only('head')), pack('mouth', buildMouthLine(), only('head')));
    for (const S of ['L', 'R']) { out.push(pack('eye' + S, e.clone()), pack('eyelight' + S, hi.clone())); }
    return out;
  },
  hair: () => { const h = buildHair(); return [pack('hair', h.geo, hairSkin(h.sway, h.phi)), pack('scalp', buildScalp(), only('head'))]; },
  coat: () => {
    const k = buildCollar(), out = shapes(['coatOuter', 'coatLining'], (s) => { const b = buildCoatBody(s); return [b.outer.add(b.edge), b.inner]; }, coatSkin);
    const col: Skinner = (p) => { const n = 0.4 * sstep(1.52, 1.59, p[1]); return [[B('chest'), 1 - n], [B('neck'), n]]; };
    out.push(pack('collarOuter', k.outer.add(k.inner).add(k.edge), col));
    return out;
  },
  sleeves: () => [1, -1].flatMap((s) => shapes(['sleeveOuter' + sideOf(s), 'sleeveLining' + sideOf(s)], (h) => { const g = buildSleeve(s, h); return [g.outer.add(g.edge), g.inner]; }, (g) => sleeveSkin(g, s))),
  shirt: () => {
    const g = buildShirt(), t = buildShirtTrim();
    const near = torso(1);
    return [pack('shirt', g, near), pack('shirtTrim', t, near), ...[1, -1].map((s) => pack('shirtSleeve' + sideOf(s), buildShirtSleeve(s), (p, i) => mixInfl(arm(s)(p, i), torso(1)(p, i), sstep(0.09, 0, Math.hypot(p[0] - J.upperArm(s)[0], p[1] - J.upperArm(s)[1])) * 0.7)))];
  },
  sash: () => { const g = buildSash(); return [pack('sash', g, sashSkin(g))]; },
  trousers: () => { const g = buildTrousers(); return [pack('trousers', g, trouserSkin(g.count / 2)), pack('pockets', buildPockets(), pocketSkin)]; },
  hands: () => [1, -1].map((s) => { const h = buildHand(s); return pack('hand' + sideOf(s), h.geo, handSkin(h.local, s)); }),
  shoes: () => {
    const base = buildShoe(), out: PartData[] = [];
    for (const s of [1, -1]) for (const k of Object.keys(base) as (keyof typeof base)[]) {
      const g = placeShoe(base[k].clone(), s);
      out.push(pack(`shoe_${k}_${sideOf(s)}`, g, k === 'sock' ? () => [[B('lowerLeg' + sideOf(s)), 0.7], [B('foot' + sideOf(s)), 0.3]] : shoeSkin(s)));
    }
    return out;
  },
  sword: () => {
    const k = buildKatana(), s = buildSaya();
    return [...(Object.keys(k) as (keyof typeof k)[]).map((n) => pack('katana_' + n, k[n])), ...(Object.keys(s) as (keyof typeof s)[]).map((n) => pack('saya_' + n, s[n]))];
  },
  body: () => [pack('body', buildBody(), (p, i) => {
    const s = p[0] < 0 ? -1 : 1, d = armDir(s), u = J.upperArm(s), al = (p[0] - u[0]) * d[0] + (p[1] - u[1]) * d[1];
    if (p[1] < 0.98) return legs(p, i);
    return mixInfl(torso(1)(p, i), arm(s)(p, i), sstep(-0.02, 0.07, al) * sstep(0.14, 0.2, Math.abs(p[0])));
  })],
};
export const JOB_NAMES = Object.keys(JOBS);
