import { clamp, lerp, sstep } from '../../core/math';

/**
 * Layout of the painted skin texture, shared by the mesh and the painter. Pixels, origin top left.
 * Column 0: front projection of face (above y = SPLIT) and neck (below, compressed). Column 1: the ear.
 */
export const MAP = { w: 2304, h: 2112, face: 1536, half: 0.36, top: 0.7, split: -0.02, bottom: -1.26, ear: 768 };
/** Head units to pixels. */
export const px = (x: number) => ((x + MAP.half) / (2 * MAP.half)) * MAP.face;
export const py = (y: number) => y > MAP.split ? ((MAP.top - y) / (MAP.top - MAP.split)) * MAP.face : MAP.face + ((MAP.split - y) / (MAP.split - MAP.bottom)) * (MAP.h - MAP.face);

/** Texture coordinate of a skin point. The sides slide to the blank margin so nothing smears onto the nape. */
export function faceUV(x: number, y: number, z: number): [number, number] {
  const k = sstep(0.04, -0.05, z), X = clamp(lerp(x, (x < 0 ? -1 : 1) * (MAP.half - 0.004), k), -MAP.half + 0.004, MAP.half - 0.004);
  return [px(X) / MAP.w, 1 - py(clamp(y, MAP.bottom + 0.004, MAP.top - 0.004)) / MAP.h];
}
/** a: -1 front edge .. 1 back edge; b: -1 lobe .. 1 top. */
export const earUV = (a: number, b: number): [number, number] => [(MAP.face + (0.5 - a * 0.42) * MAP.ear) / MAP.w, 1 - ((0.5 - b * 0.46) * MAP.ear) / MAP.h];
