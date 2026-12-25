import * as THREE from 'three';
import { pause } from '../core/pause';

/** Resolves when the GPU has finished what was asked so far. Polls, so the page stays free meanwhile. */
export async function gpuIdle(r: THREE.WebGLRenderer) {
  // Nobody is waiting on a tab in the background: carry on, the driver queues the work
  if (document.hidden) return pause();
  const gl = r.getContext() as WebGL2RenderingContext, s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  do await pause(4); while (s && !document.hidden && !gl.isContextLost() && gl.clientWaitSync(s, 0, 0) === gl.TIMEOUT_EXPIRED);
  if (s) gl.deleteSync(s);
}

/** renderer.compileAsync, which polls with timers, only while the tab is on screen. */
export function ready(r: THREE.WebGLRenderer, o: THREE.Object3D, cam: THREE.Camera, scene?: THREE.Scene): Promise<unknown> {
  if (!document.hidden) return r.compileAsync(o, cam, scene);
  r.compile(o, cam, scene); return pause();
}

/** renderer.compileAsync for a whole scene, giving the page a turn every few milliseconds. */
export async function compileInSteps(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, target: THREE.WebGLRenderTarget) {
  const all: THREE.Object3D[] = [], waits: Promise<unknown>[] = []; let t = performance.now();
  scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) all.push(o); });
  for (const o of all) {
    r.setRenderTarget(target); waits.push(ready(r, o, cam, scene)); r.setRenderTarget(null);
    if (performance.now() - t > 8) { await pause(); t = performance.now(); }
  }
  await Promise.all(waits); await gpuIdle(r);
}

/**
 * Draws every object alone: its picture, then its shadow, then its mirror image in the floor. One new shader per step, so no step has to wait for another.
 * Layers are used because hiding a parent hides its children.
 */
export async function drawOneByOne(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, target: THREE.WebGLRenderTarget, floor: THREE.Object3D) {
  const all: [THREE.Mesh, number][] = [], done = new Set<string>();
  scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) all.push([o as THREE.Mesh, o.layers.mask]); });
  const step = async (key: string, shadow: boolean, ...on: THREE.Object3D[]) => {
    if (done.has(key)) return; done.add(key); const auto = r.shadowMap.autoUpdate;
    for (const [q, m] of all) q.layers.mask = on.includes(q) ? m : 0;
    r.shadowMap.autoUpdate = shadow; r.setRenderTarget(target); r.render(scene, cam); r.setRenderTarget(null); r.shadowMap.autoUpdate = auto;
    // Put back at once: a frame may be asked for while waiting
    for (const [q, m] of all) q.layers.mask = m;
    await gpuIdle(r);
  };
  await step('floor', false, floor);
  for (const [o] of all) {
    if (o === floor) continue;
    const m = o.material as THREE.Material, kind = [(o as THREE.SkinnedMesh).isSkinnedMesh, (o as THREE.InstancedMesh).isInstancedMesh, o.morphTargetInfluences?.length, m.side];
    await step('see ' + o.uuid, false, o);
    if (o.castShadow) await step('shadow ' + kind, true, o);
    if (o.layers.mask & 1) await step('mirror ' + m.uuid + kind, false, o, floor);
  }
}

/** PMREMGenerator.fromScene in steps: its passes are noted, their shaders compiled in the background, then run one by one. */
export async function filterEnvironment(r: THREE.WebGLRenderer, gen: THREE.PMREMGenerator, scene: THREE.Scene, sigma: number): Promise<THREE.Texture> {
  type Pass = [THREE.WebGLCubeRenderTarget, number, THREE.ShaderMaterial];
  const cube = (gen as unknown as { _cubeMapGenerator?: { render(...p: Pass): void; _boxMesh: THREE.Mesh } })._cubeMapGenerator;
  if (!cube) return gen.fromScene(scene, sigma).texture;
  const passes: [Pass, Record<string, unknown>][] = [], run = cube.render.bind(cube), cam = new THREE.PerspectiveCamera();
  cube.render = (t, lod, m) => { passes.push([[t, lod, m], Object.fromEntries(Object.entries(m.uniforms).map(([k, u]) => [k, u.value]))]); };
  const probe = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }); await compileInSteps(r, scene, cam, probe); probe.dispose();
  const out = gen.fromScene(scene, sigma).texture, seen = new Set<THREE.Material>(); await gpuIdle(r);
  for (const [[t, lod, m], values] of passes) {
    for (const k in values) m.uniforms[k].value = values[k];
    if (!seen.has(m)) { seen.add(m); cube._boxMesh.material = m; r.setRenderTarget(t); const p = ready(r, cube._boxMesh, cam); r.setRenderTarget(null); await p; await gpuIdle(r); }
    run(t, lod, m); await gpuIdle(r);
  }
  return out;
}
