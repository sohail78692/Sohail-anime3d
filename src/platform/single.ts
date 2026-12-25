// One self-contained file: worker and scenery are embedded, so the page also opens straight from disk.
import W from '../character/worker?worker&inline';
export { default as sceneryUrl } from '../scene/data/scenery.webp?inline';
export const makeWorker = (): Worker => new W();
