/**
 * Seeded random numbers. The only source of randomness allowed in the app (CLAUDE.md rule 3).
 * Generator: mulberry32 (32-bit state, period 2^32). Same seed → same sequence on every platform.
 */

export interface Rng {
  /** Next unsigned 32-bit integer. */
  nextU32(): number;
  /** Next float in [0, 1). */
  next(): number;
  /** Next integer in [min, max], both included. */
  int(min: number, max: number): number;
  /** The current state, so a sequence can be saved and continued. */
  state(): number;
}

export function createRng(seed: number): Rng {
  if (!Number.isInteger(seed)) throw new RangeError(`Seed must be an integer, not ${seed}.`);
  let s = seed >>> 0;
  const nextU32 = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  return {
    nextU32,
    next: () => nextU32() / 2 ** 32,
    int(min, max) {
      if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
        throw new RangeError(`Bad range [${min}, ${max}].`);
      }
      const span = max - min + 1;
      if (span > 2 ** 32) throw new RangeError('Range is wider than 2^32.');
      // Rejection sampling so every value has the same chance.
      const limit = 2 ** 32 - (2 ** 32 % span);
      let x = nextU32();
      while (x >= limit) x = nextU32();
      return min + (x % span);
    },
    state: () => s,
  };
}

/** FNV-1a hash of a string to an unsigned 32-bit seed, for seeds made from ids or dates. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
