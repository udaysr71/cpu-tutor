import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import { migrateLog } from '../../src/core/migrate.ts';
import { deriveProgress } from '../../src/core/progress.ts';
import type { Netlist } from '../../src/engine/index.ts';
import { MemoryStorage } from '../../src/storage/index.ts';
import {
  buildContent,
  checkContent,
  loadContent,
  resolveRenames,
} from '../../scripts/lib/content.ts';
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

describe('save migrations', () => {
  it('resolves chains of renames in content-version order', () => {
    expect(
      resolveRenames([
        { content_version: 4, puzzles: { b: 'c' } },
        { content_version: 3, puzzles: { a: 'b' }, cards: { x: 'y' } },
      ]),
    ).toEqual({ puzzles: { a: 'c', b: 'c' }, cards: { x: 'y' } });
    expect(bundle.renames).toEqual({ puzzles: {}, cards: {} });
  });

  it('rejects a rename from an id in use, to a missing id, and a version out of order', () => {
    const broken = structuredClone(content);
    broken.migrations = [
      { content_version: 2, puzzles: { 'L01-not': 'L01-and', 'L01-old': 'L01-gone' } },
      { content_version: 2, cards: { 'old-card': 'L01-not-1' } },
      { content_version: 999 },
    ];
    expect(checkContent(broken).map((p) => p.message)).toEqual(
      expect.arrayContaining([
        'Puzzle id "L01-not" is renamed, but it is still in use.',
        'Puzzle id "L01-old" is renamed to "L01-gone", which does not exist.',
        'Migration 2: content versions must rise, starting above 1.',
        `Migration 999 is above the content version (${bundle.content_version}).`,
      ]),
    );
  });

  it('reads an old log with the new ids; the stored ledger still checks', () => {
    // A log from a version where L01-not was called L01-invert.
    const old = { ...bundle, renames: { puzzles: {}, cards: {} } };
    const oldRules = {
      ...old,
      puzzles: old.puzzles.map((p) => (p.id === 'L01-not' ? { ...p, id: 'L01-invert' } : p)),
    };
    let log: GameEvent[] = [];
    for (const p of [
      { type: 'game_started' } as const,
      { type: 'puzzle_opened', puzzle: 'L01-invert' } as const,
      pass('L01-invert'),
    ])
      log = recordWithPoints(log, p, oldRules, '2026-12-01T10:00:00.000Z');
    const now = { ...bundle, renames: { puzzles: { 'L01-invert': 'L01-not' }, cards: {} } };
    const p = deriveProgress(log, now);
    expect(p.ledgerProblems).toEqual([]);
    expect(p.puzzles['L01-not']?.passed).toBe(true);
    expect(p.puzzles['L01-invert']).toBeUndefined();
    // Without the migration, the old id is unknown and the ledger no longer matches.
    expect(deriveProgress(log, bundle).ledgerProblems).not.toEqual([]);
    const view = migrateLog(log, now.renames);
    expect(
      view
        .filter((e) => 'puzzle' in e && e.type !== 'points')
        .map((e) => 'puzzle' in e && e.puzzle),
    ).toEqual(['L01-not', 'L01-not']);
    expect(migrateLog(log, bundle.renames)).toBe(log);
  });
});

describe('drafts in storage', () => {
  it('stores, replaces and deletes drafts apart from the event log', async () => {
    const s = new MemoryStorage();
    await s.saveDraft('L01-not', '{"a":1}');
    await s.saveDraft('L01-and', '{"b":2}');
    await s.saveDraft('L01-not', '{"a":3}');
    await s.saveDraft('L01-and', null);
    expect(await s.loadDrafts()).toEqual({ 'L01-not': '{"a":3}' });
    expect(await s.load()).toEqual([]);
    await s.clearDrafts();
    expect(await s.loadDrafts()).toEqual({});
  });
});
