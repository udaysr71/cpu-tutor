import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import { computeStats } from '../../src/core/stats.ts';
import type { Netlist } from '../../src/engine/index.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';
import { recordWithPoints } from '../../scripts/lib/economy.ts';

const bundle = buildContent(
  loadContent(fileURLToPath(new URL('../../content', import.meta.url))),
).bundle;
// These tests fix the start points at 40, so content tuning does not change them.
bundle.economy.start_points = 40;
const net: Netlist = {
  format: 'cpu-tutor/netlist',
  version: 1,
  name: 'x',
  inputs: [],
  outputs: [],
  parts: [],
  wires: [],
};

describe('local stats', () => {
  it('counts runs, hints, points and time to pass from the log', () => {
    let log: GameEvent[] = [];
    const add = (p: EventPayload) => (log = recordWithPoints(log, p, bundle));
    add({ type: 'game_started' });
    add({ type: 'hint_opened', puzzle: 'L01-not', hint: 0 });
    const attempt = (status: 'pass' | 'fail'): EventPayload => ({
      type: 'attempt',
      puzzle: 'L01-not',
      content_version: 1,
      status,
      stars: status === 'pass' ? 2 : 0,
      gate_count: 2,
      depth: 2,
      netlist: net,
    });
    add(attempt('fail'));
    add({ type: 'hint_opened', puzzle: 'L01-not', hint: 1 });
    add(attempt('pass'));
    // Stored times: the puzzle starts at 10:00:00 and passes at 10:02:05.
    log = log.map((e) => ({
      ...e,
      at:
        e.type === 'attempt' && e.status === 'pass'
          ? '2026-12-04T10:02:05Z'
          : '2026-12-04T10:00:00Z',
    }));
    const s = computeStats(log, bundle);
    expect(s.points).toEqual({
      balance: 40 - 5 + 10 + 5,
      earned: 55,
      spent: 5,
      by_reason: { start: 40, hint: -5, pass: 10, stars: 5 },
      ledger_ok: true,
    });
    expect(s.puzzles.find((p) => p.id === 'L01-not')).toEqual({
      id: 'L01-not',
      world: 1,
      level: 'L01',
      started: true,
      runs: 2,
      failed_runs: 1,
      invalid_runs: 0,
      hints_opened: 2,
      paid_hints: 1,
      solution_opened: false,
      passed: true,
      stars: 2,
      best_gates: 2,
      assisted: false,
      seconds_to_pass: 125,
    });
    expect(s.puzzles.find((p) => p.id === 'L01-and')).toMatchObject({
      id: 'L01-and',
      started: false,
      passed: false,
      seconds_to_pass: null,
    });
    expect(JSON.stringify(s)).not.toMatch(/netlist|layout/);
  });

  it('times a first-run pass from the moment the puzzle opened, and counts untestable runs', () => {
    let log: GameEvent[] = [];
    const add = (p: EventPayload) => (log = recordWithPoints(log, p, bundle));
    add({ type: 'game_started' });
    add({ type: 'puzzle_opened', puzzle: 'L01-not' });
    const run = (status: 'pass' | 'invalid'): EventPayload => ({
      type: 'attempt',
      puzzle: 'L01-not',
      content_version: 1,
      status,
      stars: status === 'pass' ? 3 : 0,
      gate_count: 1,
      depth: 1,
      netlist: net,
    });
    add(run('invalid'));
    add(run('pass'));
    log = log.map((e) => ({
      ...e,
      at: e.type === 'puzzle_opened' ? '2026-12-04T10:00:00Z' : '2026-12-04T10:00:40Z',
    }));
    expect(computeStats(log, bundle).puzzles.find((p) => p.id === 'L01-not')).toMatchObject({
      runs: 2,
      failed_runs: 0,
      invalid_runs: 1,
      seconds_to_pass: 40,
    });
    // puzzle_opened changes no points: start 40 + pass 10 + stars 10 + no fail 5 + no paid hint 5.
    expect(computeStats(log, bundle).points.balance).toBe(70);
  });
});
