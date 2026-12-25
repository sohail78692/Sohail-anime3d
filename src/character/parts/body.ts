import { Geo, surfaceNets, ellipsoid } from '../../core/geo';
import { axis, smin, V3 } from '../../core/math';
import { armShape, legShape, neckShape, torsoShape } from './headField';

/** Full anatomical base figure (torso, arms, legs, feet) that the outfit is built around. */
export function buildBody(): Geo {
  const f = (x: number, y: number, z: number) => {
    const p: V3 = [x, y, z], ax: V3 = [Math.abs(x), y, z];
    let d = 1;
    if (y > 0.9) d = torsoShape(x, y, z);
    if (y > 1.38) d = smin(d, neckShape(x, y, z), 0.03);
    if (y > 1.0) d = smin(d, armShape(p), 0.03);
    if (y < 1.05) {
      d = smin(d, legShape(p), 0.04);
      d = smin(d, ellipsoid(ax, [0.075, 0.955, -0.045], [0.092, 0.085, 0.082]), 0.04);
      d = smin(d, ellipsoid(ax, [0, 0.96, 0.0], [0.15, 0.075, 0.095]), 0.04);
    }
    if (y < 0.2) d = smin(d, ellipsoid(ax, [0.116, 0.052, 0.045], [0.041, 0.03, 0.118]), 0.03);
    return Math.max(d, y - 1.56);
  };
  const h = axis(0.004, 0.6, (x) => (x < 0.22 ? 0.0105 : 0.0125));
  const g = surfaceNets(f, [...h.map((v) => -v).reverse(), ...h], axis(0.01, 1.58, () => 0.012), axis(-0.17, 0.18, () => 0.0105), 1.5, f, 0.0015);
  return g;
}
