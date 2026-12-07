/**
 * Where the app gets its content: the static files next to index.html (public/content/), or,
 * in the single-file playtest build, the same files embedded in the page
 * (scripts/package-playtest.ts). No network call either way (CLAUDE.md rule 1).
 */
import { solutionKey, unscramble } from '../../core/scramble.ts';
import {
  BUNDLE_FORMAT,
  BUNDLE_VERSION,
  type Bundle,
  type LockedSolution,
  type SolutionFile,
} from '../../engine/index.ts';

/** Content embedded by the playtest packager: file path (relative to content/) → JSON text. */
declare global {
  interface Window {
    __CPU_TUTOR_CONTENT__?: Record<string, string>;
  }
}

async function readJson(path: string): Promise<unknown> {
  const embedded = window.__CPU_TUTOR_CONTENT__;
  if (embedded) {
    const text = embedded[path];
    if (text === undefined) throw new Error(`"${path}" is not in this build.`);
    return JSON.parse(text);
  }
  const res = await fetch(`./content/${path}`);
  if (!res.ok) throw new Error(`Cannot load "${path}" (HTTP ${res.status}).`);
  return res.json();
}

export async function loadBundle(): Promise<Bundle> {
  const b = (await readJson('bundle.json')) as Partial<Bundle>;
  if (b.format !== BUNDLE_FORMAT || b.version !== BUNDLE_VERSION)
    throw new Error('The content bundle has an unknown format. Run "npm run build:content".');
  return b as Bundle;
}

/** Loads and unscrambles a worked solution. Call only after the player has unlocked it. */
export async function loadSolution(bundle: Bundle, lockId: string): Promise<LockedSolution> {
  const file = (await readJson(`solutions/${lockId}.json`)) as SolutionFile;
  if (file.id !== lockId) throw new Error(`Solution file for "${lockId}" has the wrong id.`);
  return JSON.parse(
    unscramble(file.data, solutionKey(lockId, bundle.solution_salt)),
  ) as LockedSolution;
}
