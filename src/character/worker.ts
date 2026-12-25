import { JOBS } from './parts';
import { ART } from './art';
import { type ArtData, type ClipData, packClip } from './pack';
import { buildClips } from '../animation/clips';

/** Paints one texture and hands over a finished, already flipped bitmap (WebGL cannot flip bitmaps on upload). */
function paint(name: string): ArtData {
  const t = ART[name](), src = t.image as unknown as OffscreenCanvas, c = new OffscreenCanvas(src.width, src.height), x = c.getContext('2d', { alpha: false, willReadFrequently: true })!;
  x.translate(0, c.height); x.scale(1, -1); x.drawImage(src, 0, 0);
  return { name, bitmap: c.transferToImageBitmap(), colorSpace: t.colorSpace, wrapS: t.wrapS, wrapT: t.wrapT, repeat: t.repeat.toArray(), offset: t.offset.toArray(), anisotropy: t.anisotropy };
}
self.onmessage = async (e: MessageEvent<string>) => {
  const [kind, name] = e.data.split(':'), send = (m: object, move: Transferable[]) => (self as unknown as Worker).postMessage({ job: e.data, ...m }, move);
  if (kind === 'art') { const art = paint(name); return send({ art }, [art.bitmap]); }
  if (kind === 'clips') { const clips: ClipData[] = Object.values((await buildClips(async () => {})).clips).map(packClip); return send({ clips }, clips.flatMap((c) => c.tracks.flatMap((t) => [t.times.buffer, t.values.buffer] as ArrayBuffer[]))); }
  if (kind === 'gpu') { const gl = new OffscreenCanvas(1, 1).getContext('webgl2'); gl?.getParameter(gl.VERSION); gl?.getExtension('WEBGL_lose_context')?.loseContext(); return send({}, []); }
  const parts = JOBS[name]();
  send({ parts }, parts.flatMap((p) => Object.values(p).filter((v) => ArrayBuffer.isView(v)).map((v) => (v as Float32Array).buffer as ArrayBuffer)));
};
