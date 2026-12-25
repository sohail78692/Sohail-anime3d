import * as THREE from 'three';
import type { PartData } from './parts';
import type { ArtData, ClipData } from './pack';
import { makeWorker } from '#platform';

export interface Built { parts: Map<string, PartData>; art: Map<string, THREE.Texture>; clips: Record<string, THREE.AnimationClip> }

const openClip = (c: ClipData) => new THREE.AnimationClip(c.name, c.duration, c.tracks.map((t) => new (t.size === 4 ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack)(t.name, t.times as never, t.values as never)));
function openArt(a: ArtData) {
  const t = new THREE.Texture(a.bitmap as never); t.flipY = false; t.colorSpace = a.colorSpace as THREE.ColorSpace; t.wrapS = a.wrapS; t.wrapT = a.wrapT;
  t.repeat.fromArray(a.repeat); t.offset.fromArray(a.offset); t.anisotropy = a.anisotropy; t.needsUpdate = true; return t;
}

/** The first WebGL context of a page waits for the graphics driver to start. Let a worker do that waiting; go on without it if it cannot. */
export const wakeGpu = () => new Promise<void>((ok) => {
  const t = setTimeout(ok, 2000), end = () => { clearTimeout(t); ok(); };
  try { const w = makeWorker(); w.onmessage = () => { end(); setTimeout(() => w.terminate(), 30000); }; w.onerror = (e) => { e.preventDefault(); end(); }; w.postMessage('gpu:'); } catch { end(); }
});

/** Longest first, so the pool finishes evenly. */
const JOBS = ['part:head', 'part:hands', 'part:trousers', 'part:body', 'part:sleeves', 'clips:', 'part:shirt', 'part:hair', 'part:coat', 'part:shoes', 'art:coat', 'art:sleeve', 'art:sleeveR', 'art:leather', 'art:weave', 'art:skin', 'part:face', 'part:sash', 'part:sword',
  'art:face', 'art:trousers', 'art:lining', 'art:sash', 'art:shirt', 'art:eye', 'art:collar', 'art:sleeveLining', 'art:tongue', 'art:steel'];

/** Shapes, paints and animates the figure on a small worker pool; whatever a worker cannot do is done on this thread. */
export async function buildAll(progress: (done: number, total: number, label: string) => void): Promise<Built> {
  const out: Built = { parts: new Map(), art: new Map(), clips: {} }, left = new Set(JOBS), queue = [...JOBS];
  const finish = (job: string) => { left.delete(job); progress(JOBS.length - left.size, JOBS.length, job.split(':')[1]); };
  const take = (m: { job: string; parts?: PartData[]; art?: ArtData; clips?: ClipData[] }) => {
    m.parts?.forEach((p) => out.parts.set(p.name, p)); if (m.art) out.art.set(m.art.name, openArt(m.art)); m.clips?.forEach((c) => (out.clips[c.name] = openClip(c))); finish(m.job);
  };
  // Shutting a worker down can hold the page, so it waits until everything is on screen
  const idle: Worker[] = []; setTimeout(() => idle.splice(0).forEach((w) => w.terminate()), 60000);
  try {
    const n = Math.min(6, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
    await Promise.allSettled(Array.from({ length: n }, () => new Promise<void>((ok) => {
      const w = makeWorker(); let cur: string | undefined;
      const next = () => { cur = queue.shift(); if (!cur) { idle.push(w); ok(); } else w.postMessage(cur); };
      w.onmessage = (e) => { take(e.data); next(); };
      // A job that fails here (an old browser without canvas in workers, say) is left for the main thread
      w.onerror = (e) => { e.preventDefault(); console.warn('Worker job left to the main thread:', cur, e.message); if (e.message && cur) next(); else { w.terminate(); ok(); } };
      next();
    })));
  } catch (e) { console.warn('Worker pool unavailable, building on the main thread', e); }
  if (left.size) {
    const [{ JOBS: P }, { ART }, { buildClips }] = await Promise.all([import('./parts'), import('./art'), import('../animation/clips')]), rest = () => new Promise<void>((r) => setTimeout(r));
    for (const job of [...left]) {
      const [kind, name] = job.split(':');
      if (kind === 'part') P[name]().forEach((p) => out.parts.set(p.name, p)); else if (kind === 'art') out.art.set(name, ART[name]()); else out.clips = (await buildClips(rest)).clips;
      finish(job); await rest();
    }
  }
  return out;
}
