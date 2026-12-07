/**
 * Starts the simulation worker from its own file (the normal static build). The single-file
 * playtest build swaps this module for simWorker.inline.ts (vite.playtest.config.ts), because a
 * page opened from file:// cannot load a worker file.
 */
export function createSimWorker(): Worker {
  return new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
}
