import * as THREE from 'three';
import * as T from './textures';

/** Every painted texture, by the name the materials ask for. Painted in a worker when possible. */
export const ART: Record<string, () => THREE.CanvasTexture> = {
  coat: T.coatTex, sleeve: () => T.sleeveTex(1), sleeveR: () => T.sleeveTex(-1), weave: T.weaveTex, leather: T.leatherTex, skin: T.skinTex, face: T.faceTex, eye: T.eyeTex,
  collar: T.collarTex, lining: T.liningTex, sleeveLining: T.sleeveLiningTex, trousers: T.trouserTex, sash: T.sashTex, shirt: T.shirtTex, tongue: T.tongueTex, steel: T.steelTex,
};
