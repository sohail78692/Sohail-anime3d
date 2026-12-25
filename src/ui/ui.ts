import type { Viewer, View, Quality } from '../scene/Viewer';
import type { Action } from '../animation/Animator';
import type { Backdrop } from '../scene/environment';
import { LIGHT_PRESETS } from '../scene/lights';
import { ICON } from './icons';
import { el } from './dom';

const ACTIONS: [Action, string, string][] = [
  ['stance', 'Stance', 'Blade low, hand pocketed'], ['idle', 'Idle', 'Sword sheathed'], ['walk', 'Walk', 'Walk in place'], ['run', 'Run', 'Run in place'], ['turn', 'Turn', 'Step through a full circle'],
  ['look', 'Look', 'Turn the head'], ['draw', 'Draw', 'Draw the katana'], ['guard', 'Guard', 'Two-handed guard'], ['sheathe', 'Sheathe', 'Return the blade'],
];
const DIAL: [View, string, string, number, number][] = [['back', 'Back', 'Back view', 0, -52], ['left', 'Left', 'Left view', 50, 0], ['front', 'Front', 'Front view', 0, 52], ['right', 'Right', 'Right view', -50, 0], ['quarter', '3/4', '3/4 view', -37, 35], ['face', 'Face', 'Face close-up', 37, 35]];

const btn = (cls: string, html: string, label: string, fn: (b: HTMLButtonElement) => void) => { const b = el('button', cls, html); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.onclick = () => fn(b); return b; };
const press = (b: Element, on: boolean) => b.setAttribute('aria-pressed', String(on));

export function buildUI(v: Viewer) {

  /* Toast */
  const toast = el('div', 'toast glass'); toast.setAttribute('role', 'status'); let tt = 0;
  const say = (s: string) => { toast.textContent = s; toast.classList.add('show'); clearTimeout(tt); tt = window.setTimeout(() => toast.classList.remove('show'), 2600); };

  /* Actions */
  const dock = el('nav', 'dock glass ui'), acts = el('div', 'acts'); dock.setAttribute('aria-label', 'Animations');
  const bA = new Map<Action, HTMLButtonElement>();
  const act = (a: Action) => { v.animator.request(a); if (!v.animator.playing) setPlay(true); bA.forEach((b, k) => b.classList.toggle('queued', k === a && v.animator.current !== a)); };
  ACTIONS.forEach(([a, n, tip], k) => { const b = btn('act', n, `${tip} (${k + 1})`, () => act(a)); b.setAttribute('aria-label', n); bA.set(a, b); acts.append(b); });
  const playB = btn('icon', ICON.pause, 'Pause (Space)', () => setPlay(!v.animator.playing));
  const setPlay = (on: boolean) => { v.animator.playing = on; playB.innerHTML = on ? ICON.pause : ICON.play; const l = on ? 'Pause (Space)' : 'Play (Space)'; playB.title = l; playB.setAttribute('aria-label', l); };
  dock.append(acts, el('span', 'sep'), playB);
  const mark = (a: Action) => bA.forEach((b, k) => { press(b, k === a); if (k === a) { b.classList.remove('queued'); const r = b.offsetLeft - acts.offsetLeft; if (r < acts.scrollLeft || r + b.offsetWidth > acts.scrollLeft + acts.clientWidth) acts.scrollTo({ left: r - 40, behavior: 'smooth' }); } });
  v.animator.onChange = mark; mark(v.animator.current);

  /* View dial: seen from above, with the camera as a live marker */
  const dial = el('nav', 'dial glass ui'); dial.setAttribute('aria-label', 'Camera views');
  dial.innerHTML = `<svg class="face" viewBox="-74 -74 148 148" aria-hidden="true"><circle r="24" fill="none" stroke="rgba(200,188,220,.2)"/><path d="M-9.5 2.5c0-6 4-9 9.5-9s9.5 3 9.5 9c-3 2.4-16 2.4-19 0z" fill="rgba(200,188,220,.32)"/><circle r="4.6" cy="-.5" fill="#cfc6da"/><g class="cam"><path d="M-6.5 31.5L0 22l6.5 9.5z" fill="#f3a6c4"/></g></svg>`;
  const cam = dial.querySelector('.cam') as SVGGElement, bV = new Map<View, HTMLButtonElement>();
  for (const [k, n, l, x, y] of DIAL) { const b = btn('', n, l, () => v.go(k)); b.style.translate = `calc(${(x / 148) * 100}cqw) calc(${(y / 148) * 100}cqw)`; bV.set(k, b); dial.append(b); }
  dial.style.containerType = 'inline-size';
  let lastV: View | null | undefined;
  v.onView = (k, az) => { cam.setAttribute('transform', `rotate(${(-az * 180) / Math.PI})`); if (k !== lastV) { bV.forEach((b, q) => press(b, q === k)); lastV = k; } };

  /* Settings */
  const panel = el('aside', 'panel glass ui'); panel.id = 'settings'; panel.setAttribute('aria-label', 'Viewer settings');
  const section = (n: string) => { const s = el('section'), h = el('h2'); h.textContent = n; s.append(h); panel.append(s); return s; };
  const chips = <T extends string>(to: HTMLElement, opts: [T, string][], cur: T, fn: (k: T) => void) => { const w = el('div', 'chips'), m = new Map<T, HTMLButtonElement>(); const set = (k: T) => m.forEach((b, q) => press(b, q === k)); for (const [k, n] of opts) { const b = el('button', 'chip'); b.type = 'button'; b.textContent = n; b.onclick = () => { set(k); fn(k); }; m.set(k, b); w.append(b); } set(cur); to.append(w); return set; };
  const range = (to: HTMLElement, n: string, min: number, max: number, val: number, fn: (x: number) => void) => {
    const r = el('label', 'row'), i = el('input'); r.append(n, i); i.type = 'range'; i.min = String(min); i.max = String(max); i.step = String((max - min) / 100);
    const paint = () => i.style.setProperty('--v', ((+i.value - min) / (max - min)) * 100 + '%'), set = (x: number) => { i.value = String(x); paint(); };
    i.oninput = () => { paint(); fn(+i.value); }; set(val); to.append(r); return set;
  };
  const toggle = (to: HTMLElement, n: string, val: boolean, fn: (on: boolean) => void) => { const r = el('label', 'row switch'), i = el('input'); i.type = 'checkbox'; i.setAttribute('role', 'switch'); i.checked = val; i.onchange = () => fn(i.checked); r.append(n, i); to.append(r); return (x: boolean) => { if (i.checked !== x) { i.checked = x; fn(x); } }; };

  const L = v.lights, sL = section('Light');
  chips(sL, Object.keys(LIGHT_PRESETS).map((k) => [k, k]), 'Moonlit', (k) => { const p = LIGHT_PRESETS[k]; L.apply(p); setKey(p.keyI); setFill(p.fill); setRim(p.rimI); setExp(p.exposure); });
  const setKey = range(sL, 'Key light', 0, 5, L.key.intensity, (x) => (L.key.intensity = x));
  range(sL, 'Key direction', -110, 110, L.angle, (x) => (L.angle = x));
  const setFill = range(sL, 'Fill', 0, 3, L.hemi.intensity, (x) => (L.hemi.intensity = x));
  const setRim = range(sL, 'Rim', 0, 4, L.rimAmount, (x) => (L.rimAmount = x));
  const setExp = range(sL, 'Exposure', 0.5, 1.8, v.renderer.toneMappingExposure, (x) => (v.renderer.toneMappingExposure = x));
  toggle(sL, 'Lights follow camera', true, (on) => (L.follow = on));

  const E = v.env, sB = section('Background');
  chips<Backdrop>(sB, [['temple', 'Temple'], ['enso', 'Ensō'], ['studio', 'Studio']], 'temple', (k) => E.set(k));
  toggle(sB, 'Moon', true, (on) => (E.moonVisible = on)); toggle(sB, 'Petals', true, (on) => (E.petalsVisible = on)); toggle(sB, 'Mist', true, (on) => (E.mistVisible = on));
  range(sB, 'Reflections', 0, 1.6, 1, (x) => (E.reflections = x)); range(sB, 'Wind', 0, 3, 1, (x) => { E.wind = x; v.animator.springs.wind = x; });

  const sM = section('Model');
  const wire = toggle(sM, 'Wireframe', false, (on) => v.setWireframe(on)), bones = toggle(sM, 'Skeleton', false, (on) => v.setSkeleton(on));
  toggle(sM, 'Ink outline', true, (on) => v.setInk(on)); toggle(sM, 'Coat', true, (on) => v.character.setLayer('coat', on));
  toggle(sM, 'Base figure', false, (on) => { const c = v.character; c.setLayer('body', on); c.setLayer('outfit', !on); c.setLayer('coat', !on); });
  toggle(sM, 'Eyes follow camera', true, (on) => (v.headFollows = on)); toggle(sM, 'Turntable', false, (on) => (v.autoRotate = on));
  range(sM, 'Animation speed', 0.1, 2, 1, (x) => (v.animator.speed = x));

  const sO = section('Output');
  chips<Quality>(sO, [['auto', 'Auto'], ['high', 'High'], ['low', 'Low']], 'auto', (k) => v.setQuality(k));
  const save = (data: Blob, name: string) => { const a = el('a'); a.href = URL.createObjectURL(data); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const glb = btn('wide', ICON.box + 'Export GLB', 'Export the rigged model and animations as GLB', async (b) => {
    b.disabled = true; say('Packing model, rig and clips');
    try { save(new Blob([await v.exportGLB()], { type: 'model/gltf-binary' }), 'sohail.glb'); say('Saved sohail.glb'); } catch (e) { console.error(e); say('Export failed: ' + (e as Error).message); }
    b.disabled = false;
  });
  sO.append(glb); const note = el('p', 'note'); sO.append(note);

  /* Tools */
  const tools = el('div', 'tools glass ui');
  const reset = () => v.go('front');
  const shot = btn('icon opt', ICON.camera, 'Save image (P)', async () => { try { save(await v.screenshot(), 'sohail.png'); say('Saved sohail.png'); } catch (e) { say('Image failed: ' + (e as Error).message); } });
  const full = btn('icon', ICON.full, 'Fullscreen (F)', () => toggleFull());
  const toggleFull = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { say('Fullscreen is blocked in this window'); } };
  document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement; full.innerHTML = on ? ICON.exitFull : ICON.full; const l = on ? 'Exit fullscreen (F)' : 'Fullscreen (F)'; full.title = l; full.setAttribute('aria-label', l); });
  const gear = btn('icon', ICON.sliders, 'Settings (S)', () => open(!panel.classList.contains('open'))); gear.setAttribute('aria-controls', 'settings');
  const open = (on: boolean) => { panel.classList.toggle('open', on); gear.setAttribute('aria-expanded', String(on)); gear.innerHTML = on ? ICON.close : ICON.sliders; };
  open(innerWidth > 1180);
  tools.append(btn('icon', ICON.reset, 'Reset camera (R)', reset), shot, full, gear);

  document.body.append(dial, panel, dock, tools, toast);

  let nt = 0;
  v.onFrame = (fps) => { const t = performance.now(); if (t - nt > 500) { nt = t; if (panel.classList.contains('open')) note.textContent = `${Math.round(fps)} fps, ${Math.round(v.character.triangles / 1000)}k triangles, ${v.character.rig.bones.length} bones`; } };

  let W = false, K = false;
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const onField = (e.target as HTMLElement).matches?.('input, select'), onButton = (e.target as HTMLElement).matches?.('button'), k = e.key.toLowerCase();
    if (k === 'escape') return open(false);
    if (onField && k !== 'r') return;
    const n = +k; if (n >= 1 && n <= ACTIONS.length) return act(ACTIONS[n - 1][0]);
    if (k === ' ' && !onButton) { e.preventDefault(); setPlay(!v.animator.playing); }
    else if (k === 'r') reset(); else if (k === 'f') void toggleFull(); else if (k === 's') open(!panel.classList.contains('open')); else if (k === 'p') shot.click();
    else if (k === 'w') wire((W = !W)); else if (k === 'b') bones((K = !K));
  });
  return { act, say };
}
