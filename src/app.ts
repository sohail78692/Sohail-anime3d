import { Viewer } from './scene/Viewer';
import { buildAll, wakeGpu } from './character/jobs';
import { pause } from './core/pause';
import { Veil } from './ui/veil';

const LABEL: Record<string, string> = { head: 'Sculpting the face', hair: 'Layering hair', coat: 'Cutting the haori', sleeves: 'Sewing sleeves', shirt: 'Folding the shirt', sash: 'Tying the sash', trousers: 'Pressing trousers', hands: 'Shaping hands', shoes: 'Lacing shoes', sword: 'Forging the katana', face: 'Drawing the eyes', body: 'Building the base figure' };
const breathe = () => pause();

export async function boot() {
  const veil = new Veil(), host = document.getElementById('stage')!;
  // The workers start first; the view is set up while they are busy.
  const awake = wakeGpu();
  const made = buildAll((n, t, j) => veil.progress((n / t) * 0.8, LABEL[j] ?? 'Shaping the figure')); made.catch(() => {});
  const later = import('./figure'); later.catch(() => {});
  await awake;
  const canvas = document.createElement('canvas'), context = canvas.getContext('webgl2', { alpha: true, depth: true, stencil: false, antialias: false, powerPreference: 'high-performance' });
  if (!context) return veil.fail('This browser cannot show the model', 'WebGL 2 is off or unsupported here. Turn on hardware acceleration in the browser settings, update the graphics driver, or try a current version of Chrome, Edge, Firefox or Safari.');
  await breathe();
  let viewer: Viewer;
  try { const renderer = Viewer.renderer(canvas, context); await breathe(); viewer = new Viewer(host, renderer); } catch (e) { console.error(e); return veil.fail('The 3D view could not start', String((e as Error).message ?? e)); }
  viewer.renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); viewer.stop(); veil.fail('The graphics driver reset', 'The 3D view stopped because the browser lost its graphics context. Reloading brings it back.'); });

  try {
    const scenery = viewer.warmUp(), { parts, art, clips } = await made, { Character, Animator, buildUI } = await later;
    veil.progress(0.85, 'Rigging'); await breathe();
    const character = await Character.build(parts, art, breathe);
    const animator = new Animator(character, clips); await breathe(); animator.start('stance'); await animator.settle(breathe); viewer.attach(character, animator);
    veil.progress(0.92, 'Lighting the scene'); await scenery; await viewer.warmUp(); viewer.frame(0); await breathe();
    buildUI(viewer); viewer.start(); veil.progress(1, 'Ready'); veil.done();
    Object.assign(window, { viewer, READY: true });
  } catch (e) { console.error(e); veil.fail('The character could not be built', String((e as Error).message ?? e)); }
}
