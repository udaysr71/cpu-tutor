import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import { deriveProgress } from '../../src/core/progress.ts';
import { dueCards, REVIEW_DAILY_CAP } from '../../src/core/review.ts';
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
const pass = (puzzle: string): EventPayload => ({
  type: 'attempt',
  puzzle,
  content_version: 1,
  status: 'pass',
  stars: 3,
  gate_count: 1,
  depth: 1,
  netlist: net,
});
const review = (card: string, rating: 1 | 2 | 3 | 4 = 3): EventPayload => ({
  type: 'card_reviewed',
  card,
  rating,
});

/** Records events, each at its own stored time. */
function play(steps: [string, EventPayload][]): GameEvent[] {
  let log: GameEvent[] = [];
  for (const [at, p] of steps) log = recordWithPoints(log, p, bundle, at);
  return log;
}
const reviewPoints = (log: GameEvent[]) =>
  log.filter((e) => e.type === 'points' && e.reason === 'review').length;

const T0 = '2026-12-01T10:00:00.000Z';

describe('review cards', () => {
  it('adds a puzzle’s cards when it first passes, due at once', () => {
    const log = play([
      [T0, { type: 'game_started' }],
      ['2026-12-01T10:05:00.000Z', pass('L01-not')],
    ]);
    const p = deriveProgress(log, bundle);
    expect(Object.keys(p.cards).sort()).toEqual(['L01-not-def', 'L01-not-predict']);
    expect(p.cards['L01-not-def']!.due).toBe('2026-12-01T10:05:00.000Z');
    expect(dueCards(p.cards, T0)).toEqual([]);
    expect(dueCards(p.cards, '2026-12-01T10:05:00.000Z').map((c) => c.card)).toEqual([
      'L01-not-def',
      'L01-not-predict',
    ]);
  });

  it('pays +1 for a due card, nothing for a card that is not due, and schedules the next review', () => {
    const log = play([
      [T0, { type: 'game_started' }],
      [T0, pass('L01-not')],
      ['2026-12-01T11:00:00.000Z', review('L01-not-def', 4)],
      ['2026-12-01T11:01:00.000Z', review('L01-not-def', 4)],
    ]);
    const p = deriveProgress(log, bundle);
    expect(reviewPoints(log)).toBe(1);
    expect(p.ledgerProblems).toEqual([]);
    const s = p.cards['L01-not-def']!;
    expect(s.reviews).toBe(2);
    expect(s.due > '2026-12-02').toBe(true);
  });

  it('caps review points per UTC day', () => {
    // Pass enough puzzles to have more than 20 cards, then review each card once on one day.
    const ids = ['L01-not', 'L01-and', 'L01-or', 'L01-nor', 'L01-xor', 'L02-demorgan', 'L02-sop'];
    ids.push('L02-xnor', 'L03-mux2', 'L03-demux2', 'L03-dec2');
    const steps: [string, EventPayload][] = [[T0, { type: 'game_started' }]];
    for (const id of ids) steps.push([T0, pass(id)]);
    const first = deriveProgress(play(steps), bundle);
    const deck = Object.keys(first.cards);
    expect(deck.length).toBeGreaterThan(REVIEW_DAILY_CAP);
    for (const c of deck) steps.push(['2026-12-01T12:00:00.000Z', review(c)]);
    const log = play(steps);
    expect(reviewPoints(log)).toBe(REVIEW_DAILY_CAP);
    expect(deriveProgress(log, bundle).reviewsPaid).toEqual({ '2026-12-01': REVIEW_DAILY_CAP });
  });

  it('rejects a review of a card that is not in the deck', () => {
    const log = play([
      [T0, { type: 'game_started' }],
      [T0, review('L01-not-def')],
    ]);
    expect(deriveProgress(log, bundle).rejected).toEqual([3]);
    expect(reviewPoints(log)).toBe(0);
  });

  it('gives the same schedule for the same log, also after a save round trip', () => {
    const log = play([
      [T0, { type: 'game_started' }],
      [T0, pass('L01-not')],
      ['2026-12-01T11:00:00.000Z', review('L01-not-def', 1)],
      ['2026-12-01T11:20:00.000Z', review('L01-not-def', 3)],
      ['2026-12-03T09:00:00.000Z', review('L01-not-def', 2)],
    ]);
    const again = parseSave(exportSave(log, 1), 1).events;
    const a = deriveProgress(log, bundle).cards;
    const b = deriveProgress(again, bundle).cards;
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(a['L01-not-def']!.lapses).toBeGreaterThanOrEqual(0);
  });
});
