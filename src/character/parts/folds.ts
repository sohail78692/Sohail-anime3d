import { clamp, sstep } from '../../core/math';

/**
 * Relief that follows painted folds. `polys` are closed outlines [x, y, x, y, ...] in units of 1/4096 of a w by h metre chart.
 * Returns -1 deep inside a shaded shape and a small positive lip just outside its edge.
 */
export function foldRelief(polys: number[][], w: number, h: number, wall = 0.022, minArea = 0) {
  const o: number[] = [], K = 4096;
  for (const p of polys) {
    let A = 0;
    for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; A += p[i] * p[j + 1] - p[j] * p[i + 1]; }
    if ((Math.abs(A) / 2) * (w / K) * (h / K) < minArea) continue;
    for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; o.push((p[i] / K) * w, (p[i + 1] / K) * h, (p[j] / K) * w, (p[j + 1] / K) * h); }
  }
  const e = new Float32Array(o);
  return (u: number, v: number) => {
    const x = u * w, y = v * h;
    let d2 = 1, inside = false;
    for (let i = 0; i < e.length; i += 4) {
      const ax = e[i], ay = e[i + 1], bx = e[i + 2], by = e[i + 3];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      if (Math.min(ay, by) > y + 0.05 || Math.max(ay, by) < y - 0.05) continue;
      const vx = bx - ax, vy = by - ay, t = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy + 1e-12)), dx = x - ax - vx * t, dy = y - ay - vy * t;
      d2 = Math.min(d2, dx * dx + dy * dy);
    }
    const d = Math.sqrt(d2);
    return inside ? -sstep(0, wall, d) : 0.22 * Math.exp(-d / 0.014);
  };
}
