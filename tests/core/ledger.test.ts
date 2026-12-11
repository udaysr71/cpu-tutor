import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import {
  hintNeedsRun,
  deriveProgress,
  puzzleProgress,
  solutionLock,
  type PointsRules,
} from '../../src/core/progress.ts';
import type { Netlist } from '../../src/engine/index.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';
import { recordWithPoints, simulateHintHeavyPlayer } from '../../scripts/lib/economy.ts';
import { drillVariant } from '../../src/core/drill.ts';

const bundle = buildContent(
  loadContent(fileURLToPath(new URL('../../content', import.meta.url))),
).bundle;
// These tests fix the start points at 40, so content tuning does not change them.
bundle.economy.start_points = 40;
const rules: PointsRules = bundle;
const NOT = 'L01-not';
const net: Netlist = {
  format: 'cpu-tutor/netlist',
  version: 1,
  name: 'x',
  inputs: [],
  outputs: [],
  parts: [],
  wires: [],
};

const attempt = (
  status: 'pass' | 'fail' | 'invalid',
  stars = status === 'pass' ? 3 : 0,
  puzzle = NOT,
): EventPayload => ({
  type: 'attempt',
  puzzle,
  content_version: 1,
  status,
  stars,
  gate_count: 1,
  depth: 1,
  netlist: net,
});
const hint = (h: number, puzzle = NOT): EventPayload => ({ type: 'hint_opened', puzzle, hint: h });

function play(...payloads: EventPayload[]): GameEvent[] {
  let log: GameEvent[] = [];
  for (const p of [{ type: 'game_started' } as EventPayload, ...payloads])
    log = recordWithPoints(log, p, rules);
  return log;
}
const balance = (log: GameEvent[]) => deriveProgress(log, rules).balance;
const reasons = (log: GameEvent[]) =>
  log.flatMap((e) => (e.type === 'points' ? [`${e.reason}:${e.amount}`] : []));

describe('points ledger', () => {
  it('starts with the start points, once', () => {
    const log = play({ type: 'game_started' });
    expect(reasons(log)).toEqual(['start:40']);
    expect(balance(log)).toBe(40);
  });

  it('pays a clean 3-star first pass: pass, stars, no fail, no paid hint', () => {
    const log = play(hint(0), attempt('pass'));
    expect(reasons(log)).toEqual([
      'start:40',
      'pass:10',
      'stars:10',
      'no_fail:5',
      'no_paid_hint:5',
    ]);
    expect(balance(log)).toBe(70);
  });

  it('charges hints in order, once, and refuses the rest', () => {
    const log = play(
      hint(1),
      hint(0),
      attempt('fail'),
      hint(1),
      hint(1),
      attempt('fail'),
      hint(2),
      attempt('pass', 1),
    );
    const p = deriveProgress(log, rules);
    // seq 1 game start, 2 its points; 3 = hint 2 before hint 1; 8 = hint 2 again.
    expect(p.rejected).toEqual([3, 8]);
    expect(reasons(log)).toEqual(['start:40', 'hint:-5', 'hint:-10', 'pass:10']);
    expect(puzzleProgress(p, NOT)).toMatchObject({ hintsOpened: 3, paidHints: 2, failedRuns: 2 });
    expect(p.balance).toBe(35);
  });

  it('opens a paid hint only after a failed run since the hint before it, or after a pass', () => {
    const at = (log: GameEvent[]) => deriveProgress(log, rules);
    // Hint 2 straight after hint 1: refused. An invalid run does not count.
    expect(at(play(hint(0), hint(1))).rejected).toEqual([4]);
    expect(at(play(hint(0), attempt('invalid'), hint(1))).rejected).toEqual([5]);
    // A failed run opens the next rung; the count starts again after each hint.
    const fail1 = play(hint(0), attempt('fail'), hint(1), hint(2));
    expect(at(fail1).rejected).toEqual([fail1.at(-1)!.seq]);
    expect(at(play(hint(0), attempt('fail'), hint(1), attempt('fail'), hint(2))).rejected).toEqual(
      [],
    );
    // After a pass, the guard is off.
    expect(at(play(attempt('pass', 1), hint(0), hint(1), hint(2))).rejected).toEqual([]);
    expect(hintNeedsRun({ passed: false, failedSinceHint: 0 }, 1, 5)).toBe(true);
    expect(hintNeedsRun({ passed: false, failedSinceHint: 0 }, 0, 5)).toBe(false);
    expect(hintNeedsRun({ passed: false, failedSinceHint: 1 }, 2, 10)).toBe(false);
  });

  it('pays only new stars on later passes', () => {
    const log = play(
      attempt('pass', 1),
      attempt('pass', 1),
      attempt('pass', 3),
      attempt('pass', 2),
    );
    expect(reasons(log)).toEqual([
      'start:40',
      'pass:10',
      'no_fail:5',
      'no_paid_hint:5',
      'stars:10',
    ]);
  });

  it('locks the solution until hint 3 and 3 failed runs, then charges its price', () => {
    const sol: EventPayload = { type: 'solution_opened', puzzle: NOT };
    const early = play(hint(0), attempt('fail'), hint(1), attempt('fail'), hint(2), sol);
    expect(deriveProgress(early, rules).rejected).toHaveLength(1);
    const notNot = bundle.puzzles.find((p) => p.id === NOT)!;
    expect(solutionLock(notNot, deriveProgress(early, rules))).toMatch(/Fail 1 more test run/);
    // A circuit that cannot be tested (an empty canvas) is not a failed run.
    const empty = play(hint(0), attempt('invalid'), attempt('invalid'), attempt('invalid'), sol);
    expect(deriveProgress(empty, rules).rejected).toHaveLength(1);
    expect(puzzleProgress(deriveProgress(empty, rules), NOT)).toMatchObject({
      failedRuns: 0,
      invalidRuns: 3,
    });
    // 40 − 15 for hints = 25 < 40: not affordable yet.
    const poor = play(
      hint(0),
      attempt('fail'),
      hint(1),
      attempt('fail'),
      hint(2),
      attempt('invalid'),
      attempt('fail'),
      sol,
    );
    expect(deriveProgress(poor, rules).rejected).toHaveLength(1);
    expect(solutionLock(notNot, deriveProgress(poor, rules))).toMatch(
      /costs 40 points\. You have 25/,
    );
  });

  it('marks a pass after the solution as assisted: no points, 1 star; a rebuild removes the mark', () => {
    // Earn enough first: a clean pass of NOT gives 30.
    const log = play(
      attempt('pass', 3),
      hint(0, 'L01-and'),
      attempt('fail', 0, 'L01-and'),
      hint(1, 'L01-and'),
      attempt('fail', 0, 'L01-and'),
      hint(2, 'L01-and'),
      attempt('fail', 0, 'L01-and'),
      { type: 'solution_opened', puzzle: 'L01-and' },
      attempt('pass', 3, 'L01-and'),
    );
    let p = deriveProgress(log, rules);
    expect(p.rejected).toEqual([]);
    // The worked solution sends the puzzle's cards to early review, before any pass.
    const bought = deriveProgress(log.slice(0, -1), rules);
    expect(puzzleProgress(bought, 'L01-and').passed).toBe(false);
    expect(Object.keys(bought.cards)).toEqual(
      expect.arrayContaining(bundle.puzzles.find((x) => x.id === 'L01-and')!.cards!),
    );
    expect(puzzleProgress(p, 'L01-and')).toMatchObject({
      passed: true,
      assisted: true,
      bestStars: 1,
    });
    expect(reasons(log).slice(-2)).toEqual(['hint:-10', 'solution:-40']);
    const rebuilt = [...log];
    let after = recordWithPoints(rebuilt, { type: 'rebuild_started', puzzle: 'L01-and' }, rules);
    after = recordWithPoints(after, attempt('pass', 3, 'L01-and'), rules);
    p = deriveProgress(after, rules);
    expect(puzzleProgress(p, 'L01-and')).toMatchObject({ assisted: false, bestStars: 3 });
    expect(reasons(after).slice(-2)).toEqual(['rebuild:10', 'stars:10']);
  });

  it('keeps a valid hash chain and flags any change to the ledger', () => {
    const log = play(hint(0), attempt('fail'), hint(1), attempt('pass', 2));
    expect(deriveProgress(log, rules).ledgerProblems).toEqual([]);

    const edited = structuredClone(log);
    const firstPoints = edited.find((e) => e.type === 'points')!;
    if (firstPoints.type === 'points') firstPoints.amount = 1000;
    expect(deriveProgress(edited, rules).ledgerProblems.join('\n')).toMatch(
      /breaks the hash chain[\s\S]*the rules give 40/,
    );

    const dropped = log.filter((e) => !(e.type === 'points' && e.reason === 'hint'));
    expect(deriveProgress(dropped, rules).ledgerProblems.join('\n')).toMatch(
      /breaks the hash chain/,
    );

    const extraPass = structuredClone(log);
    extraPass.push({ ...attempt('pass', 3, 'L01-or'), seq: extraPass.length + 1, at: 'x' });
    expect(deriveProgress(extraPass, rules).ledgerProblems.join('\n')).toMatch(
      /ledger entries are missing/,
    );
  });

  it('is the same for the same log', () => {
    const log = play(hint(0), hint(1), attempt('fail'), attempt('pass', 2));
    expect(deriveProgress([...log].reverse(), rules)).toEqual(deriveProgress(log, rules));
  });
});

describe('economy simulation', () => {
  it('a player who opens every hint and buys no solution never runs out in any world', () => {
    const real = buildContent(
      loadContent(fileURLToPath(new URL('../../content', import.meta.url))),
    ).bundle;
    for (const r of simulateHintHeavyPlayer(real)) {
      expect(r.refused, `world ${r.world}`).toEqual([]);
      expect(r.balance, `world ${r.world}`).toBeGreaterThan(0);
    }
  });
});

describe('hint prices by world', () => {
  // A world-4 puzzle whose second hint is paid: its price is doubled, the old price is kept.
  const p = bundle.puzzles.find(
    (x) => x.world === 4 && !x.sections && (x.hints[1]?.cost ?? 0) > 0,
  )!;
  const h1 = p.hints[1]!;
  const fail = attempt('fail', 0, p.id);

  it('doubles the price in world 4 and keeps the old one', () => {
    expect(h1.was_cost).toBeDefined();
    expect(h1.cost).toBe(h1.was_cost! * 2);
  });

  it('charges the new price when the event states it', () => {
    const log = play(hint(0, p.id), fail, { ...hint(1, p.id), cost: h1.cost } as EventPayload);
    expect(reasons(log)).toContain(`hint:${-h1.cost}`);
    expect(deriveProgress(log, rules).ledgerProblems).toEqual([]);
  });

  it('charges the old price to an old event with no price', () => {
    const log = play(hint(0, p.id), fail, hint(1, p.id));
    expect(reasons(log)).toContain(`hint:${-h1.was_cost!}`);
    expect(deriveProgress(log, rules).ledgerProblems).toEqual([]);
  });

  it('rejects a price that is neither', () => {
    const log = play(hint(0, p.id), fail, { ...hint(1, p.id), cost: 1 } as EventPayload);
    expect(deriveProgress(log, rules).rejected).toContain(log.at(-1)!.seq);
  });
});

describe('review points rule 2', () => {
  const card = bundle.cards.find((c) => c.drill?.format === 'convert')!;
  const puzzle = bundle.puzzles.find((p) => p.cards?.includes(card.id))!;
  const right = drillVariant(card, 0)!.answer;
  const review = (answer: number, points_rule?: 2): EventPayload => ({
    type: 'card_reviewed',
    card: card.id,
    rating: 3,
    answer,
    ...(points_rule ? { points_rule } : {}),
  });
  const pass = attempt('pass', 1, puzzle.id);

  it('pays a drill card only for a right pick', () => {
    expect(reasons(play(pass, review(right, 2)))).toContain('review:1');
    expect(reasons(play(pass, review((right + 1) % 4, 2)))).not.toContain('review:1');
  });

  it('keeps the first rule for old events', () => {
    expect(reasons(play(pass, review((right + 1) % 4)))).toContain('review:1');
  });
});
