// The app as a visitor sees it. node app.mjs out.png view,view WxH query   (query: bg, light, q, ui=0, fps=1, az)
//      BASE=http://localhost:5178/ PW=<dir containing node_modules/playwright-core>
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(path.join(process.env.PW ?? here, 'x.js')), { chromium } = require('playwright-core');
const [out, vs = 'front,left,right,back', size = '1440x900', query = ''] = process.argv.slice(2);
const [VW, VH] = size.split('x').map(Number), Q = new URLSearchParams(query);
// At most two renders run at once on this machine (set LOCKS to a shared folder).
let held; if (process.env.LOCKS) { for (;;) { for (const n of ['a', 'b']) { const d = path.join(process.env.LOCKS, n); try { if (Date.now() - fs.statSync(d).mtimeMs > 150000) fs.rmdirSync(d); } catch {} try { fs.mkdirSync(d); held = d; break; } catch {} } if (held) break; await new Promise((r) => setTimeout(r, 700)); } }
const free = () => { try { held && fs.rmdirSync(held); } catch {} held = null; }; process.on('exit', free); setTimeout(() => { console.log('render timed out'); process.exit(1); }, 140000).unref();
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const x = await b.newContext({ viewport: { width: VW, height: VH } }), p = await x.newPage(), log = new Set();
p.on('pageerror', (e) => log.add('ERR ' + e.message)); p.on('console', (m) => m.type() === 'error' && log.add(m.text().slice(0, 600)));
await p.goto((process.env.BASE ?? 'http://localhost:5178/') + '?q'); await p.waitForFunction('window.READY', null, { timeout: 90000 }).catch(() => log.add('TIMEOUT waiting for the character'));
await p.waitForTimeout(1600);
const shots = [];
for (const v of vs.split(',')) {
  await p.evaluate(([v, q]) => { const V = window.viewer; V.setQuality(q.q ?? 'high'); if (q.bg) V.env.set(q.bg); if (q.light) [...document.querySelectorAll('.chip')].find((b) => b.textContent === q.light)?.click(); if (q.ui === '0') document.querySelectorAll('.ui').forEach((e) => (e.style.display = 'none')); if (q.anim) V.animator.start(q.anim); V.jump(v); if (q.az) { const t = V.controls.target, d = V.camera.position.distanceTo(t), h = V.camera.position.y, a = q.az * Math.PI / 180, r = Math.sqrt(d * d - (h - t.y) ** 2); V.camera.position.set(t.x + Math.sin(a) * r, h, t.z + Math.cos(a) * r); } }, [v, Object.fromEntries(Q)]);
  await p.waitForTimeout(700); if (Q.has('fps')) { await p.waitForTimeout(3000); log.add(v + ' fps ' + (await p.evaluate(async () => { let n = 0, t = performance.now(); await new Promise((ok) => { const f = () => (++n, performance.now() - t > 2500 ? ok() : requestAnimationFrame(f)); f(); }); return (n / ((performance.now() - t) / 1000)).toFixed(1); }))); }
  shots.push(await p.screenshot());
}
const q = await x.newPage(), k = Math.min(1, 1500 / VW / Math.min(2, shots.length)); await q.setViewportSize({ width: Math.round(VW * k * Math.min(shots.length, VW > VH ? 2 : 4)), height: Math.round(VH * k * Math.ceil(shots.length / (VW > VH ? 2 : 4))) });
await q.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap">` + shots.map((s) => `<img style="width:${Math.floor(VW * k)}px" src="data:image/png;base64,${s.toString('base64')}">`).join(''));
await q.screenshot({ path: out }); console.log([...log].join('\n') || 'ok'); await b.close(); free();
