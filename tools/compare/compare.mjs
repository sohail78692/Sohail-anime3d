// Side-by-side sheet: each reference next to the live render from the matching camera.
// node compare.mjs out.png views crop query      BASE=http://localhost:5178/ PW=<dir containing node_modules/playwright-core>
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(path.join(process.env.PW ?? here, 'x.js')), { chromium } = require('playwright-core');
const [out, vs = 'front,left,right,back', crop = 'full', query = ''] = process.argv.slice(2);
/** azimuth, distance, target height, camera height; and the vertical shift that puts soles and hair at the same pixels as the art */
export const CAM = { front: { az: -30, bg: 'enso' }, left: { az: -44, bg: 'temple' }, right: { az: 30, bg: 'temple', turn: 1.15 }, back: { az: 168, bg: 'temple', turn: -0.95 } };
const BOX = { full: [0, 0, 1024, 1536], face: [420, 60, 200, 200], hair: [380, 0, 280, 260], torso: [260, 180, 480, 480], sleeve: [150, 280, 480, 480], sword: [180, 620, 740, 560], legs: [220, 560, 520, 800], shoes: [210, 1270, 600, 250] };
// At most two renders run at once on this machine (set LOCKS to a shared folder).
let held; if (process.env.LOCKS) { for (;;) { for (const n of ['a', 'b']) { const d = path.join(process.env.LOCKS, n); try { if (Date.now() - fs.statSync(d).mtimeMs > 150000) fs.rmdirSync(d); } catch {} try { fs.mkdirSync(d); held = d; break; } catch {} } if (held) break; await new Promise((r) => setTimeout(r, 700)); } }
const free = () => { try { held && fs.rmdirSync(held); } catch {} held = null; }; process.on('exit', free); setTimeout(() => { console.log('render timed out'); process.exit(1); }, 140000).unref();
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const x = await b.newContext({ viewport: { width: 1024, height: 1536 }, deviceScaleFactor: crop === 'full' ? 1 : 2 }), p = await x.newPage(), log = new Set();
p.on('pageerror', (e) => log.add('ERR ' + e.message)); p.on('console', (m) => m.type() === 'error' && log.add(m.text().slice(0, 600)));
await p.goto((process.env.BASE ?? 'http://localhost:5178/') + '?q'); await p.waitForFunction("window.READY || document.querySelector('vite-error-overlay')", null, { timeout: 45000 }).catch(() => log.add('TIMEOUT waiting for the character'));
if (!(await p.evaluate('!!window.READY'))) { console.log([...log].join('\n') || 'build error, run tsc'); await b.close(); process.exit(1); }
const box = BOX[crop] ?? crop.split('x').map(Number), pairs = [];
for (const v of vs.split(',')) {
  await p.evaluate(([c, qs]) => {
    const V = window.viewer, q = new URLSearchParams(qs), an = V.animator; V.stop(); V.setQuality('high'); document.querySelectorAll('.ui, .veil, #veil').forEach((e) => (e.style.display = 'none'));
    V.env.set(q.get('bg') ?? c.bg); V.headFollows = q.has('gaze') || c.az === -30; an.playing = true; an.start(q.get('anim') ?? 'stance');
    const a = +(q.get('az') ?? c.az) * Math.PI / 180, D = 4.74; V.controls.minDistance = 0.1; V.controls.maxPolarAngle = 3; V.controls.target.set(0, 0.955, 0); V.camera.position.set(Math.sin(a) * D, 0.14, Math.cos(a) * D); V.frame(0);
    const F = Object.assign(new V.camera.position.constructor(), V.camera.position); F.y = 1.7; for (let k = 0; k < +(q.get('t') ?? 90); k++) { an.gaze = V.headFollows ? F : null; an.turn = c.turn && !q.has('az') ? c.turn : null; an.update(1 / 60); }
    an.playing = false; for (let k = 0; k < 3; k++) V.frame(0);
  }, [CAM[v], query]);
  const shot = await p.screenshot(), ref = fs.readFileSync(path.join(here, '../../references', v + '.png')); pairs.push([ref, shot]);
}
const [X, Y, W, H] = box, h = 900, w = Math.round((W / H) * h), q = await x.newPage(); await q.setViewportSize({ width: w * 2 * pairs.length, height: h });
await q.setContent(`<body style="margin:0;display:flex">` + pairs.flat().map((s) => `<div style="flex:none;width:${w}px;height:${h}px;overflow:hidden;position:relative"><img src="data:image/png;base64,${s.toString('base64')}" style="position:absolute;width:${(1024 / W) * w}px;left:${(-X / W) * w}px;top:${(-Y / H) * h}px"></div>`).join(''));
await q.screenshot({ path: out }); console.log([...log].join('\n') || 'ok'); await b.close(); free();
