/**
 * Guards for CLAUDE.md rule 3 (deterministic):
 *   - no Math.random anywhere in src/ (use src/core/rng.ts);
 *   - no clock reads in the engine or core logic (time is stored only, never used to decide a result).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name) ? [full] : [];
  });
}

/** Removes comments so the rule text in comments does not count. */
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function offenders(dir: string, pattern: RegExp): string[] {
  return sourceFiles(join(root, dir))
    .filter((f) => pattern.test(stripComments(readFileSync(f, 'utf8'))))
    .map((f) => relative(root, f).replaceAll('\\', '/'));
}

describe('determinism rules', () => {
  it('src/ never calls Math.random', () => {
    expect(offenders('src', /Math\s*(\.\s*random|\[\s*['"`]random)/)).toEqual([]);
  });

  // new Date(storedTime) is allowed: it parses a stored time. new Date() and Date() read the clock.
  const clock = /Date\s*\.\s*now|(^|[^\w.])Date\s*\(\s*\)|performance\s*\.\s*now/;

  it('the clock check allows parsing a stored time and catches a clock read', () => {
    expect(clock.test(stripComments('const d = new Date(e.at);'))).toBe(false);
    expect(clock.test(stripComments('const d = new Date();'))).toBe(true);
    expect(clock.test(stripComments('const s = Date();'))).toBe(true);
    expect(clock.test(stripComments('const t = Date.now();'))).toBe(true);
  });

  it('src/engine and src/core never read the clock', () => {
    expect(offenders('src/engine', clock)).toEqual([]);
    expect(offenders('src/core', clock)).toEqual([]);
  });

  it('the check itself catches a Math.random call', () => {
    expect(
      /Math\s*(\.\s*random|\[\s*['"`]random)/.test(stripComments('const x = Math.random();')),
    ).toBe(true);
    expect(
      /Math\s*(\.\s*random|\[\s*['"`]random)/.test(stripComments('// Math.random is banned')),
    ).toBe(false);
  });
});
