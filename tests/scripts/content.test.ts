import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { unscramble, solutionKey } from '../../src/core/scramble.ts';
import {
  buildContent,
  checkContent,
  loadContent,
  type LockedSolution,
} from '../../scripts/lib/content.ts';

const fixture = fileURLToPath(new URL('../fixtures/content', import.meta.url));
const temps: string[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) rmSync(t, { recursive: true, force: true });
});

/** A copy of the fixture content with one file changed. */
function variant(file: string, change: (text: string) => string): string {
  const dir = mkdtempSync(join(tmpdir(), 'cpu-tutor-content-'));
  temps.push(dir);
  cpSync(fixture, dir, { recursive: true });
  const path = join(dir, file);
  const before = readFileSync(path, 'utf8');
  const after = change(before);
  if (after === before) throw new Error(`Variant of ${file} changed nothing`);
  writeFileSync(path, after);
  return dir;
}

const problemsOf = (root: string) =>
  checkContent(loadContent(root)).map((p) => `${p.file}: ${p.message}`);
const NOR = 'puzzles/L01/L01-nor-min.yaml';

describe('content checks', () => {
  it('the fixture content has no problems', () => {
    expect(problemsOf(fixture)).toEqual([]);
  });

  it('the real content folder has no problems', () => {
    expect(problemsOf(fileURLToPath(new URL('../../content', import.meta.url)))).toEqual([]);
  });

  it('catches a reference solution that fails', () => {
    const dir = variant(NOR, (t) =>
      t.replace('circuit: solutions/L01-nor-min.json', 'circuit: wrong/L01-nor-missing-not.json'),
    );
    expect(problemsOf(dir).join('\n')).toMatch(/reference solution .* does not pass/);
  });

  it('catches a wrong answer that passes', () => {
    const dir = variant(NOR, (t) => t.replace("expression: 'NAND(A,B)'", "expression: 'A NOR B'"));
    expect(problemsOf(dir).join('\n')).toMatch(/wrong answer "A NOR B" passes/);
  });

  it('catches a misconception that matches no wrong answer, and one that matches the right answer', () => {
    const none = variant(NOR, (t) =>
      t.replace("truth_table_equals: 'NAND(A,B)'", "truth_table_equals: 'A AND B'"),
    );
    expect(problemsOf(none).join('\n')).toMatch(/misconception "confused-nand-nor" matches none/);
    const right = variant(NOR, (t) =>
      t.replace("truth_table_equals: 'NAND(A,B)'", "truth_table_equals: 'NOR(A,B)'"),
    );
    expect(problemsOf(right).join('\n')).toMatch(/matches the correct answer/);
  });

  it('checks start circuits: a worked one must pass, a build one must not', () => {
    const worked = variant(NOR, (t) =>
      t.replace(
        'type: optimize',
        `type: worked
start_circuit: wrong/L01-nor-missing-not.json
walkthrough:
  - { text: 'Look at it.', parts: [zz], inputs: { Q: 1, A: 2 } }`,
      ),
    );
    const w = problemsOf(worked).join('\n');
    expect(w).toMatch(/must pass: it is the worked example/);
    expect(w).toMatch(/Walkthrough step 1: part "zz" is not in the start circuit/);
    expect(w).toMatch(/Walkthrough step 1: "Q" is not an input pin/);
    expect(w).toMatch(/Walkthrough step 1: A = 2 does not fit in 1 bits/);
    const solved = variant(NOR, (t) =>
      t.replace('type: optimize', 'type: optimize\nstart_circuit: solutions/L01-nor-min.json'),
    );
    expect(problemsOf(solved).join('\n')).toMatch(/already passes; the player must start/);
    const noSteps = variant(NOR, (t) =>
      t.replace('type: optimize', 'type: worked\nstart_circuit: solutions/L01-nor-min.json'),
    );
    expect(problemsOf(noSteps).join('\n')).toMatch(/walkthrough/);
  });

  it('catches 3-star targets that the reference cannot reach', () => {
    const dir = variant(NOR, (t) => t.replace('gates: [6, 5, 4]', 'gates: [6, 5, 3]'));
    expect(problemsOf(dir).join('\n')).toMatch(/3-star targets cannot be reached/);
  });

  it('catches schema errors, bad expressions, missing netlists and a wrong file name', () => {
    expect(problemsOf(variant(NOR, (t) => t.replace('cost: 0,', 'cost: 1,'))).join('\n')).toMatch(
      /puzzle schema/,
    );
    expect(
      problemsOf(variant(NOR, (t) => t.replace('NOT(A OR B)', 'NOT(A OR C)'))).join('\n'),
    ).toMatch(/reads "C"/);
    expect(
      problemsOf(
        variant(NOR, (t) =>
          t.replace('wrong/L01-nor-missing-not.json, why', 'wrong/nope.json, why'),
        ),
      ).join('\n'),
    ).toMatch(/"wrong\/nope.json" does not exist/);
    expect(
      problemsOf(variant(NOR, (t) => t.replace('id: L01-nor-min', 'id: L01-nor-max'))).join('\n'),
    ).toMatch(/File name must be "L01-nor-max.yaml"/);
  });

  it('catches missing cards, bad requires and chips that no required puzzle unlocks', () => {
    const text = (dir: string) => problemsOf(dir).join('\n');
    expect(text(variant(NOR, (t) => t.replace('L01-nor-predict]', 'L01-nor-nope]')))).toMatch(
      /Card "L01-nor-nope" is not in any file/,
    );
    expect(
      text(variant(NOR, (t) => t.replace('requires: [L01-or]', 'requires: [L01-not]'))),
    ).toMatch(/Allowed part "OR" comes from "L01-or", which this puzzle does not require/);
    expect(
      text(variant(NOR, (t) => t.replace('requires: [L01-or]', 'requires: [L01-xyz]'))),
    ).toMatch(/Required puzzle "L01-xyz" does not exist/);
    const loop = variant('puzzles/L01/L01-not.yaml', (t) =>
      t.replace('allowed_parts: [NAND]', 'requires: [L01-or]\nallowed_parts: [NAND]'),
    );
    expect(text(loop)).toMatch(/in a loop of "requires"/);
    const twice = variant('puzzles/L01/L01-or.yaml', (t) =>
      t.replace('unlocks_part: OR', 'unlocks_part: NOT'),
    );
    expect(text(twice)).toMatch(/Part "NOT" is also unlocked by/);
    const card = variant('cards/L01.yaml', (t) => t.replace('id: L01-nor-def', 'id: L02-nor-def'));
    expect(text(card)).toMatch(/must start with its level "L01-"/);
  });

  it('catches a bad netlist file', () => {
    const dir = variant('wrong/L02-nand8.json', (t) => t.replace('"width": 8', '"width": 99'));
    expect(problemsOf(dir).join('\n')).toMatch(/netlist schema/);
  });
});

describe('content bundle', () => {
  const out = buildContent(loadContent(fixture));

  it('locks solution details out of the bundle', () => {
    const text = JSON.stringify(out.bundle);
    expect(text).not.toContain('Build OR from 3 NANDs');
    expect(text).not.toContain('wrong_answers');
    const nor = out.bundle.puzzles.find((p) => p.id === 'L01-nor-min')!;
    expect(nor.solution).toEqual({ cost: 40, unlock_after: { hint: 3, failed_runs: 3 } });
    const boss = out.bundle.puzzles.find((p) => p.id === 'L01-boss')!;
    expect(boss.sections?.[0]?.solution).toEqual({
      cost: 25,
      unlock_after: { hint: 3, failed_runs: 3 },
    });
  });

  it('orders puzzles by "requires" (ties by id), sorts cards, and keeps only the run-time netlists', () => {
    expect(out.bundle.puzzles.map((p) => p.id)).toEqual([
      'L01-not',
      'L01-or',
      'L01-boss',
      'L01-nor-min',
      'L02-and8',
    ]);
    expect(out.bundle.cards.map((c) => c.id)).toEqual(['L01-nor-def', 'L01-nor-predict']);
    expect(Object.keys(out.bundle.netlists)).toEqual([
      'references/and8.json',
      'wrong/L01-nor-missing-not.json',
    ]);
    expect(out.bundle.content_version).toBe(1);
  });

  it('writes one solution file per puzzle and boss section, which unscrambles to the solution', () => {
    expect(Object.keys(out.solutions).sort()).toEqual([
      'solutions/L01-boss--nor.json',
      'solutions/L01-nor-min.json',
      'solutions/L01-not.json',
      'solutions/L01-or.json',
      'solutions/L02-and8.json',
    ]);
    const file = out.solutions['solutions/L01-nor-min.json']!;
    const locked = JSON.parse(
      unscramble(file.data, solutionKey(file.id, 'test-salt')),
    ) as LockedSolution;
    expect(locked.circuit!.name).toBe('NOR');
    expect(locked.steps[0]).toMatch(/Build OR/);
    expect(locked.wrong_answers.map((w) => w.expression ?? w.circuit?.name)).toEqual([
      'NAND(A,B)',
      'NOR-wrong-missing-not',
    ]);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(buildContent(loadContent(fixture)))).toBe(JSON.stringify(out));
  });
});
