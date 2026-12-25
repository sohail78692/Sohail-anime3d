// Website: worker and scenery are separate files that download in parallel and stay cached.
import W from '../character/worker?worker';
export { default as sceneryUrl } from '../scene/data/scenery.webp?url';
export const makeWorker = (): Worker => new W();
