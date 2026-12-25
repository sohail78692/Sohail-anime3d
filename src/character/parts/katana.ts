import { Geo, grid, lathe, tube } from '../../core/geo';
import { V3, clamp, cross, curve, lerp, mad, norm, path, sstep, sub } from '../../core/math';

/* Katana space: origin at the guard, +Y along the blade, +Z toward the cutting edge. The blade curves toward -Z. */
export const KAT = { R: 2.3, blade: 0.835, grip: 0.268, saya: 0.862 };
/** Point on the sword's curvature line at arc length l, offset (x, z) in the section. */
export const arc = (l: number, x = 0, z = 0): V3 => { const a = l / KAT.R, r = KAT.R + z; return [x, r * Math.sin(a), r * Math.cos(a) - KAT.R]; };

export interface Katana { steel: Geo; brass: Geo; guard: Geo; ray: Geo; wrap: Geo }

export function buildKatana(): Katana {
  /* Blade: bright spine bevel, dark flat, polished edge band. The dark flat runs out in a point before the tip. */
  const steel = new Geo(), N = 84, L = KAT.blade, TIP = 0.115;
  const width = curve([[0, 0.0398], [0.4, 0.0372], [0.86, 0.034], [1, 0.0332]]), thick = curve([[0, 0.0036], [1, 0.0025]]);
  const row = (k: number) => {
    // Rows crowd toward the point, where the edge sweeps up to the spine
    const u = k / N, l = (u < 0.6 ? u / 0.6 * (1 - TIP / L) : lerp(1 - TIP / L, 1, (u - 0.6) / 0.4)) * L, t = clamp((l - (L - TIP)) / TIP), w = width(l / L), mune = -w * 0.5;
    const edge = lerp(w * 0.5, mune, Math.pow(t, 2.3)), ridge = Math.min(mune + 0.2 * w, lerp(mune, edge, 0.72)), hem = Math.max(ridge, edge - 0.33 * w);
    return { l, mune, edge, ridge, hem, th: thick(l / L) * (1 - 0.85 * t ** 3) };
  };
  for (const s of [1, -1]) {
    const strip = (f: (r: ReturnType<typeof row>) => [V3, V3], uv0: number, uv1: number) => {
      const st = steel.count; let last: V3 = [s, 0, 0];
      for (let k = 0; k <= N; k++) {
        const r = row(k), [a, b] = f(r), T = arc(r.l + 0.001), T0 = arc(r.l), t = norm(sub(T, T0));
        const c = cross(sub(b, a), t); let n = Math.hypot(...c) > 2e-5 ? norm(c) : last; if (n[0] * s < 0) n = [-n[0], -n[1], -n[2]]; last = n;
        steel.v(a, n, r.l / L, uv0); steel.v(b, n, r.l / L, uv1);
        if (k) { const q = st + k * 2; if (s < 0) steel.quad(q - 2, q - 1, q + 1, q); else steel.quad(q - 2, q, q + 1, q - 1); }
      }
    };
    strip((r) => [arc(r.l, s * r.th, r.hem), arc(r.l, 0, r.edge)], 0.7, 1);
    strip((r) => [arc(r.l, s * r.th, r.ridge), arc(r.l, s * r.th, r.hem)], 0.22, 0.68);
    strip((r) => [arc(r.l, s * r.th * 0.55, r.mune), arc(r.l, s * r.th, r.ridge)], 0.02, 0.2);
    strip((r) => [arc(r.l, 0, r.mune - 0.0008 * clamp((L - r.l) / 0.05)), arc(r.l, s * r.th * 0.55, r.mune)], 0, 0.015);
  }

  const oval = (y0: number, y1: number, prof: [number, number][], rx: number, rz: number, sides = 32) =>
    lathe(prof, sides).map((p) => { const l = lerp(y0, y1, p[1]); return arc(l, p[0] * rx, p[2] * rz); }).smooth(1e-5);
  const DK: V3 = [0.1, 0.08, 0.07], brass = new Geo(), guard = new Geo();
  const scroll = (to: Geo, at: (x: number, z: number) => V3, up: V3, cx: number, cz: number, r: number, a0: number, turn: number, w: number, tail = 0) => {
    // A curl that opens out into a tail
    to.add(tube((t) => { const k = lerp(1, 0.12, t), a = a0 + turn * t * Math.PI * 2.6, o = tail * Math.max(0, 0.22 - t) * 4; return at(cx + Math.cos(a) * r * k + Math.cos(a0) * o, cz + Math.sin(a) * r * k + Math.sin(a0) * o); }, { seg: 20, sides: 5, up: () => up, r: (t) => { const m = w * (0.45 + 0.75 * Math.sin(Math.PI * clamp(t * 0.85 + 0.15))); return [m, 0.0006]; } }));
  };

  /* Collar, washers, ferrule and pommel cap in engraved bronze */
  brass.add(oval(0.002, 0.03, [[0, 0], [1.03, 0], [1.03, 0.08], [0.97, 0.12], [0.97, 0.86], [1.03, 0.9], [1.02, 1], [0, 1]], 0.0066, 0.0228));
  brass.add(oval(0.0026, 0.0052, [[0, 0], [0.95, 0], [1, 0.5], [0.95, 1], [0, 1]], 0.0142, 0.0268));
  brass.add(oval(-0.0052, -0.0026, [[0, 0], [0.95, 0], [1, 0.5], [0.95, 1], [0, 1]], 0.016, 0.0242));
  const RX = 0.0124, RZ = 0.0176, G = KAT.grip;
  brass.add(oval(-0.019, -0.0048, [[0, 0], [1.02, 0], [1.05, 0.08], [0.99, 0.16], [0.99, 0.84], [1.05, 0.92], [1.02, 1], [0, 1]], RX + 0.0016, RZ + 0.0016));
  brass.add(oval(-G - 0.004, -G + 0.019, [[0, 0], [0.72, 0.015], [0.95, 0.09], [1.03, 0.2], [1.03, 0.78], [1.08, 0.84], [1.08, 0.96], [1.02, 1], [0, 1]], RX + 0.0016, RZ + 0.0016));
  for (const s of [1, -1]) {
    const side = (rx: number, rz: number) => (l: number, z: number): V3 => arc(l, s * rx * Math.sqrt(Math.max(0.02, 1 - (z / rz) ** 2)), z);
    const cap = side(RX + 0.0021, RZ + 0.0021), col = side(0.0068, 0.0251);
    // Dark engraving with raised scrolls
    const field = (at: (l: number, z: number) => V3, l0: number, l1: number, hz: number) => { const g = grid(8, 2, (u, v) => at(lerp(l0, l1, v), lerp(-hz, hz, u))); if (g.N(12)[0] * s < 0) g.flip(); return g.tint(() => DK); };
    brass.add(field(cap, -G + 0.002, -G + 0.0135, 0.0125)); scroll(brass, cap, [s, 0, 0], -G + 0.0078, -0.0055, 0.0045, 0.6, 1, 0.0009); scroll(brass, cap, [s, 0, 0], -G + 0.0078, 0.0055, 0.0045, 3.7, 1, 0.0009);
    brass.add(field(col, 0.0072, 0.0255, 0.0135)); for (const z of [-0.0078, 0.0005, 0.0085]) scroll(brass, col, [s, 0, 0], 0.0163, z, 0.0052, z * 90, z > 0 ? -1 : 1, 0.001);
  }

  /* Guard: dark iron disc, gilt rim, scrolls in relief on both faces */
  const R = 0.048, rx = 0.94, disc = (r: number, a: number, y: number): V3 => [Math.cos(a) * r * rx, y, Math.sin(a) * r];
  const plate = lathe([[0, -0.0021], [R * 0.985, -0.0021], [R, -0.0012], [R, 0.0012], [R * 0.985, 0.0021], [0, 0.0021]], 56, true); plate.map((p) => [p[0] * rx, p[1], p[2]]); guard.add(plate.tint(() => [0.42, 0.38, 0.36]));
  brass.add(tube((t) => disc(R, t * Math.PI * 2, 0), { seg: 72, sides: 10, closed: true, up: () => [0, 1, 0], r: () => [0.0024, 0.0034], color: () => [1.7, 1.65, 1.6] }));
  for (const s of [1, -1]) {
    const face = (x: number, z: number): V3 => [x * rx, s * 0.0024, z];
    // Petal strokes fanning from the hub, with a curl riding between each pair
    for (let q = 0; q < 24; q++) {
      const a = (q / 24) * Math.PI * 2, long = q % 3 !== 1, hub = 1 / Math.hypot(Math.cos(a) / 0.0165, Math.sin(a) / 0.026);
      brass.add(tube((t) => { const r = lerp(hub, long ? R * 0.955 : 0.0315, t), k = a + 0.2 * Math.sin(t * Math.PI) * (q % 3 ? 1 : -1) * s; return face(Math.cos(k) * r, Math.sin(k) * r); }, { seg: 7, sides: 4, up: () => [0, s, 0], r: (t) => [0.00025 + 0.00085 * Math.sin(Math.PI * clamp(t * 0.75 + 0.2)), 0.0005] }));
      if (!long) scroll(brass, face, [0, s, 0], Math.cos(a) * 0.038, Math.sin(a) * 0.038, 0.0045, a + Math.PI, s, 0.001, 0.004);
    }
  }

  /* Handle: black braid with a row of pale lozenges down each broad face */
  const pitch = 0.0172, l0 = -G + 0.018, l1 = -0.018, n = Math.floor((l1 - l0) / pitch), m0 = (l0 + l1) / 2 - ((n - 1) / 2) * pitch;
  const swell = (l: number, a: number) => { const f = (l - m0) / pitch, e = Math.abs(((a / Math.PI) % 1 + 1) % 1 - 0.5) * 2; // e: 1 on the broad face, 0 on the edges
    const up = Math.abs(Math.cos(Math.PI * f)), dn = Math.abs(Math.sin(Math.PI * f)); return 0.0013 * (1 - lerp(dn ** 6, up ** 6, e)); };
  const hold = (l: number) => 1 - 0.055 * Math.sin(Math.PI * clamp((l - l0) / (l1 - l0)));
  const wrap = grid(36, n * 10, (u, v) => { const l = lerp(l0, l1, v), a = u * Math.PI * 2, k = hold(l), h = swell(l, a); return arc(l, Math.cos(a) * (RX * k + h), Math.sin(a) * (RZ * k + h)); }, { wrapU: true });
  { const q = 5 * 37 + 1, nn = wrap.N(q), p = wrap.P(q); if (nn[0] * p[0] < 0) wrap.flip(); }
  // Edges of the crossing bands, catching a little light
  for (const s of [1, -1]) for (let k = 0; k < n - 1; k++) for (const d of [1, -1]) {
    const c = m0 + (k + 0.5) * pitch;
    wrap.add(tube((t) => { const l = c + d * lerp(-0.42, 0.42, t) * pitch, a = lerp(-0.62, 0.62, t), h = hold(l); return arc(l, s * Math.cos(a) * (RX * h + 0.0013), Math.sin(a) * (RZ * h + 0.0013)); }, { seg: 5, sides: 4, up: () => [s, 0, 0], r: (t) => [0.00035, 0.0003 * Math.sin(Math.PI * clamp(t, 0.1, 0.9))], color: () => [1.6, 1.55, 1.65] }));
  }
  const ray = new Geo();
  for (const s of [1, -1]) for (let k = 0; k < n; k++) {
    const c = m0 + k * pitch, g = grid(6, 6, (u, v) => {
      const x = (u + v - 1) * 0.0064, z = (u - v) * 0.0095, l = c + x, h = hold(l), e = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2;
      return arc(l, s * (Math.sqrt(1 - (z / (RZ * h + 0.0012)) ** 2) * (RX * h + 0.0012) + 0.0007 - 0.0006 * e ** 4), z);
    });
    if (g.N(24)[0] * s < 0) g.flip(); ray.add(g);
  }
  return { steel, brass, guard, ray, wrap };
}

export interface Saya { lacquer: Geo; brass: Geo; cord: Geo }
export function buildSaya(): Saya {
  // Shares the katana's space, so a sheathed blade needs no offset. The mouth sits just past the seppa.
  const RX = 0.0124, RZ = 0.0238, y0 = 0.005, y1 = KAT.saya;
  const body = (a: number, b: number, k: number, n = 2.3) => tube((t) => arc(lerp(a, b, t)), { seg: Math.max(3, Math.round((b - a) * 60)), sides: 24, pow: n, up: () => [1, 0, 0], r: (t) => { const l = lerp(a, b, t), s = lerp(1, 0.86, sstep(0.2, 0.75, l)); return [RZ * s * k, RX * s * k]; }, caps: true });
  const lacquer = body(y0 + 0.012, y1, 1);
  const brass = body(y0, y0 + 0.0125, 1.05).add(body(y1 - 0.03, y1 + 0.006, 1.06)).add(body(0.118, 0.124, 1.05)).add(body(0.205, 0.211, 1.045));
  // Kurigata: the cord knob
  lacquer.add(tube((t) => arc(0.098 + lerp(-0.014, 0.014, t), RX + 0.004, 0), { seg: 12, sides: 12, up: () => [1, 0, 0], r: (t) => { const m = Math.sin(clamp(t, 0.02, 0.98) * Math.PI) ** 0.5; return [0.006 * m, 0.0055 * m]; }, caps: true }));
  // Sageo: wound round the scabbard, then a hanging loop
  const cord = new Geo(), P = (l: number, a: number, k = 1.12): V3 => arc(l, Math.cos(a) * RX * k, Math.sin(a) * RZ * k);
  const wound: V3[] = []; for (let k = 0; k <= 48; k++) wound.push(P(0.128 + k * 0.0009, (k / 48) * Math.PI * 12, 1.16));
  cord.add(tube(path(wound), { seg: 190, sides: 6, r: () => [0.0026, 0.0018], up: (_t, p) => norm([p[0] * 2.4, 0, p[2] - arc(p[1])[2]]) }));
  const a0 = P(0.1, 0, 1.6);
  for (const [o, len] of [[0, 0.17], [0.012, 0.135]] as const)
    cord.add(tube(path([a0, mad(a0, [0.5, 0.2, -0.6], 0.03), [a0[0] + 0.02 + o, a0[1] + len * 0.55, a0[2] - 0.045 - o], [a0[0] + 0.01 + o, a0[1] + len, a0[2] - 0.03 - o]]), { seg: 30, sides: 6, r: (t) => (t > 0.94 ? [0.0045, 0.0045] : [0.0029, 0.0019]), caps: true }));
  return { lacquer, brass, cord };
}
