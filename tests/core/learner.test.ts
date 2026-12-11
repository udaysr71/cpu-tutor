import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import {
  BKT,
  SELF_RATED_WEIGHT,
  bktUpdate,
  deriveLearner,
  HINT_FACTOR,
  RUN_FACTOR,
  type Learner,
} from '../../src/core/learner.ts';
import { deriveProgress } from '../../src/core/progress.ts';
import { dueCards } from '../../src/core/review.ts';
import { computeStats } from '../../src/core/stats.ts';
import type { Netlist } from '../../src/engine/index.ts';
import { exportSave, parseSave } from '../../src/storage/index.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';
import { recordWithPoints } from '../../scripts/lib/economy.ts';

const bundle = buildContent(
  loadContent(fileURLToPath(new URL('../../content', import.meta.url))),
).bundle;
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
  puzzle: string,
  status: 'pass' | 'fail',
  extra: { stars?: number; section?: string; errors?: string[] } = {},
): EventPayload => ({
  type: 'attempt',
  puzzle,
  ...(extra.section ? { section: extra.section } : {}),
  content_version: 1,
  status,
  stars: status === 'pass' ? (extra.stars ?? 3) : 0,
  gate_count: 1,
  depth: 1,
  netlist: net,
  ...(extra.errors ? { errors: extra.errors } : {}),
});
const review = (card: string, rating: 1 | 2 | 3 | 4, confidence?: 1 | 2 | 3 | 4 | 5) =>
  ({ type: 'card_reviewed', card, rating, ...(confidence ? { confidence } : {}) }) as EventPayload;

/** Records events a day apart, so every card is due at its review. */
function play(payloads: EventPayload[]): GameEvent[] {
  let log: GameEvent[] = [];
  payloads.forEach((p, i) => {
    const at = new Date(Date.UTC(2026, 11, 1 + i * 30, 10)).toISOString();
    log = recordWithPoints(log, p, bundle, at);
  });
  return log;
}
const learn = (log: GameEvent[]): Learner =>
  deriveLearner(log, deriveProgress(log, bundle), bundle);
const masteryOf = (l: Learner, c: string) => l.mastery.find((m) => m.concept === c)?.mastery;

describe('learner model', () => {
  it('is empty for a new game', () => {
    expect(learn(play([{ type: 'game_started' }]))).toEqual({
      mastery: [],
      weak: [],
      practise: [],
      errors: [],
      confidentErrors: [],
    });
  });

  it('follows the BKT update: a clean first pass, then a card rated Good', () => {
    const one = bktUpdate(BKT.init, 1);
    expect(one).toBeCloseTo(0.4);
    expect(bktUpdate(one, 1)).toBeCloseTo(0.775);
    expect(bktUpdate(BKT.init, 0)).toBeLessThan(BKT.init + BKT.learn);
    const pass = learn(play([{ type: 'game_started' }, attempt('L01-not', 'pass')]));
    expect(pass.mastery).toEqual([{ concept: 'universal-gate', mastery: one, evidence: 1 }]);
    // One observation: the concept is new, not weak, so "next to practise" does not name it.
    expect(pass.weak).toEqual([]);
    expect(pass.practise).toEqual([]);
    const twice = learn(
      play([{ type: 'game_started' }, attempt('L01-not', 'pass'), review('L01-not-def', 1)]),
    );
    expect(twice.weak).toEqual(['universal-gate']);
    expect(twice.practise).toEqual([
      { concept: 'universal-gate', puzzles: ['L01-not', 'L01-and', 'L01-or'] },
    ]);
    const good = learn(
      play([{ type: 'game_started' }, attempt('L01-not', 'pass'), review('L01-not-def', 3)]),
    );
    // A self-rated review moves the estimate half as far as a checked answer.
    expect(masteryOf(good, 'universal-gate')).toBeCloseTo(one + SELF_RATED_WEIGHT * (0.775 - one));
    // A self-rating alone does not lift a concept out of "weak": a checked answer would.
    expect(good.weak).toEqual(['universal-gate']);
  });

  it('scores a first pass by failed runs and hint depth; the solution scores 0', () => {
    const score = (payloads: EventPayload[]) =>
      masteryOf(learn(play([{ type: 'game_started' }, ...payloads])), 'universal-gate')!;
    const clean = score([attempt('L01-not', 'pass')]);
    // The first failed run is one wrong observation; the pass after it counts 0.75.
    const oneFail = score([attempt('L01-not', 'fail'), attempt('L01-not', 'pass')]);
    expect(oneFail).toBeCloseTo(bktUpdate(bktUpdate(BKT.init, 0), RUN_FACTOR[1]));
    // More failed runs add no more wrong observations, but lower the pass score.
    const threeFails = score([
      attempt('L01-not', 'fail'),
      attempt('L01-not', 'fail'),
      attempt('L01-not', 'fail'),
      attempt('L01-not', 'pass'),
    ]);
    expect(threeFails).toBeCloseTo(bktUpdate(bktUpdate(BKT.init, 0), RUN_FACTOR[2]));
    const hint1 = score([
      { type: 'hint_opened', puzzle: 'L01-not', hint: 0 },
      attempt('L01-not', 'pass'),
    ]);
    expect(hint1).toBeCloseTo(bktUpdate(BKT.init, HINT_FACTOR[1]));
    expect(clean).toBeGreaterThan(hint1);
    expect(hint1).toBeGreaterThan(oneFail);
    // A pass after the passed run does not count again.
    expect(score([attempt('L01-not', 'pass'), attempt('L01-not', 'pass')])).toBeCloseTo(clean);
  });

  it('counts each card review with the rating it counts with', () => {
    const base = [{ type: 'game_started' } as EventPayload, attempt('L01-not', 'pass')];
    const again = learn(play([...base, review('L01-not-def', 1)]));
    const one = bktUpdate(BKT.init, 1);
    expect(masteryOf(again, 'universal-gate')).toBeCloseTo(
      one + SELF_RATED_WEIGHT * (bktUpdate(one, 0) - one),
    );
    const later = learn(play([...base, review('L01-not-def', 1), review('L01-not-def', 4)]));
    expect(later.mastery[0]!.evidence).toBe(3);
    expect(masteryOf(later, 'universal-gate')).toBeGreaterThan(masteryOf(again, 'universal-gate')!);
  });

  it('counts each accepted mastery check, per question concept', () => {
    const sections = ['xor4', 'majority', 'parity'].map((s) =>
      attempt('L02-boss', 'pass', { section: s }),
    );
    const pre = bundle.puzzles
      .slice(
        0,
        bundle.puzzles.findIndex((p) => p.id === 'L02-boss'),
      )
      .map((p) => attempt(p.id, 'pass'));
    const start = [{ type: 'game_started' } as EventPayload, ...pre, ...sections];
    const mastery = (answers: number[]): EventPayload => ({
      type: 'mastery_answered',
      puzzle: 'L02-boss',
      answers,
    });
    // From content/puzzles/L02/L02-boss.yaml: q1 (de-morgan) is choice 1.
    const right = learn(play([...start, mastery([1, 0, 1, 1, 1])]));
    const wrongFirst = learn(play([...start, mastery([0, 0, 1, 1, 1])]));
    const deMorgan = (l: Learner) => l.mastery.find((m) => m.concept === 'de-morgan')!;
    expect(deMorgan(right).mastery).toBeGreaterThan(deMorgan(wrongFirst).mastery);
    expect(deMorgan(right).evidence).toBe(deMorgan(wrongFirst).evidence);
    // A second check adds observations.
    const retried = learn(play([...start, mastery([0, 0, 1, 1, 1]), mastery([1, 0, 1, 1, 1])]));
    expect(deMorgan(retried).evidence).toBe(deMorgan(right).evidence + 1);
    // A check before the sections pass is rejected and counts for nothing.
    const early = learn(play([{ type: 'game_started' }, ...pre, mastery([1, 0, 1, 1, 1])]));
    const none = learn(play([{ type: 'game_started' }, ...pre]));
    expect(early.mastery).toEqual(none.mastery);
  });

  it('keeps an error log from the stored error types, newest first', () => {
    const l = learn(
      play([
        { type: 'game_started' },
        attempt('L01-not', 'fail', { errors: ['no-inversion'] }),
        attempt('L01-not', 'fail', { errors: ['no-inversion'] }),
        attempt('L01-not', 'pass'),
        attempt('L01-and', 'fail', { errors: ['nand-not-and'] }),
      ]),
    );
    expect(l.errors).toEqual([
      { type: 'nand-not-and', count: 1, last: expect.any(Number), puzzles: ['L01-and'] },
      { type: 'no-inversion', count: 2, last: expect.any(Number), puzzles: ['L01-not'] },
    ]);
    const s = computeStats(
      play([{ type: 'game_started' }, attempt('L01-not', 'fail', { errors: ['no-inversion'] })]),
      bundle,
    );
    expect(s.learner).toEqual({
      mastery: { 'universal-gate': Math.round(bktUpdate(BKT.init, 0) * 100) / 100 },
      weak: [],
      errors: { 'no-inversion': 1 },
      confident_errors: 0,
    });
  });

  it('puts high-confidence errors first in the queue until a Good review clears them', () => {
    const base = [{ type: 'game_started' } as EventPayload, attempt('L01-not', 'pass')];
    const log = play([...base, review('L01-not-predict', 1, 5)]);
    const p = deriveProgress(log, bundle);
    expect(learn(log).confidentErrors).toEqual(['L01-not-predict']);
    const far = '2027-12-01T00:00:00.000Z';
    expect(dueCards(p.cards, far).map((c) => c.card)).toEqual(['L01-not-predict', 'L01-not-def']);
    // Again with low confidence is not a high-confidence error.
    expect(learn(play([...base, review('L01-not-predict', 1, 2)])).confidentErrors).toEqual([]);
    // Hard keeps it; Good clears it.
    const hard = play([...base, review('L01-not-predict', 1, 5), review('L01-not-predict', 2)]);
    expect(learn(hard).confidentErrors).toEqual(['L01-not-predict']);
    const good = play([...base, review('L01-not-predict', 1, 4), review('L01-not-predict', 3)]);
    expect(learn(good).confidentErrors).toEqual([]);
  });

  it('gives the same model after a save round trip', () => {
    const log = play([
      { type: 'game_started' },
      attempt('L01-not', 'fail', { errors: ['no-inversion'] }),
      attempt('L01-not', 'pass', { stars: 2 }),
      review('L01-not-def', 1, 5),
    ]);
    const back = parseSave(exportSave(log, bundle.content_version), bundle.content_version);
    expect(learn(back.events)).toEqual(learn(log));
    expect(learn(log)).toEqual(learn(log));
  });
});

describe('save file checks for the learner fields', () => {
  it('rejects a confidence outside 1–5 and errors that are not a list of strings', () => {
    const log = play([
      { type: 'game_started' },
      attempt('L01-not', 'fail', { errors: ['no-inversion'] }),
    ]);
    const bad = (patch: Record<string, unknown>, type: string) =>
      exportSave(
        log.map((e) => (e.type === type ? ({ ...e, ...patch } as GameEvent) : e)),
        bundle.content_version,
      );
    expect(() =>
      parseSave(bad({ errors: 'no-inversion' }, 'attempt'), bundle.content_version),
    ).toThrow(/errors/);
    const withReview = play([
      { type: 'game_started' },
      attempt('L01-not', 'pass'),
      review('L01-not-def', 3, 3),
    ]);
    const text = exportSave(
      withReview.map((e) =>
        e.type === 'card_reviewed' ? ({ ...e, confidence: 7 } as unknown as GameEvent) : e,
      ),
      1,
    );
    expect(() => parseSave(text, bundle.content_version)).toThrow(/confidence/);
  });
});

describe('evidence per field', () => {
  it('counts a lesson pass for the concepts its fields name, warm-ups included', () => {
    const lesson = bundle.puzzles.find((p) => p.id === 'L05-lesson')!;
    const named = new Set(lesson.worksheet!.fields.flatMap((f) => (f.concept ? [f.concept] : [])));
    expect(named.has('mux')).toBe(true); // a warm-up from Level 3
    const before = bundle.puzzles
      .slice(
        0,
        bundle.puzzles.findIndex((p) => p.id === 'L05-lesson'),
      )
      .map((p) => attempt(p.id, 'pass'));
    const l = learn(play([{ type: 'game_started' }, ...before, attempt('L05-lesson', 'pass')]));
    const after = (c: string) => l.mastery.find((m) => m.concept === c)?.evidence ?? 0;
    // Each named concept gains one observation from the lesson; L05's own "bus" is not named.
    expect(named.has('bus')).toBe(false);
    const withoutLesson = learn(play([{ type: 'game_started' }, ...before]));
    const was = (c: string) => withoutLesson.mastery.find((m) => m.concept === c)?.evidence ?? 0;
    for (const c of named) expect(after(c)).toBe(was(c) + 1);
    expect(after('bus')).toBe(was('bus'));
  });
});
