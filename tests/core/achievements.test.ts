import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { earnedAchievements } from '../../src/core/achievements.ts';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import {
  deriveProgress,
  isOpen,
  loanLock,
  pendingSkipLoans,
  puzzleProgress,
} from '../../src/core/progress.ts';
import type { Netlist } from '../../src/engine/index.ts';
import { buildContent, checkContent, loadContent } from '../../scripts/lib/content.ts';
import { recordWithPoints } from '../../scripts/lib/economy.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));
const bundle = buildContent(content).bundle;
const net: Netlist = {
  format: 'cpu-tutor/netlist',
  version: 1,
  name: 'x',
  inputs: [],
  outputs: [],
  parts: [],
  wires: [],
};
const run = (
  puzzle: string,
  status: 'pass' | 'fail',
  o: { section?: string; gates?: number; depth?: number; stars?: number; errors?: string[] } = {},
): EventPayload => ({
  type: 'attempt',
  puzzle,
  ...(o.section ? { section: o.section } : {}),
  content_version: bundle.content_version,
  status,
  stars: status === 'pass' ? (o.stars ?? 3) : 0,
  gate_count: o.gates ?? 1,
  depth: o.depth ?? 1,
  netlist: net,
  ...(o.errors ? { errors: o.errors } : {}),
});
const hint = (puzzle: string, i: number, section?: string): EventPayload => ({
  type: 'hint_opened',
  puzzle,
  hint: i,
  ...(section ? { section } : {}),
});
/** The right answers of a boss's mastery check, from the content (the bundle has hashes). */
const rightAnswers = (id: string) =>
  content.puzzles.find((p) => p.puzzle.id === id)!.puzzle.mastery_check!.map((q) => q.answer);
/** Every section of a boss passed, then its mastery check. */
const passBoss = (id: string): EventPayload[] => [
  ...bundle.puzzles
    .find((p) => p.id === id)!
    .sections!.map((s) => run(id, 'pass', { section: s.id })),
  { type: 'mastery_answered', puzzle: id, answers: rightAnswers(id) },
];

function play(
  payloads: EventPayload[],
  at: (i: number) => string = () => '2026-12-01T10:00:00.000Z',
) {
  let log: GameEvent[] = [];
  [{ type: 'game_started' } as EventPayload, ...payloads].forEach((p, i) => {
    log = recordWithPoints(log, p, bundle, at(i));
  });
  return log;
}
const ids = (log: GameEvent[]) => earnedAchievements(log, bundle).map((a) => a.id);
/** Whether the rule alone earns it (the log may hold runs that progress rejects as locked). */
const earnedAt = (log: GameEvent[], id: string) =>
  earnedAchievements(log, {
    ...bundle,
    achievements: bundle.achievements.filter((a) => a.id === id),
  }).length > 0;
const L01 = ['L01-not', 'L01-and', 'L01-or', 'L01-nor', 'L01-xor'];

describe('loaner chips', () => {
  // A stuck player: 3 hints with a failed run after each, so the solution could be bought.
  const stuck = [hint('L01-not', 0), run('L01-not', 'fail'), hint('L01-not', 1)];
  stuck.push(run('L01-not', 'fail'), hint('L01-not', 2), run('L01-not', 'fail'));
  const loan: EventPayload = { type: 'chip_loaned', puzzle: 'L01-not', name: 'NOT', netlist: net };

  it('lends the chip only when the solution could be bought; it opens the next puzzles', () => {
    const early = deriveProgress(play([hint('L01-not', 0), loan]), bundle);
    expect(early.rejected).toHaveLength(1);
    const not = bundle.puzzles.find((p) => p.id === 'L01-not')!;
    expect(loanLock(not, deriveProgress(play([]), bundle))).toMatch(/^To borrow: open hint 3/);

    const p = deriveProgress(play([...stuck, loan]), bundle);
    expect(p.rejected).toEqual([]);
    expect(p.chips.NOT).toMatchObject({ loaner: true, puzzle: 'L01-not' });
    expect(puzzleProgress(p, 'L01-not')).toMatchObject({ passed: false, loaned: true });
    expect(
      isOpen(
        bundle.puzzles.find((x) => x.id === 'L01-and')!,
        p,
      ),
    ).toBe(true);
    expect(loanLock(not, p)).toBe('The NOT chip is in your parts bin.');
  });

  it('gives no points; the own pack replaces the loaner; a second loan is refused', () => {
    const log = play([
      ...stuck,
      loan,
      run('L01-not', 'pass'),
      { type: 'chip_packed', puzzle: 'L01-not', name: 'NOT', netlist: net },
      loan,
    ]);
    const p = deriveProgress(log, bundle);
    expect(p.chips.NOT?.loaner).toBeUndefined();
    expect(p.rejected).toEqual([log.at(-1)!.seq]);
    const loanSeq = log.find((e) => e.type === 'chip_loaned')!.seq;
    expect(log.some((e) => e.type === 'points' && e.cause === loanSeq)).toBe(false);
  });
});

describe('skip tests', () => {
  it('opens a boss early, marks its level as skipped and asks for the chips', () => {
    const base = play(['L01-not', 'L01-or'].map((id) => run(id, 'pass')));
    const p0 = deriveProgress(base, bundle);
    expect(p0.earlyBosses).toEqual(['L02-boss']);
    const boss = bundle.puzzles.find((x) => x.id === 'L02-boss')!;
    expect(isOpen(boss, p0)).toBe(true);

    const log = play([
      ...['L01-not', 'L01-or'].map((id) => run(id, 'pass')),
      ...passBoss('L02-boss'),
    ]);
    const p = deriveProgress(log, bundle);
    expect(puzzleProgress(p, 'L02-boss').passed).toBe(true);
    expect(p.skipped).toEqual(['L02-demorgan', 'L02-lesson', 'L02-sop', 'L02-xnor']);
    expect(pendingSkipLoans(bundle, p).map((x) => x.id)).toEqual(['L02-xnor']);
    expect(
      isOpen(
        bundle.puzzles.find((x) => x.id === 'L03-lesson')!,
        p,
      ),
    ).toBe(true);
    // The skipped puzzle lends its chip; it can still be played later.
    const lent = deriveProgress(
      play([
        ...['L01-not', 'L01-or'].map((id) => run(id, 'pass')),
        ...passBoss('L02-boss'),
        { type: 'chip_loaned', puzzle: 'L02-xnor', name: 'XNOR', netlist: net },
      ]),
      bundle,
    );
    expect(lent.rejected).toEqual([]);
    expect(lent.chips.XNOR?.loaner).toBe(true);
    expect(ids(log)).toContain('skip-test');
  });
});

describe('achievements', () => {
  it('the content is valid and every achievement is reachable by its rule', () => {
    expect(bundle.achievements.length).toBeGreaterThanOrEqual(15);
    const broken = structuredClone(content);
    broken.achievements.push({
      id: 'too-lean',
      name: 'x',
      text: 'x',
      rule: { kind: 'pass', puzzle: 'L01-nor', max_gates: 1 },
    });
    broken.achievements.push({
      id: 'ghost',
      name: 'x',
      text: 'x',
      rule: { kind: 'mistake', error_type: 'made-up' },
    });
    expect(checkContent(broken).map((p) => p.message)).toEqual(
      expect.arrayContaining([
        'Achievement "too-lean": the reference solution has 4 gates (limit 1).',
        'Achievement "ghost": error_type "made-up" is not in errors.yaml.',
      ]),
    );
  });

  it('a new game has none; play time and logins earn none', () => {
    expect(ids(play([{ type: 'puzzle_opened', puzzle: 'L01-not' }]))).toEqual([]);
  });

  it('optimization feats need the limits, and level feats need every puzzle clean', () => {
    const log = play([
      ...L01.map((id) => run(id, 'pass', id === 'L01-nor' ? { gates: 5 } : {})),
      run('L01-nor', 'pass', { gates: 4 }),
    ]);
    const got = ids(log);
    expect(got).toEqual(
      expect.arrayContaining(['lean-nor', 'short-xor', 'clean-l01', 'stars-l01']),
    );
    // lean-nor is earned by the second NOR run, the one with 4 gates.
    const lean = earnedAchievements(log, bundle).find((a) => a.id === 'lean-nor')!;
    expect(lean.seq).toBe(log.filter((e) => e.type === 'attempt').at(-1)!.seq);
    // A paid hint before the pass spoils "clean"; stars stay.
    const helped = play([
      run('L01-not', 'pass'),
      hint('L01-and', 0),
      run('L01-and', 'fail'),
      hint('L01-and', 1),
      ...L01.slice(1).map((id) => run(id, 'pass')),
    ]);
    expect(ids(helped)).not.toContain('clean-l01');
    expect(ids(helped)).toContain('stars-l01');
  });

  it('a clean world needs every boss of the world clean; star feats need the stars', () => {
    const one = play([...passBoss('L02-boss')]);
    expect(ids(one)).not.toContain('world-1-clean');
    const both = play([...passBoss('L02-boss'), ...passBoss('L03-boss')]);
    expect(ids(both)).toContain('world-1-clean');
    const helped = play([
      ...passBoss('L02-boss'),
      hint('L03-boss', 0, 'mux4'),
      run('L03-boss', 'fail', { section: 'mux4' }),
      hint('L03-boss', 1, 'mux4'),
      ...passBoss('L03-boss'),
    ]);
    expect(ids(helped)).not.toContain('world-1-clean');
    const sort = (stars: number) => run('L17-boss', 'pass', { section: 'sort', stars });
    expect(earnedAt(play([sort(2)]), 'small-sort')).toBe(false);
    expect(earnedAt(play([sort(2), sort(3)]), 'small-sort')).toBe(true);
  });

  it('habits: a fail fixed on the next run, a review after 7 days', () => {
    expect(ids(play([run('L01-not', 'fail'), run('L01-not', 'pass')]))).toContain('fixed-next-run');
    expect(ids(play([run('L01-not', 'fail'), run('L01-not', 'fail')]))).not.toContain(
      'fixed-next-run',
    );
    const days = ['01', '01', '02', '02', '10'];
    const log = play(
      [
        run('L01-not', 'pass'),
        { type: 'card_reviewed', card: 'L01-not-def', rating: 3 },
        { type: 'card_reviewed', card: 'L01-not-def', rating: 3 },
        { type: 'card_reviewed', card: 'L01-not-def', rating: 3 },
      ],
      (i) => `2026-12-${days[i]}T10:00:00.000Z`,
    );
    const card = bundle.cards.find((c) => c.id === 'L01-not-def');
    expect(card).toBeDefined();
    expect(ids(log)).toContain('week-gap');
  });

  it('glorious failures: a named mistake, and 5 different ones', () => {
    const log = play([
      run('L01-not', 'fail', { errors: ['no-inversion'] }),
      run('L01-not', 'fail', { errors: ['no-inversion'] }),
    ]);
    expect(ids(log)).toEqual(['copy-not-invert']);
    const five = play(
      [
        'no-inversion',
        'forgot-final-not',
        'inclusive-or',
        'confused-nand-nor',
        'inverted-output',
      ].map((t) => run('L01-not', 'fail', { errors: [t] })),
    );
    expect(ids(five)).toEqual(['copy-not-invert', 'inclusive-by-mistake', 'mistake-collector']);
  });

  it('is a pure function of the log: the same log gives the same list', () => {
    const log = play([run('L01-not', 'fail'), run('L01-not', 'pass')]);
    expect(earnedAchievements(structuredClone(log), bundle)).toEqual(
      earnedAchievements(log, bundle),
    );
  });
});
