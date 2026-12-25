import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** The back emblem, from the same traced contours as the coat, for the loading screen and the title. */
const emblem = (): Plugin => ({ name: 'emblem', transformIndexHtml: { order: 'pre', handler(html) {
  const k = JSON.parse(fs.readFileSync(at('./src/character/data/motifs.json'), 'utf8')).kanji as { w: number; h: number; base: number[][][] };
  return html.replace('<!--emblem-->', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="yume" viewBox="0 0 ${k.w} ${k.h}"><path fill-rule="evenodd" d="${k.base.map((c) => 'M' + c.map((q) => q.join(' ')).join('L') + 'Z').join('')}"/></symbol></svg>`);
} } });

/** Website only: styles go into the page, fonts and the 3D code are asked for straight away. */
const headStart = (): Plugin => ({ name: 'head-start', enforce: 'post', transformIndexHtml: { order: 'post', handler(html, { bundle }) {
  if (!bundle) return html;
  const files = Object.values(bundle), css = files.find((f) => f.type === 'asset' && f.fileName.endsWith('.css')), code = files.filter((f) => f.type === 'chunk' && (f.name === 'app' || f.name === 'figure'));
  // and whatever those two share
  const need = new Set(code.flatMap((f) => (f.type === 'chunk' ? [f.fileName, ...f.imports] : [])));
  if (css?.type !== 'asset' || code.length !== 2) throw new Error('Website build: style sheet or app chunk not found');
  const text = String(css.source).replace(/url\(\.?\/?(?:assets\/)?([\w-]+\.woff2)\)/g, 'url(./assets/$1)'); delete bundle[css.fileName];
  const font = files.filter((f) => /(gothic.*400|shippori).*woff2$/.test(f.fileName)).map((f) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="./${f.fileName}">`).join('');
  return html.replace(/<link rel="stylesheet"[^>]*>/, '').replace('</head>', () => `${font}${[...need].filter((f) => (bundle[f] as { isEntry?: boolean })?.isEntry !== true).map((f) => `<link rel="modulepreload" crossorigin href="./${f}">`).join('')}<style>${text}</style></head>`);
} } });

// `vite build` makes one self-contained dist/index.html that also opens straight from disk.
// `vite build --mode web` makes the website in dist-web: separate, cacheable files.
export default defineConfig(({ mode }) => {
  const web = mode === 'web';
  return {
    cacheDir: './.vite', base: './', publicDir: web ? 'public' : false,
    resolve: { alias: { '#platform': at(web ? './src/platform/web.ts' : './src/platform/single.ts') } },
    plugins: [emblem(), web ? headStart() : viteSingleFile()],
    // A page opened from disk cannot start module workers
    worker: { format: web ? 'es' : 'iife' },
    build: { target: 'es2022', chunkSizeWarningLimit: 4000, outDir: web ? 'dist-web' : 'dist', ...(web ? { assetsInlineLimit: 0, modulePreload: { polyfill: false } } : {}) },
    server: { port: 5178, strictPort: true, fs: { strict: false } },
  };
});
