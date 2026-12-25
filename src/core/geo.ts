import * as THREE from 'three';
import { V3, clamp, cross, dot, len, mad, norm, sub, lerp } from './math';

export type Field = (x: number, y: number, z: number) => number;

/** Light indexed-mesh builder. Extra per-vertex channels live in `ch` and survive clipping and merging. */
export class Geo {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  /** ao / tint channel, default white */
  c: number[] = [];
  i: number[] = [];

  get count() { return this.p.length / 3; }

  v(p: V3, n: V3 = [0, 1, 0], u = 0, v = 0, c: V3 = [1, 1, 1]) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.c.push(c[0], c[1], c[2]);
    return this.count - 1;
  }
  tri(a: number, b: number, c: number) { this.i.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  P(i: number): V3 { return [this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]]; }
  N(i: number): V3 { return [this.n[i * 3], this.n[i * 3 + 1], this.n[i * 3 + 2]]; }
  setP(i: number, p: V3) { this.p[i * 3] = p[0]; this.p[i * 3 + 1] = p[1]; this.p[i * 3 + 2] = p[2]; }
  setN(i: number, p: V3) { this.n[i * 3] = p[0]; this.n[i * 3 + 1] = p[1]; this.n[i * 3 + 2] = p[2]; }

  add(g: Geo) {
    const o = this.count;
    for (const x of g.p) this.p.push(x);
    for (const x of g.n) this.n.push(x);
    for (const x of g.uv) this.uv.push(x);
    for (const x of g.c) this.c.push(x);
    for (const x of g.i) this.i.push(x + o);
    return this;
  }
  clone() { return new Geo().add(this); }
  map(f: (p: V3, i: number) => V3) {
    for (let i = 0; i < this.count; i++) this.setP(i, f(this.P(i), i));
    return this;
  }
  flip() {
    for (let k = 0; k < this.i.length; k += 3) { const t = this.i[k]; this.i[k] = this.i[k + 1]; this.i[k + 1] = t; }
    for (let k = 0; k < this.n.length; k++) this.n[k] *= -1;
    return this;
  }
  tint(f: (p: V3, n: V3, i: number) => V3) {
    for (let i = 0; i < this.count; i++) { const c = f(this.P(i), this.N(i), i); this.c.splice(i * 3, 3, ...c); }
    return this;
  }
  /** Mirror across x = 0 (positions, normals, winding). */
  mirror() {
    for (let k = 0; k < this.p.length; k += 3) { this.p[k] *= -1; this.n[k] *= -1; }
    for (let k = 0; k < this.i.length; k += 3) { const t = this.i[k]; this.i[k] = this.i[k + 1]; this.i[k + 1] = t; }
    return this;
  }
  xf(m: THREE.Matrix4) {
    const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < this.count; i++) {
      v.fromArray(this.p, i * 3).applyMatrix4(m).toArray(this.p, i * 3);
      v.fromArray(this.n, i * 3).applyMatrix3(nm).normalize().toArray(this.n, i * 3);
    }
    return this;
  }
  /** Area-weighted smooth normals. Vertices closer than eps are treated as one (seams). */
  smooth(eps = 0) {
    const n = this.count, acc = new Float64Array(n * 3);
    for (let k = 0; k < this.i.length; k += 3) {
      const [a, b, c] = [this.i[k], this.i[k + 1], this.i[k + 2]];
      const A = this.P(a), f = cross(sub(this.P(b), A), sub(this.P(c), A));
      for (const q of [a, b, c]) for (let j = 0; j < 3; j++) acc[q * 3 + j] += f[j];
    }
    if (eps > 0) {
      const m = new Map<string, number[]>();
      for (let i = 0; i < n; i++) {
        const key = [0, 1, 2].map((j) => Math.round(this.p[i * 3 + j] / eps)).join();
        const l = m.get(key); if (l) l.push(i); else m.set(key, [i]);
      }
      for (const l of m.values()) if (l.length > 1) for (let j = 0; j < 3; j++) {
        let s = 0; for (const i of l) s += acc[i * 3 + j];
        for (const i of l) acc[i * 3 + j] = s;
      }
    }
    for (let i = 0; i < n; i++) this.setN(i, norm([acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]]));
    return this;
  }
  toBuffer() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    return g;
  }
}

export function gradient(f: Field, p: V3, e = 0.0006): V3 {
  return norm([
    f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]),
    f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]),
    f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e),
  ]);
}
/** Newton-project a point onto f = level. */
export function project(f: Field, p: V3, level = 0, it = 3, e = 0.0006): V3 {
  for (let k = 0; k < it; k++) {
    const d = f(p[0], p[1], p[2]) - level;
    const gx = (f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2])) / (2 * e);
    const gy = (f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2])) / (2 * e);
    const gz = (f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)) / (2 * e);
    const g2 = gx * gx + gy * gy + gz * gz || 1;
    const s = clamp(d / g2, -0.02, 0.02);
    p = [p[0] - gx * s, p[1] - gy * s, p[2] - gz * s];
  }
  return p;
}

/**
 * Surface nets on a rectilinear (graded) grid. Blocks far from the surface are skipped.
 * `slack` widens the skip test for fields that over-estimate distance.
 */
export function surfaceNets(f: Field, xs: number[], ys: number[], zs: number[], slack = 1.6, normalF: Field = f, eps = 0.0006): Geo {
  const nx = xs.length, ny = ys.length, nz = zs.length, B = 5;
  const F = new Float32Array(nx * ny * nz).fill(NaN);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const active: number[] = [];
  for (let k = 0; k < nz - 1; k += B) for (let j = 0; j < ny - 1; j += B) for (let i = 0; i < nx - 1; i += B) {
    const i1 = Math.min(i + B, nx - 1), j1 = Math.min(j + B, ny - 1), k1 = Math.min(k + B, nz - 1);
    const cx = (xs[i] + xs[i1]) / 2, cy = (ys[j] + ys[j1]) / 2, cz = (zs[k] + zs[k1]) / 2;
    const r = Math.hypot(xs[i1] - xs[i], ys[j1] - ys[j], zs[k1] - zs[k]) / 2;
    if (Math.abs(f(cx, cy, cz)) > r * slack) continue;
    active.push(i, j, k);
    for (let c = k; c <= k1; c++) for (let b = j; b <= j1; b++) for (let a = i; a <= i1; a++) {
      const q = at(a, b, c);
      if (F[q] !== F[q]) F[q] = f(xs[a], ys[b], zs[c]) || 1e-9;
    }
  }
  const g = new Geo(), id = new Map<number, number>();
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  for (let q = 0; q < active.length; q += 3) {
    for (let k = active[q + 2]; k < Math.min(active[q + 2] + B, nz - 1); k++)
      for (let j = active[q + 1]; j < Math.min(active[q + 1] + B, ny - 1); j++)
        for (let i = active[q]; i < Math.min(active[q] + B, nx - 1); i++) {
          const o = at(i, j, k);
          let m = 0;
          for (let c = 0; c < 8; c++) if (F[o + corner[c]] < 0) m |= 1 << c;
          if (m === 0 || m === 255) continue;
          let sx = 0, sy = 0, sz = 0, n = 0;
          for (let e = 0; e < 24; e += 2) {
            const a = E[e], b = E[e + 1];
            if (((m >> a) & 1) === ((m >> b) & 1)) continue;
            const va = F[o + corner[a]], vb = F[o + corner[b]], t = va / (va - vb);
            sx += lerp(a & 1, b & 1, t); sy += lerp((a >> 1) & 1, (b >> 1) & 1, t); sz += lerp(a >> 2, b >> 2, t); n++;
          }
          let p: V3 = [lerp(xs[i], xs[i + 1], sx / n), lerp(ys[j], ys[j + 1], sy / n), lerp(zs[k], zs[k + 1], sz / n)];
          p = project(f, p, 0, 2, eps);
          id.set(o, g.v(p, gradient(normalF, p, eps)));
        }
  }
  // One quad per sign-changing grid edge.
  const S = [1, nx, nx * ny];
  for (const o of id.keys()) {
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, c = (a + 2) % 3;
      const inside = F[o] < 0;
      if (inside === F[o + S[a]] < 0) continue;
      const q1 = id.get(o - S[b]), q2 = id.get(o - S[b] - S[c]), q3 = id.get(o - S[c]), q0 = id.get(o)!;
      if (q1 === undefined || q2 === undefined || q3 === undefined) continue;
      if (inside) g.quad(q0, q1, q2, q3); else g.quad(q0, q3, q2, q1);
    }
  }
  return g;
}

export interface Clipped { geo: Geo; /** boundary edges as ordered vertex loops / strips */ loops: number[][] }

/** Keep the part of the mesh where f(vertex) < 0; triangles are split exactly on the isoline. */
export function clip(src: Geo, f: (p: V3, i: number) => number): Clipped {
  const g = new Geo(), val: number[] = [], remap = new Int32Array(src.count).fill(-1);
  for (let i = 0; i < src.count; i++) val.push(f(src.P(i), i));
  const keep = (i: number) => {
    if (remap[i] < 0) remap[i] = g.v(src.P(i), src.N(i), src.uv[i * 2], src.uv[i * 2 + 1], [src.c[i * 3], src.c[i * 3 + 1], src.c[i * 3 + 2]]);
    return remap[i];
  };
  const cut = new Map<string, number>(), next = new Map<number, number>();
  const split = (a: number, b: number) => {
    const key = a < b ? a + '_' + b : b + '_' + a;
    let r = cut.get(key);
    if (r === undefined) {
      // A few secant steps when f depends on position only.
      let t = clamp(val[a] / (val[a] - val[b]), 0.0, 1.0);
      const L = (arr: number[], s: number): any => Array.from({ length: s }, (_, k) => lerp(arr[a * s + k], arr[b * s + k], t));
      const uv = L(src.uv, 2);
      r = g.v(L(src.p, 3), norm(L(src.n, 3)), uv[0], uv[1], L(src.c, 3));
      cut.set(key, r);
    }
    return r;
  };
  for (let k = 0; k < src.i.length; k += 3) {
    const t = [src.i[k], src.i[k + 1], src.i[k + 2]], s = t.map((i) => val[i] < 0), n = +s[0] + +s[1] + +s[2];
    if (n === 0) continue;
    if (n === 3) { g.tri(keep(t[0]), keep(t[1]), keep(t[2])); continue; }
    if (n === 1) {
      const r = s.indexOf(true), a = t[r], b = t[(r + 1) % 3], c = t[(r + 2) % 3];
      const x = split(a, b), y = split(a, c);
      g.tri(keep(a), x, y); next.set(x, y);
    } else {
      const r = s.indexOf(false), a = t[r], b = t[(r + 1) % 3], c = t[(r + 2) % 3];
      const x = split(a, b), y = split(a, c);
      g.quad(x, keep(b), keep(c), y); next.set(y, x);
    }
  }
  const loops: number[][] = [], ends = new Set(next.values());
  const walk = (s: number) => {
    const l = [s]; let q: number | undefined = s;
    while ((q = next.get(l[l.length - 1])) !== undefined) { next.delete(l[l.length - 1]); l.push(q); if (q === s) break; }
    if (l.length > 2) loops.push(l);
  };
  for (const s of [...next.keys()]) if (!ends.has(s) && next.has(s)) walk(s);
  for (const s of [...next.keys()]) if (next.has(s)) walk(s);
  return { geo: g, loops };
}

/** Turn a clipped open surface into a raised panel: offset along normals plus side walls. */
export function panel(src: Geo, f: (p: V3, i: number) => number, height: number, drop = height, bevel = 0): Clipped {
  const r = clip(src, f), g = r.geo;
  if (bevel > 0) for (let i = 0; i < g.count; i++) {
    const h = height * (0.35 + 0.65 * clamp(-f(g.P(i), -1) / bevel));
    g.setP(i, mad(g.P(i), g.N(i), h));
  } else for (let i = 0; i < g.count; i++) g.setP(i, mad(g.P(i), g.N(i), height));
  for (const l of r.loops) skirt(g, l, (p, n) => mad(p, n, -drop));
  return r;
}

/** Extrude a boundary loop, duplicating its vertices so the edge stays hard. */
export function skirt(g: Geo, loop: number[], to: (p: V3, n: V3) => V3, color?: V3) {
  let pa = -1, pb = -1;
  for (let k = 0; k < loop.length; k++) {
    const i = loop[k], p = g.P(i), n = g.N(i), q = to(p, n);
    const a = g.P(loop[Math.max(k - 1, 0)]), b = g.P(loop[Math.min(k + 1, loop.length - 1)]);
    const w = norm(cross(sub(q, p), sub(b, a)));
    const c: V3 = color ?? [g.c[i * 3], g.c[i * 3 + 1], g.c[i * 3 + 2]];
    const u = g.uv[i * 2], v = g.uv[i * 2 + 1];
    const x = g.v(p, w, u, v, c), y = g.v(q, w, u, v, c);
    if (k > 0) g.quad(pa, pb, y, x);
    pa = x; pb = y;
  }
}

/** Grid surface from a function. u, v in [0,1]. Normals follow du x dv. */
export function grid(nu: number, nv: number, f: (u: number, v: number) => V3, opt: { wrapU?: boolean; flip?: boolean; uv?: (u: number, v: number) => [number, number]; c?: (u: number, v: number) => V3 } = {}): Geo {
  const g = new Geo();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, t = opt.uv ? opt.uv(u, v) : [u, v];
    g.v(f(opt.wrapU && i === nu ? 0 : u, v), [0, 1, 0], t[0], t[1], opt.c ? opt.c(u, v) : [1, 1, 1]);
  }
  const W = nu + 1;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * W + i;
    if (opt.flip) g.quad(a, a + W, a + W + 1, a + 1); else g.quad(a, a + 1, a + W + 1, a + W);
  }
  return g.smooth(opt.wrapU ? 1e-5 : 0);
}

/** Closed shell from an open grid: `outer`, `inner` (offset, flipped) and an `edge` strip. */
export function shell(outer: Geo, nu: number, nv: number, th: number | ((i: number) => number), wrapU = false) {
  const inner = outer.clone(), W = nu + 1;
  const T = typeof th === 'number' ? () => th : th;
  for (let i = 0; i < inner.count; i++) inner.setP(i, mad(inner.P(i), inner.N(i), -T(i)));
  const edge = new Geo();
  const rim: number[][] = [];
  const bottom = Array.from({ length: W }, (_, i) => i), top = Array.from({ length: W }, (_, i) => nv * W + i);
  if (wrapU) rim.push(bottom, top.reverse());
  else {
    const right = Array.from({ length: nv + 1 }, (_, j) => j * W + nu), left = Array.from({ length: nv + 1 }, (_, j) => j * W);
    rim.push([...bottom, ...right.slice(1), ...top.reverse().slice(1), ...left.reverse().slice(1)]);
  }
  for (const l of rim) {
    // Rounded edge: outer, middle (pushed out), inner.
    const prev: number[] = [];
    for (let k = 0; k < l.length; k++) {
      const i = l[k], a = outer.P(l[Math.max(0, k - 1)]), b = outer.P(l[Math.min(l.length - 1, k + 1)]);
      const n = outer.N(i), P = outer.P(i), Q = inner.P(i);
      let o = norm(cross(sub(b, a), n));
      const mid = mad(mix(P, Q), o, T(i) * 0.5), u = outer.uv[i * 2], v = outer.uv[i * 2 + 1];
      const ids = [edge.v(P, norm(mad(n, o, 0.6)), u, v), edge.v(mid, o, u, v), edge.v(Q, norm(mad([-n[0], -n[1], -n[2]], o, 0.6)), u, v)];
      if (k) for (let s = 0; s < 2; s++) edge.quad(prev[s], prev[s + 1], ids[s + 1], ids[s]);
      prev.splice(0, 3, ...ids);
    }
  }
  inner.flip();
  // Make the edge winding agree with its normals.
  orient(edge);
  return { outer, inner, edge };
}
const mix = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** Flip individual triangles so their face normal agrees with vertex normals. */
export function orient(g: Geo) {
  for (let k = 0; k < g.i.length; k += 3) {
    const a = g.P(g.i[k]), f = cross(sub(g.P(g.i[k + 1]), a), sub(g.P(g.i[k + 2]), a));
    const n = g.N(g.i[k]), m = g.N(g.i[k + 1]), o = g.N(g.i[k + 2]);
    if (dot(f, [n[0] + m[0] + o[0], n[1] + m[1] + o[1], n[2] + m[2] + o[2]]) < 0) { const t = g.i[k]; g.i[k] = g.i[k + 1]; g.i[k + 1] = t; }
  }
  return g;
}

export interface TubeOpt {
  seg: number; sides: number;
  /** half-width along the frame side and up vectors */
  r: (t: number) => [number, number];
  up?: (t: number, p: V3) => V3;
  closed?: boolean; caps?: boolean;
  /** superellipse power, 2 = ellipse, 1 = diamond */
  pow?: number;
  color?: (t: number, a: number) => V3;
}
/** Sweep an elliptical section along a curve. */
export function tube(f: (t: number) => V3, o: TubeOpt): Geo {
  const g = new Geo(), e = 1e-3, K = 2 / (o.pow ?? 2);
  let prevUp: V3 = [0, 1, 0];
  for (let j = 0; j <= o.seg; j++) {
    const t = j / o.seg, p = f(t);
    const T = norm(o.closed ? sub(f((t + e) % 1), f((t - e + 1) % 1)) : sub(f(Math.min(1, t + e)), f(Math.max(0, t - e))));
    let U = o.up ? o.up(t, p) : prevUp;
    if (Math.abs(dot(U, T)) > 0.98) U = Math.abs(T[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
    U = norm(mad(U, T, -dot(U, T)));
    prevUp = U;
    const S = cross(T, U), [a, b] = o.r(t);
    for (let i = 0; i <= o.sides; i++) {
      const w = (i / o.sides) * Math.PI * 2, c = Math.cos(w), s = Math.sin(w);
      const x = Math.sign(c) * Math.abs(c) ** K * a, y = Math.sign(s) * Math.abs(s) ** K * b;
      const nx = c / Math.max(a, 1e-5), ny = s / Math.max(b, 1e-5);
      g.v([p[0] + S[0] * x + U[0] * y, p[1] + S[1] * x + U[1] * y, p[2] + S[2] * x + U[2] * y],
        norm([S[0] * nx + U[0] * ny, S[1] * nx + U[1] * ny, S[2] * nx + U[2] * ny]), i / o.sides, t, o.color ? o.color(t, w) : [1, 1, 1]);
    }
  }
  const W = o.sides + 1;
  for (let j = 0; j < o.seg; j++) for (let i = 0; i < o.sides; i++) { const a = j * W + i; g.quad(a, a + W, a + W + 1, a + 1); }
  if (o.caps && !o.closed) for (const j of [0, o.seg]) {
    const t = j / o.seg, T = norm(sub(f(Math.min(1, t + e)), f(Math.max(0, t - e)))), s = j ? 1 : -1, n: V3 = [T[0] * s, T[1] * s, T[2] * s];
    const c = g.v(f(t), n), ring = [];
    for (let i = 0; i <= o.sides; i++) ring.push(g.v(g.P(j * W + i), n));
    for (let i = 0; i < o.sides; i++) if (j) g.tri(c, ring[i + 1], ring[i]); else g.tri(c, ring[i], ring[i + 1]);
  }
  return g;
}

/** Surface of revolution around +Y from [radius, y] profile. */
export function lathe(prof: [number, number][], sides: number, hard = false): Geo {
  const g = new Geo();
  const ring = (k: number, n: [number, number]) => {
    const s = g.count;
    for (let i = 0; i <= sides; i++) { const a = (i / sides) * Math.PI * 2; g.v([Math.cos(a) * prof[k][0], prof[k][1], -Math.sin(a) * prof[k][0]], norm([Math.cos(a) * n[0], n[1], -Math.sin(a) * n[0]]), i / sides, k / (prof.length - 1)); }
    return s;
  };
  const nrm = (k: number): [number, number] => { const a = prof[k], b = prof[k + 1]; return [b[1] - a[1], a[0] - b[0]]; };
  const join = (a: number, b: number) => { for (let i = 0; i < sides; i++) g.quad(a + i, a + i + 1, b + i + 1, b + i); };
  if (hard) for (let k = 0; k < prof.length - 1; k++) join(ring(k, nrm(k)), ring(k + 1, nrm(k)));
  else {
    let last = -1;
    for (let k = 0; k < prof.length; k++) {
      const a = nrm(Math.max(0, k - 1)), b = nrm(Math.min(prof.length - 2, k)), la = Math.hypot(...a) || 1, lb = Math.hypot(...b) || 1;
      const r = ring(k, [a[0] / la + b[0] / lb, a[1] / la + b[1] / lb]);
      if (last >= 0) join(last, r);
      last = r;
    }
  }
  return g;
}

/** Extrude a 2-D outline (CCW, optional holes) along +Z with a small bevel, via three's ExtrudeGeometry. */
export function extrude(shape: THREE.Shape, depth: number, bevel = 0, curveSegments = 24): Geo {
  const b = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments });
  const g = new Geo(), P = b.getAttribute('position'), N = b.getAttribute('normal');
  for (let i = 0; i < P.count; i++) { g.v([P.getX(i), P.getY(i), P.getZ(i)], [N.getX(i), N.getY(i), N.getZ(i)]); g.i.push(i); }
  return g;
}

/** Signed distance to a round cone. */
export function roundCone(p: V3, a: V3, b: V3, r1: number, r2: number) {
  const ba = sub(b, a), l = len(ba), pa = sub(p, a), t = clamp(dot(pa, ba) / (l * l));
  return Math.hypot(pa[0] - ba[0] * t, pa[1] - ba[1] * t, pa[2] - ba[2] * t) - lerp(r1, r2, t);
}
export function ellipsoid(p: V3, c: V3, r: V3) {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2];
  const k0 = Math.hypot(x, y, z), k1 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(...r);
}
