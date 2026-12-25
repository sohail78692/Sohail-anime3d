# Modeling plan: 夢 samurai

One character, four references. Units are metres, +Y up, character faces +Z, his left is +X.

## What the references say

| Area | front | left | right | back | Decision |
|---|---|---|---|---|---|
| Face | 3/4, primary | profile | profile | hidden | Front for proportions, left/right for the profile line |
| Hair | undercut sides, wavy top, curled tips | same | same | full rear mass, pointed nape | Tight undercut cap + layered locks + flicked silhouette curls |
| Katana hand | his right | his right | his right | his right | Right hand, left hand in pocket |
| Coat collar | tall, flared | tall, flared | soft shirt-like | tall | Tall flared stand collar |
| Shirt | crossover V | buttoned V | buttoned V | hidden | V neck, crossed collar bands, short button placket |
| Sash | knot, two ends | same | same | cinched coat waist | Three wraps, knot toward his left, two hanging ends |
| Shoe marks | brand logos | same | same | same | Original blade stripe and a small 夢 label in the same places |
| Scabbard | not shown | not shown | not shown | not shown | Black lacquer, brass fittings, worn through the sash at his left hip |

## Proportions
First pass: 1.80 m barefoot, 7.8 heads, hip joint at 0.96 m, coat hem at about 0.5 m. The legs were then lengthened by 15 cm (`RAISE` in `spec.ts`) to match the painted figure, about 8.8 heads.

## Construction
| Part | Technique |
|---|---|
| Head, neck, chest, hands, trousers, shoe uppers | Implicit surfaces (SDF) meshed with surface nets on graded grids, vertices projected to the true surface, analytic normals |
| Eye openings, shoe panels, hairline | Exact isoline clipping, so edges are crisp geometry and not texture |
| Coat, sleeves, shirt, collar, sash | Parametric lofts turned into closed shells with real thickness |
| Hair | One curved, tapered, lens-section mesh per lock over an undercut cap |
| Scenery | Pieces cut from the reference paintings, layered at different depths |
| Patterns | Cloud, fold and 夢 contours traced from the references, painted into the cloth textures |
| Rig | 173 bones: humanoid and finger bones plus spring chains for coat, sleeves, sash and hair |

## Phases
1 blockout, 2 detail, 3 materials, 4 rig, 5 animation, 6 viewer, 7 optimisation.
