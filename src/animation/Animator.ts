import * as THREE from 'three';
import type { Character } from '../character/Character';
import { DRAW } from './clips';
import { Springs } from './springs';

export type Action = 'stance' | 'idle' | 'walk' | 'run' | 'turn' | 'look' | 'draw' | 'guard' | 'sheathe';
/** What each action needs the sword to be, and what follows a one-shot. */
const RULE: Record<Action, { sword: 'hand' | 'sheath' | 'any'; next?: Action }> = {
  stance: { sword: 'hand' }, guard: { sword: 'hand' }, idle: { sword: 'sheath' }, look: { sword: 'sheath' }, walk: { sword: 'any' }, run: { sword: 'any' },
  turn: { sword: 'sheath', next: 'idle' }, draw: { sword: 'sheath', next: 'stance' }, sheathe: { sword: 'hand', next: 'idle' },
};

export class Animator {
  mixer: THREE.AnimationMixer;
  springs: Springs;
  current: Action = 'stance';
  speed = 1;
  playing = true;
  /** look-at target in world space, or null */
  gaze: THREE.Vector3 | null = null;
  /** Fixed head turn in radians (+ = his left), used by views posed like the paintings. Overrides gaze. */
  turn: number | null = null;
  private posed = 0;
  onChange: (a: Action) => void = () => {};
  private queue: Action[] = [];
  private active?: THREE.AnimationAction;
  private actions: Record<string, THREE.AnimationAction> = {};
  private yaw = 0; private pitch = 0; private blinkT = 2; private clock = 0;

  constructor(private ch: Character, public clips: Record<string, THREE.AnimationClip>) {
    this.mixer = new THREE.AnimationMixer(ch.rig.root);
    for (const n in clips) { const a = (this.actions[n] = this.mixer.clipAction(clips[n])); if (['draw', 'sheathe', 'turn'].includes(n)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } }
    this.springs = new Springs(ch.rig);
    this.springs.sayaTip.set(0, 0.75, -0.09).applyQuaternion(ch.sheathNode.quaternion);
    this.mixer.addEventListener('finished', (e) => { if (e.action === this.active) this.advance(); });
  }
  private clipName(a: Action) { return (a === 'walk' || a === 'run') && this.ch.armed ? a + 'Armed' : a; }
  get busy() { return !!RULE[this.current].next; }

  /** Ask for an action; drawing or sheathing is inserted when the sword is in the wrong place. */
  request(a: Action) {
    const plan: Action[] = [], armed = this.busy ? this.endsArmed(this.current) : this.ch.armed;
    if (RULE[a].sword === 'hand' && !armed) plan.push('draw');
    if (RULE[a].sword === 'sheath' && armed) plan.push('sheathe');
    // "Draw" with the blade already out: put it away first, then draw.
    if (!(plan[plan.length - 1] === a)) plan.push(a);
    if (a === 'sheathe' && !armed) plan.splice(0, plan.length, 'idle');
    this.queue = plan;
    if (!this.busy) this.advance();
  }
  private endsArmed(a: Action) { return a === 'draw' ? true : a === 'sheathe' ? false : this.ch.armed; }
  private advance() {
    const n = this.queue.shift() ?? RULE[this.current].next;
    if (n) this.play(n);
  }
  private play(a: Action, fade = 0.38) {
    const next = this.actions[this.clipName(a)], prev = this.active;
    if (a === 'turn') fade = 0.2;
    // A finished turn ends on a full circle, so idle can take over without unwinding.
    next.reset(); next.enabled = true; next.setEffectiveWeight(1); next.setEffectiveTimeScale(1);
    if (prev && prev !== next) { next.play(); prev.crossFadeTo(next, fade, false); } else next.play();
    this.active = next; this.current = a; this.onChange(a);
  }
  /** Start immediately in a looping action (no transition). */
  start(a: Action) { this.ch.equip(RULE[a].sword === 'hand'); this.mixer.stopAllAction(); this.active = undefined; this.play(a, 0); this.mixer.update(0); this.springs.reset(); this.springs.tuck = a === 'stance' ? 1 : 0; }
  /** Let cloth and hair come to rest before the first picture. */
  async settle(tick: () => Promise<void>) { for (let k = 0; k < 90; k++) { this.springs.update(1 / 60); if (k % 6 === 5) await tick(); } }

  private base: [THREE.Object3D, THREE.Quaternion][] = [];
  update(dt: number) {
    // Undo last frame's look-at: the mixer skips writing values that have not changed.
    for (const [o, q] of this.base) o.quaternion.copy(q);
    const d = this.playing ? dt * this.speed : 0;
    this.mixer.update(d); this.clock += d;
    // Sword changes hands at the frame the grip closes on the hilt.
    if (this.current === 'draw' && !this.ch.armed && this.active!.time >= DRAW.attach * DRAW.duration) this.ch.equip(true);
    if (this.current === 'sheathe' && this.ch.armed && this.active!.time >= (1 - DRAW.attach) * this.clips.sheathe.duration) this.ch.equip(false);
    this.base = ['neck', 'head'].map((n) => { const o = this.ch.rig.get(n); return [o, o.quaternion.clone()]; });
    this.lookAt(dt); this.blink(d);
    this.ch.rig.root.updateMatrixWorld(true);
    const tuck = this.current === 'stance' ? 1 : 0; this.springs.tuck += (tuck - this.springs.tuck) * (1 - Math.exp(-d * 5));
    // The art shows no scabbard in the signature pose: it folds away once the blade is out and the hand is pocketed.
    const sc = 1 - this.springs.tuck, sn = this.ch.sheathNode; sn.visible = sc > 0.04; sn.scale.setScalar(Math.max(sc, 0.04));
    this.springs.update(d);
  }
  private lookAt(dt: number) {
    const head = this.ch.rig.get('head'), neck = this.ch.rig.get('neck'); let y = 0, p = 0;
    if (this.gaze && !['turn', 'look'].includes(this.current)) {
      const l = this.ch.rig.get('chest').worldToLocal(this.gaze.clone()).sub(new THREE.Vector3(0, 0.385, 0.05));
      y = Math.atan2(l.x, l.z); p = -Math.atan2(l.y, Math.hypot(l.x, l.z));
      if (Math.abs(y) > 1.75) { y = 0; p = 0; }
      y = THREE.MathUtils.clamp(y, -0.78, 0.78); p = THREE.MathUtils.clamp(p, -0.4, 0.4);
    }
    const posed = this.turn !== null && !['turn', 'look'].includes(this.current);
    if (posed) { y = this.turn!; p = 0; }
    const k = 1 - Math.exp(-dt * 5); this.posed += ((posed ? 1 : 0) - this.posed) * k; this.yaw += (y - this.yaw) * k; this.pitch += (p - this.pitch) * k;
    const e = (a: number, b: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(b, a, 0, 'YXZ'));
    // The eyes lead: the head only turns for what they cannot reach, and tips a little toward the far shoulder.
    const lead = Math.max(0.01, 0.62 * (1 - this.posed)), h = Math.sign(this.yaw) * Math.max(0, Math.abs(this.yaw) - lead * (1 - Math.exp(-Math.abs(this.yaw) / lead))), nod = Math.abs(this.yaw) * 0.42 * (1 - this.posed), tip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.yaw * 0.28 * (1 - this.posed));
    neck.quaternion.premultiply(e(h * 0.4, this.pitch * 0.3 + nod * 0.4)); head.quaternion.premultiply(e(h * 0.6, this.pitch * 0.4 + nod * 0.6).multiply(tip));
    const s = 0.035 * Math.sin(this.clock * 0.9) * Math.sin(this.clock * 2.7);
    for (const [S, o] of [['L', 1], ['R', -1]] as const) this.ch.rig.get('eye' + S).quaternion.copy(e(0.45 * o + THREE.MathUtils.clamp(this.yaw * 0.25, -0.13, 0.13) + s, THREE.MathUtils.clamp(this.pitch * 0.3, -0.1, 0.1)));
  }
  private blink(d: number) {
    this.blinkT -= d;
    const t = this.blinkT, c = 0.16;
    this.ch.blink = t < 0 ? Math.sin(Math.PI * Math.min(1, -t / c)) ** 0.7 : 0;
    if (t < -c) this.blinkT = 1.6 + 3.8 * Math.abs(Math.sin(this.clock * 12.9898));
  }
}
