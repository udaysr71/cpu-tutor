import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import {
  answerHash,
  caseOf,
  gradeMastery,
  publicQuestion,
  variantFor,
} from '../../src/core/mastery.ts';
import { deriveProgress, puzzleProgress } from '../../src/core/progress.ts';
import { computeStats } from '../../src/core/stats.ts';
import type { Netlist } from '../../src/engine/index.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';
import { recordWithPoints } from '../../scripts/lib/economy.ts';

const base = buildContent(
  loadContent(fileURLToPath(new URL('../fixtures/content', import.meta.url))),
).bundle;
// The fixture boss gives 30 for the mastery check; give each section 10 and 5 per star.
const bundle = structuredClone(base);
const boss = bundle.puzzles.find((p) => p.id === 'L01-boss')!;
boss.points = { pass: 30, section: 10, star: 5 };
boss.sections![0]!.stars = { gates: [6, 5, 4] };

const net: Netlist = {
  format: 'cpu-tutor/netlist',
  version: 1,
  name: 'x',
  inputs: [],
  outputs: [],
  parts: [],
  wires: [],
};
const sectionPass = (stars: number): EventPayload => ({
  type: 'attempt',
  puzzle: 'L01-boss',
  section: 'nor',
  content_version: 1,
  status: 'pass',
  stars,
  gate_count: 4,
  depth: 3,
  netlist: net,
});
// Fixture answers: q1 0, q2 0, q3 1, q4 0, q5 1.
const RIGHT = [0, 0, 1, 0, 1];
const mastery = (answers: number[]): EventPayload => ({
  type: 'mastery_answered',
  puzzle: 'L01-boss',
  answers,
});

function play(...payloads: EventPayload[]): GameEvent[] {
  let log: GameEvent[] = [];
  for (const p of [{ type: 'game_started' } as EventPayload, ...payloads])
    log = recordWithPoints(log, p, bundle);
  return log;
}
const reasons = (log: GameEvent[]) =>
  log.flatMap((e) =>
    e.type === 'points' ? [`${e.reason}${e.section ? '#' + e.section : ''}:${e.amount}`] : [],
  );

describe('boss puzzles', () => {
  it('ships a hash of each mastery answer, not the answer', () => {
    const q = boss.mastery_check![2]!;
    expect(q).not.toHaveProperty('answer');
    expect(q.answer_hash).toBe(answerHash(bundle.solution_salt, 'L01-boss', 'q3', 1));
    expect(JSON.stringify(bundle)).not.toMatch(/"answer":/);
  });

  it('grades the mastery check: 4 of 5 pass, bad indexes are wrong', () => {
    expect(gradeMastery(boss, bundle.solution_salt, RIGHT)).toEqual({
      correct: 5,
      total: 5,
      passed: true,
    });
    expect(gradeMastery(boss, bundle.solution_salt, [0, 0, 1, 0, 0]).passed).toBe(true);
    expect(gradeMastery(boss, bundle.solution_salt, [0, 0, 0, 0, 0])).toMatchObject({
      correct: 3,
      passed: false,
    });
    expect(gradeMastery(boss, bundle.solution_salt, [0, 0, 1, 9, -1]).correct).toBe(3);
    expect(gradeMastery(boss, 'other-salt', RIGHT).correct).toBe(0);
  });

  it('pays section points per section and the boss points for the mastery check', () => {
    const log = play(sectionPass(2), mastery([1, 1, 0, 1, 0]), mastery(RIGHT), mastery(RIGHT));
    // The fixture starts with 30 points; this boss has no no_fail or no_paid_hint points.
    expect(reasons(log)).toEqual(['start:30', 'pass#nor:10', 'stars#nor:5', 'pass:30']);
    const p = deriveProgress(log, bundle);
    expect(p.ledgerProblems).toEqual([]);
    expect(puzzleProgress(p, 'L01-boss')).toMatchObject({
      passed: true,
      bestStars: 2,
      masteryRuns: 3,
      masteryBest: 5,
    });
  });

  it('refuses the mastery check before every section passes', () => {
    const log = play(mastery(RIGHT), sectionPass(3));
    const p = deriveProgress(log, bundle);
    // Events: 1 game_started, 2 start points, 3 the early mastery check.
    expect(p.rejected).toEqual([3]);
    expect(puzzleProgress(p, 'L01-boss').passed).toBe(false);
    expect(puzzleProgress(p, 'L01-boss', 'nor').passed).toBe(true);
  });

  it('shows the boss stars as the lowest section stars, also after a section improves', () => {
    const log = play(sectionPass(1), mastery(RIGHT), sectionPass(3));
    expect(puzzleProgress(deriveProgress(log, bundle), 'L01-boss').bestStars).toBe(3);
  });

  it('lists each section in the stats after its boss', () => {
    const log = play(sectionPass(2), mastery(RIGHT));
    const rows = computeStats(log, bundle).puzzles.filter((r) => r.id === 'L01-boss');
    expect(rows.map((r) => r.section ?? 'boss')).toEqual(['boss', 'nor']);
    expect(rows[0]).toMatchObject({ passed: true, mastery_runs: 1, mastery_best: 5 });
    expect(rows[1]).toMatchObject({ passed: true, stars: 2, runs: 1 });
  });
});

describe('mastery question variants', () => {
  const salt = 'salt';
  const q = publicQuestion(salt, 'B', {
    id: 'q1',
    question: 'base',
    choices: ['a', 'b', 'c'],
    answer: 1,
    was: [2],
    variants: [{ question: 'v1', choices: ['x', 'y'], answer: 0 }],
  });
  const boss = { id: 'B', mastery_check: [q, q, q, q, q] };

  it('rotates the case with the attempt and grades the case that was shown', () => {
    expect(variantFor(q, 0)).toBe(0);
    expect(variantFor(q, 1)).toBe(1);
    expect(variantFor(q, 2)).toBe(0);
    expect(caseOf(q, 1).question).toBe('v1');
    expect(gradeMastery(boss, salt, [1, 1, 1, 1, 1], [0, 0, 0, 0, 0]).correct).toBe(5);
    expect(gradeMastery(boss, salt, [0, 0, 0, 0, 0], [1, 1, 1, 1, 1]).correct).toBe(5);
    expect(gradeMastery(boss, salt, [1, 1, 1, 1, 1], [1, 1, 1, 1, 1]).correct).toBe(0);
  });

  it('keeps the grade of a save from before variants: an earlier right choice still counts', () => {
    expect(gradeMastery(boss, salt, [2, 2, 2, 2, 2]).correct).toBe(5);
    expect(gradeMastery(boss, salt, [1, 1, 1, 1, 1]).correct).toBe(5);
    // A new submission records its cases, so the old answer is wrong there.
    expect(gradeMastery(boss, salt, [2, 2, 2, 2, 2], [0, 0, 0, 0, 0]).correct).toBe(0);
  });
});
