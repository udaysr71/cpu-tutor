import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { metTerms, searchCodex } from '../../src/core/codex.ts';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import { deriveProgress } from '../../src/core/progress.ts';
import type { Netlist } from '../../src/engine/index.ts';
import { buildContent, checkContent, loadContent } from '../../scripts/lib/content.ts';
import { recordWithPoints } from '../../scripts/lib/economy.ts';

const root = fileURLToPath(new URL('../../content', import.meta.url));
const content = loadContent(root);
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
function play(payloads: EventPayload[]): GameEvent[] {
  let log: GameEvent[] = [];
  for (const p of payloads) log = recordWithPoints(log, p, bundle, '2026-12-01T10:00:00.000Z');
  return log;
}
const fail = (puzzle: string, errors?: string[]): EventPayload => ({
  type: 'attempt',
  puzzle,
  content_version: bundle.content_version,
  status: 'fail',
  stars: 0,
  gate_count: 1,
  depth: 1,
  netlist: net,
  ...(errors ? { errors } : {}),
});

describe('Codex content', () => {
  it('has an entry for every term, and every entry is used', () => {
    expect(content.codex).not.toBeNull();
    const terms = new Set(bundle.puzzles.flatMap((p) => p.terms.map((t) => t.toLowerCase())));
    expect(new Set(bundle.codex.map((e) => e.term.toLowerCase()))).toEqual(terms);
  });

  it('reports a missing term, an unused term, a wrong level and a long definition', () => {
    const broken = structuredClone(content);
    broken.codex = broken.codex!.filter((e) => e.term !== 'NAND');
    broken.codex.push({ term: 'flux', level: 'L01', definition: 'x' });
    broken.codex.find((e) => e.term === 'XOR')!.level = 'L02';
    broken.codex.find((e) => e.term === 'bus')!.definition = 'word '.repeat(26);
    const messages = checkContent(broken).map((p) => p.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        'Term "nand" has no entry in codex.yaml.',
        'Term "flux" is not named by any puzzle.',
        'Term "XOR" has level L02; it first shows in L01-lesson (L01).',
        'Term "bus": the definition has more than 25 words.',
      ]),
    );
  });

  it('meets the terms of a puzzle when the player first opens it', () => {
    expect(metTerms(play([{ type: 'game_started' }]), bundle)).toEqual([]);
    const log = play([
      { type: 'game_started' },
      { type: 'puzzle_opened', puzzle: 'L01-not' },
      { type: 'puzzle_opened', puzzle: 'L01-and' },
      { type: 'puzzle_opened', puzzle: 'L01-not' },
    ]);
    const met = metTerms(log, bundle);
    expect(met.map((t) => t.term)).toEqual(['NAND', 'NOT', 'AND']);
    expect(met[0]).toMatchObject({ level: 'L01', puzzle: 'L01-not' });
    expect(searchCodex(met, 'OPPOSITE').map((t) => t.term)).toEqual(['NOT']);
    expect(searchCodex(met, '  ')).toHaveLength(3);
  });
});

describe('error cards', () => {
  it('has an entry and a card for every error type', () => {
    const types = new Set(
      bundle.puzzles.flatMap((p) =>
        [
          ...(p.misconceptions ?? []),
          ...(p.sections ?? []).flatMap((s) => s.misconceptions ?? []),
        ].map((m) => m.error_type),
      ),
    );
    expect(new Set(bundle.errors.map((e) => e.id))).toEqual(types);
    for (const t of types)
      expect(bundle.cards.find((c) => c.id === `err-${t}`)).toMatchObject({ type: 'error' });
  });

  it('reports an error type without an entry and an unused entry', () => {
    const broken = structuredClone(content);
    broken.errors = broken.errors!.filter((e) => e.id !== 'no-inversion');
    broken.errors.push({ id: 'made-up', name: 'x', front: 'x', back: 'x' });
    const messages = checkContent(broken).map((p) => p.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        'error_type "no-inversion" has no entry in errors.yaml.',
        'Error "made-up" is not an error_type of any puzzle.',
      ]),
    );
  });

  it('adds an error card to the deck the first time its mistake shows, once', () => {
    const log = play([
      { type: 'game_started' },
      fail('L01-not', ['no-inversion']),
      fail('L01-not', ['no-inversion']),
      fail('L01-not', ['not-a-known-type']),
    ]);
    const p = deriveProgress(log, bundle);
    expect(Object.keys(p.cards)).toEqual(['err-no-inversion']);
    expect(p.cards['err-no-inversion']!.puzzle).toBe('L01-not');
    // Without the content's error list (old rules), no error card joins.
    expect(Object.keys(deriveProgress(log, { ...bundle, errors: [] }).cards)).toEqual([]);
  });
});
