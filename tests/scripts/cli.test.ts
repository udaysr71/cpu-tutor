/** Smoke tests: run the two CLIs the way a person or CI does. */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
const C = 'tests/fixtures/content';

describe('grade CLI', () => {
  it('exits 0 and prints gates, depth and stars for a passing circuit', () => {
    const r = run(
      'scripts/grade.ts',
      `${C}/puzzles/L01/L01-nor-min.yaml`,
      `${C}/solutions/L01-nor-min.json`,
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/Gates: +4 NAND/);
    expect(r.stdout).toMatch(/Depth: +3 NAND/);
    expect(r.stdout).toMatch(/Stars: +3/);
    expect(r.stdout).toMatch(/Result: +PASS/);
  });

  it('exits 1 and shows the failing vectors and the misconception hint', () => {
    const r = run(
      'scripts/grade.ts',
      `${C}/puzzles/L01/L01-nor-min.yaml`,
      'tests/fixtures/netlists/nor-wrong-nand.json',
    );
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] #1 +A=0 B=1 +expected OUT=0 +got OUT=1/);
    expect(r.stdout).toMatch(/Hint \(confused-nand-nor\)/);
  });

  it('exits 2 on bad arguments', () => {
    expect(run('scripts/grade.ts').status).toBe(2);
    expect(
      run('scripts/grade.ts', `${C}/puzzles/L01/L01-boss.yaml`, `${C}/solutions/L01-nor-min.json`)
        .status,
    ).toBe(2);
  });
});

describe('build-content CLI', () => {
  it('writes the bundle and solutions', () => {
    const out = mkdtempSync(join(tmpdir(), 'cpu-tutor-out-'));
    try {
      const r = run('scripts/build-content.ts', '--content', C, '--out', out);
      expect(r.status).toBe(0);
      expect(JSON.parse(readFileSync(join(out, 'bundle.json'), 'utf8')).puzzles).toHaveLength(5);
      expect(existsSync(join(out, 'solutions', 'L01-boss--nor.json'))).toBe(true);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('--check writes nothing and passes on the real content folder', () => {
    const r = run('scripts/build-content.ts', '--check');
    expect(r.status).toBe(0);
  });
});
