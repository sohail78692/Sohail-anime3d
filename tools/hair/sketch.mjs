// Fast software preview of the hair next to the art, no browser needed.
// node tools/hair/sketch.mjs out.png [front,left,right,back | az:el ...]
import { createServer } from 'vite'; import fs from 'fs'; import { execFileSync } from 'child_process'; import path from 'path';
const [out, vs = 'front,left,right,back', only = ''] = process.argv.slice(2), root = path.resolve(import.meta.dirname, '../..');
const Z = Date.now(); const srv = await createServer({ root, configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error' });
const T0 = Date.now(); console.log('server', T0 - Z); const Y0 = 0, hairM = await srv.ssrLoadModule('/src/character/parts/hair.ts'), headM = await srv.ssrLoadModule('/src/character/parts/head.ts'), spec = await srv.ssrLoadModule('/src/character/spec.ts');
const t1 = Date.now(), hair = hairM.buildHair().geo, t2 = Date.now(), scalp = hairM.buildScalp();
const parts = [['skin', headM.buildHead().geo], ['skin', headM.buildEars()], ['line', headM.buildBrows()], ['line', headM.buildLashes().geo]];
const eye = headM.buildEyeball(), ec = headM.eyeCentre; for (const s of [1, -1]) { const g = eye.clone().map((p) => { const c = spec.headToWorld([ec[0] * s, ec[1], ec[2]]); return [p[0] + c[0], p[1] + c[1], p[2] + c[2]]; }); parts.push(['eye', g]); }
if (only !== 'noscalp') parts.push(['scalp', scalp]); parts.push(['hair', hair]);
console.log('modules', t1 - T0); console.log('hair', hair.i.length / 3, 'tris', t2 - t1, 'ms; scalp', scalp.i.length / 3);
const CAM = { P: [90, -14, 0, 800, 640, 500], F: [-28, -14, 0, 800, 560, 500], L: [-44, -14, 0, 800, 560, 500], B: [168, -14, 0, 800, 600, 500], front: [-22, -15.4, -10.7, 895, 501, 533], left: [-48.9, -20.7, 1.2, 897, 471, 513], right: [-39, -25.4, 0, 890, 795, 490], back: [-140, -15.4, 0, 800, 610, 555] };
const W = 1200, Hh = 1350, OY = 150, D = Math.PI / 180, ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function shade(kind, n, u, v, c, d, r, up, dm) {
  const nv = n[0] * d[0] + n[1] * d[1] + n[2] * d[2], ny = n[0] * up[0] + n[1] * up[1] + n[2] * up[2], nx = n[0] * r[0] + n[1] * r[1] + n[2] * r[2];
  if (kind === 'skin') { const l = ss(-0.1, 0.15, nx * -0.5 + ny * 0.4 + nv * 0.5); return mixc([168, 104, 88], [228, 178, 152], l); }
  if (kind === 'line') return [14, 10, 12]; if (kind === 'eye') return [215, 205, 205]; if (kind === 'scalp') return [18, 14, 18].map((q) => q * (0.8 + 0.4 * ss(0, 1, nv)));
  // Mirrors the STRAND block in materials.ts. dm = dome normal, n = section normal
  const only = u > 3.5, broad = u > 1.5 && !only; u -= 2 * broad + 4 * only;
  const [tone, pale, rnd] = c, e = Math.min(u, 1 - u), line = ss(0.0, 0.06 + 0.07 * ss(0, -0.5, dm[2]), e), dv = dot3(dm, d), dy = dot3(dm, up), dx = dot3(dm, r);
  const back = ss(0, -0.5, dm[2]); let lit = ss(-0.05, 0.09, (ny * 0.8 - nx * 0.55) * 0.6 + dy * 0.3 + (rnd - 0.5) * 0.22 - 0.12 + 0.1 * back - 0.3 * ss(0.6, 1, v)) * tone;
  lit += (tone * ss(0.05, -0.05, Math.abs(u - 0.4) - 0.27 + 0.32 * v * v + 0.12 * (rnd - 0.5)) * ss(0.08, 0.3, v) * ss(-0.75, 0.25, dy) * (0.7 + 0.5 * rnd) - lit) * back;
  let col = mixc([12, 10, 13], mixc([35, 29, 36], [44, 39, 52], back), 0.12 + 0.88 * lit);
  if (broad) col = mixc([13, 11, 15], [41, 37, 46], tone * tone * (0.75 + 0.35 * rnd) * (0.15 + 0.85 * ss(0.06, 0.16, v - 0.14 * u - 0.08 * rnd)) * (0.4 + 0.6 * ss(0.02, -0.02, u - 1 + 0.24 * Math.sin(3.1416 * v))) * (0.8 + 0.2 * ss(-0.6, 0.3, dy)));
  const jag = 0.16 * Math.abs(((u * 2.5 + rnd * 7) % 1) - 0.5), band = ss(0.36, 0.42, dy + jag) * ss(0.78, 0.72, dy + jag * 2) * ss(0.5, 0.55, rnd) * ss(0.3, 0.5, dm[2]) * ss(0.25, 0.3, v - jag) * ss(0.75, 0.7, v + jag) * lit;
  col = mixc(col, [96, 80, 90], band * 0.6);
  col = mixc(col, [84, 74, 90], 0.45 * !broad * back * lit * ss(0.05, 0.2, dy + jag) * ss(0.62, 0.45, dy + jag) * ss(0.3, 0.42, v - jag) * ss(0.8, 0.68, v + jag) * ss(0.3, 0.4, rnd));
  const fr = (x) => x - Math.floor(x), sw = [dm[0] + 0.424, dm[1] - 0.34, dm[2] + 0.838], sa = dot3(sw, [-0.424, 0.744, 0.517]), sb = dot3(sw, [0.799, 0.574, -0.171]) + 0.5 * sa * sa, sl = (sb + 0.022 * Math.sin(sa * 11 + sb * 23)) * 17, sh = fr(Math.sin(Math.floor(sl) * 12.9898) * 437.58);
  const sheen = ss(1, 0.4, Math.abs(sa + (sh - 0.5) * 0.16) / (0.13 + 0.13 * sh)) * ss(0.17, 0.1, Math.abs(sb)) * (0.45 + 0.55 * ss(0.5, 0.1, Math.abs(fr(sl) - 0.5))) * (0.3 + 0.7 * sh);
  if (broad) col = mixc(col, [92, 79, 94], 0.75 * sheen);
  const p = only && pale > 1.6 ? 0 : ss(0, 0.08, 1 - dv + (rnd - 0.5) * 0.16 - 0.8 + 0.35 * pale) * ss(0, 0.5, pale) * ss(-0.5, 0, dy + 0.4 * pale); col = mixc(col, [178, 148, 162], p * (0.35 + 0.65 * ss(0.1, 0.75, v)) * (0.75 + 0.25 * ss(0.1, 0.3, u)) * (0.8 + 0.2 * ss(-0.2, 0.4, ny)));
  if (only && pale > 1.6) col = mixc([66, 58, 70], [156, 131, 143], tone);
  const st = Math.abs(((u * 1.1 + rnd * 5 + 0.12 * Math.sin(v * 5 + rnd * 9)) % 1) - 0.5), ln = line * (1 - 0.28 * (1 - p) * ss(0.07, 0.03, st) * ss(0.12, 0.3, v) * ss(0.9, 0.65, v));
  if (broad) {
    const fine = u * 7 + rnd * 9 + 0.5 * Math.sin(v * 4 + rnd * 6), id = Math.floor(fine), hs = fr(Math.sin(id * 12.9898 + rnd * 78.2) * 437.58);
    const hair = ss(0.16, 0.04, Math.abs(fr(fine) - 0.5) * (0.6 + v)) * ss(hs * 0.6, hs * 0.6 + 0.12, v) * ss(hs * 0.6 + 0.6, hs * 0.6 + 0.35, v) * (hs > 0.35);
    return mixc([9, 7, 9], col, 0.2 + 0.8 * ss(0.01, 0.05, e) * (1 - 0.25 * hair * (1 - Math.min(1, 3 * sheen))));
  }
  return mixc([9, 7, 9], col, 0.2 + 0.8 * ln);
}
const files = [];
for (const v of vs.split(',')) {
  const [az, el, ro, s, cx, cy] = CAM[v] ?? [...v.split(':').map(Number), 0, 800, 600, 500], a = az * D, e = el * D, c1 = Math.cos(ro * D), s1 = Math.sin(ro * D);
  const d = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)], r = [Math.cos(a), 0, -Math.sin(a)], u = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)];
  const hit = [], img = new Float32Array(W * Hh * 3), zb = new Float32Array(W * Hh).fill(-1e9); for (let k = 0; k < W * Hh; k++) { img[k * 3] = 14; img[k * 3 + 1] = 15; img[k * 3 + 2] = 28; }
  for (const [kind, g] of parts) {
    const N = g.count, P = new Float64Array(N * 3);
    for (let i = 0; i < N; i++) { const q = [(g.p[i * 3] - spec.CHIN[0]) / spec.H, (g.p[i * 3 + 1] - spec.CHIN[1]) / spec.H - 0.6, (g.p[i * 3 + 2] - spec.CHIN[2]) / spec.H + 0.02], X = q[0] * r[0] + q[2] * r[2], Y = q[0] * u[0] + q[1] * u[1] + q[2] * u[2]; P[i * 3] = cx + s * (X * c1 - Y * s1); P[i * 3 + 1] = cy + OY - s * (X * s1 + Y * c1); P[i * 3 + 2] = q[0] * d[0] + q[1] * d[1] + q[2] * d[2]; }
    for (let k = 0; k < g.i.length; k += 3) {
      const A = g.i[k], B = g.i[k + 1], C = g.i[k + 2], ax = P[A * 3], ay = P[A * 3 + 1], bx = P[B * 3], by = P[B * 3 + 1], qx = P[C * 3], qy = P[C * 3 + 1], ar = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
      if (ar >= 0 && kind !== 'x') continue; // back faces
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, qx))), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, qx))), y0 = Math.max(0, Math.ceil(Math.min(ay, by, qy))), y1 = Math.min(Hh - 1, Math.floor(Math.max(ay, by, qy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const w1 = ((x - ax) * (qy - ay) - (y - ay) * (qx - ax)) / ar, w2 = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / ar, w0 = 1 - w1 - w2; if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * P[A * 3 + 2] + w1 * P[B * 3 + 2] + w2 * P[C * 3 + 2], o = y * W + x; if (z <= zb[o] || (kind === 'hair' && g.uv[A * 2] > 3.5 && Math.abs(w0 * g.uv[A * 2] + w1 * g.uv[B * 2] + w2 * g.uv[C * 2] - 4.5) >= 0.501 * ss(0.8, 0.93, dot3([g.n[A * 3], g.n[A * 3 + 1], g.n[A * 3 + 2]], d)))) continue; zb[o] = z;
        hit[o] = [kind, g, P, A, B, C, w0, w1, w2];
      }
    }
  }
  // PROBE=x,y;x,y prints the first vertex and random value of the clump under a pixel of this view (600 px panel).
  for (const q of (process.env.PROBE ?? '').split(';').filter(Boolean)) { const [x, y] = q.split(',').map((t) => Math.round(+t * 2)), h = hit[y * W + x]; console.log('probe', v, q, h ? [h[0], h[3], h[1].c[h[3] * 3 + 2].toFixed(4)].join(' ') : 'none'); }
  hit.forEach((h, o) => {
    const [kind, g, P, A, B, C, w0, w1, w2] = h, I = (arr, st, j) => w0 * arr[A * st + j] + w1 * arr[B * st + j] + w2 * arr[C * st + j], nz = (n) => { const L = Math.hypot(...n) || 1; return n.map((q) => q / L); };
    const w = spec.headToWorld([0, 0.6, -0.02]);
    img.set(shade(kind, nz([I(g.n, 3, 0), I(g.n, 3, 1), I(g.n, 3, 2)]), I(g.uv, 2, 0), I(g.uv, 2, 1), [I(g.c, 3, 0), I(g.c, 3, 1), I(g.c, 3, 2)], d, r, u, nz([0, 1, 2].map((j) => I(g.p, 3, j) - w[j]))), o * 3);
  });
  const f = `${out}.${files.length}.ppm`; fs.writeFileSync(f, Buffer.concat([Buffer.from(`P6 ${W} ${Hh} 255\n`), Buffer.from(Uint8ClampedArray.from(img))])); files.push([v, f]);
}
console.log('raster', Date.now() - t2); srv.close();
execFileSync('python', ['-c', `
import sys,os
from PIL import Image
out=sys.argv[1]; it=[a.split('=') for a in sys.argv[2:]]; S=[]
for v,f in it:
    if v in('front','left','right','back'): S.append(Image.open('references/%s.png'%v).convert('RGB').crop((400,0,640,270)).resize((600,675),3))
    S.append(Image.open(f).resize((600,675),1)); os.remove(f)
n=2 if len(S)<=2 else 4; rows=(len(S)+n-1)//n
o=Image.new('RGB',(600*n,675*rows))
for i,s in enumerate(S): o.paste(s,(600*(i%n),675*(i//n)))
o.save(out)`, out, ...files.map((f) => f.join('='))], { cwd: root, stdio: 'inherit' });
process.exit(0);
