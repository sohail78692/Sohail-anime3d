import type * as THREE from 'three';

/** What the workers send back. */
export interface ArtData { name: string; bitmap: ImageBitmap; colorSpace: string; wrapS: THREE.Wrapping; wrapT: THREE.Wrapping; repeat: number[]; offset: number[]; anisotropy: number }
export interface ClipData { name: string; duration: number; tracks: { name: string; size: number; times: Float32Array; values: Float32Array }[] }

export const packClip = (c: THREE.AnimationClip): ClipData => ({ name: c.name, duration: c.duration, tracks: c.tracks.map((t) => ({ name: t.name, size: t.getValueSize(), times: new Float32Array(t.times), values: new Float32Array(t.values) })) });
