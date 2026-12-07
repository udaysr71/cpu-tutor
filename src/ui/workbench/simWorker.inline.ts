/** Playtest build only: the worker code is inside the page and starts from a Blob URL. */
import SimWorker from './sim.worker.ts?worker&inline';

export function createSimWorker(): Worker {
  return new SimWorker();
}
