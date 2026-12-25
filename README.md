# Sohail: interactive 3D anime swordsman

A real-time 3D character you can turn, light and animate in the browser. Built with Three.js and TypeScript.

**[Open the live viewer](https://sohail-anime3d.pages.dev)**

![The character in the viewer, front view](docs/preview.png)

Every mesh, cloth texture, bone and animation is generated from code while the page loads. There is no downloaded 3D model. The background is different: the moon, blossoms, clouds and pagodas are flat layers cut out of the reference paintings and placed at different depths.

## Features

- About 475,000 triangles and a 173-bone rig, with simulated coat, sleeves, sash and hair
- Nine actions with blended transitions: stance, idle, walk, run, turn, look, draw, guard and sheathe
- Six camera views, plus free orbit, zoom and pan with mouse or touch
- Four light moods, three backdrops, and controls for petals, mist, wind and reflections
- Anime shading with ink outlines and rim light
- Wireframe, skeleton and layer views
- Saves a PNG picture, or a GLB file with rig and animations

<details>
<summary>Back view</summary>

![The character from behind, showing the emblem on the coat](docs/preview-back.png)

</details>

## Controls

| Input | Action |
| --- | --- |
| Drag / scroll / right-drag | Orbit / zoom / pan (one finger, pinch, two fingers on touch) |
| `1` to `9` | Stance, idle, walk, run, turn, look, draw, guard, sheathe |
| `Space` | Pause or play |
| `R` | Reset camera |
| `F` / `S` / `P` | Fullscreen / settings panel / save image |
| `W` / `B` | Wireframe / skeleton |

Drawing and sheathing are inserted automatically: ask for "guard" with the sword sheathed and he draws first. The settings panel also has lights, backdrops, model layers, quality, and GLB export.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/sohail78692/Sohail-anime3d.git
cd Sohail-anime3d
npm install
npm run dev
```

Then open http://localhost:5178.

| Command | Result |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | `dist/index.html`: one self-contained file that opens with a double-click and works offline |
| `npm run build:web` | `dist-web`: the website, in separate files that browsers can cache |

## Hosting

The site runs on Cloudflare Pages, which builds and publishes every push to `main`. Build command `npm run build:web`, output folder `dist-web`.

## Lighthouse

Measured on the live site on 25 December 2026 with a local Lighthouse run in Edge.

| | Performance | Accessibility | Best Practices | SEO |
| --- | --- | --- | --- | --- |
| Desktop | 100 | 100 | 100 | 100 |
| Mobile | 84 to 92 | 100 | 100 | 100 |

Lighthouse finishes while the character is still being built, so these scores cover the first screen. The full model takes roughly 7 to 10 seconds to appear on a laptop with integrated graphics.

## Project structure

| Folder | Contents |
| --- | --- |
| `src/app.ts` | Start-up: workers, loading screen, first picture |
| `src/core` | Maths, mesh building (surface nets, lofts, clipping), skin weights |
| `src/character/parts` | Geometry, one file per body part or garment |
| `src/character` | Proportions, skeleton, materials, textures, assembly |
| `src/animation` | Pose solver (IK), clips, state machine, cloth and hair springs |
| `src/scene` | Viewer, lights, environment, painted backdrop, final image pass |
| `src/ui` | Interface |
| `src/platform` | What differs between the website and the single-file build |
| `public` | Security and cache headers, 404 page, robots.txt |
| `tools/compare` | Renders the viewer next to the references (needs the dev server and Edge) |
| `tools/*.py` | One-off scripts that traced folds and patterns and cut out the scenery |
| `docs/MODELING_PLAN.md` | Reference analysis and design decisions |
| `references` | The four source images |

## Good to know

- The reference paintings disagree in places, such as where the sword points from the front and from behind. The pose follows the front view.
- While he stands still, the coat drifts between three modelled shapes as you orbit (front and left, right, back), because the paintings show it blowing in different directions. The exported GLB has the front shape only. In the ¾ and back views his head turns as painted.
- The shoes carry an original stripe and a small 夢 label in place of the brand marks.
- WebGL 2 is required. If it is missing, or the graphics driver resets, the page says so.
- "Auto" quality lowers the render resolution when the frame rate drops.
- The exported GLB carries the rig, skin weights, blink shape and clips. Cloth and hair springs, ink outlines and the anime shading exist only in the viewer.

## Built with

[Three.js](https://threejs.org), [TypeScript](https://www.typescriptlang.org), [Vite](https://vite.dev), and the typefaces Shippori Mincho and Zen Kaku Gothic New.
