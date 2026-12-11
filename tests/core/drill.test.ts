import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { drillVariant, effectiveRating } from '../../src/core/drill.ts';
import { formatValue } from '../../src/core/numbers.ts';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import { deriveProgress } from '../../src/core/progress.ts';
import { dueCards, newSchedule, reviewed, type CardSchedule } from '../../src/core/review.ts';
import { evalExpr, parseExpression, type Card, type Netlist } from '../../src/engine/index.ts';
import { exportSave, parseSave } from '../../src/storage/index.ts';
import { buildContent, checkContent, familyTable, loadContent } from '../../scripts/lib/content.ts';
import { recordWithPoints } from '../../scripts/lib/economy.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));
const bundle = buildContent(content).bundle;
const drills = bundle.cards.filter((c) => c.type === 'drill');
const card = (id: string) => bundle.cards.find((c) => c.id === id)!;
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
  content_version: bundle.content_version,
  status: 'pass',
  stars: 3,
  gate_count: 1,
  depth: 1,
  netlist: net,
});
function play(payloads: EventPayload[]): GameEvent[] {
  let log: GameEvent[] = [];
  [{ type: 'game_started' } as EventPayload, ...payloads].forEach((p, i) => {
    log = recordWithPoints(log, p, bundle, new Date(Date.UTC(2026, 11, 1 + i * 30)).toISOString());
  });
  return log;
}

describe('drill cards', () => {
  it('are in the bundle with their family, and every puzzle card list names real cards', () => {
    expect(drills.map((c) => c.id)).toEqual([
      'L01-drill-gates-predict',
      'L01-drill-gates-which',
      'L02-drill-gates-row',
      'L03-drill-decode-row',
      'L03-drill-decode-which',
      'L03-drill-route-predict',
      'L03-drill-route-which',
      'L04-drill-convert4',
      'L04-drill-convert8',
      'L05-drill-fa-predict',
      'L05-drill-fa-which',
      'L06-drill-flags',
      'L07-drill-latch',
      'L18-drill-predictor',
      'L19-drill-miss',
      'L20-drill-hazard',
    ]);
    // The L01 cards name only the L01 gates; XNOR comes in L02.
    expect(card('L01-drill-gates-which').family!.members.map((m) => m.name)).toEqual([
      'AND',
      'OR',
      'NAND',
      'NOR',
      'XOR',
    ]);
    expect(card('L02-drill-gates-row').family!.members).toHaveLength(6);
  });

  it('gives the same variant for the same review, and answers from the engine', () => {
    for (const c of drills.filter((d) => d.family))
      for (let n = 0; n < 30; n++) {
        const v = drillVariant(c, n)!;
        expect(drillVariant(c, n)).toEqual(v);
        expect(v.answer).toBeGreaterThanOrEqual(0);
        expect(v.answer).toBeLessThan(v.choices.length);
        const family = c.family!;
        if (c.drill!.format === 'which') {
          const member = family.members[v.answer]!;
          const rows = v.table!.rows;
          rows.forEach((r) => {
            const env = Object.fromEntries(family.inputs.map((x, i) => [x, r.values[i]!]));
            expect(r.out).toBe(evalExpr(parseExpression(member.expr), env));
          });
          // No other member has the same table, so the answer is the only right one.
          const table = rows.map((r) => r.out).join('');
          expect(
            family.members.filter((m) => familyTable(family.inputs, m.expr) === table),
          ).toHaveLength(1);
        } else {
          expect(v.choices).toEqual(['0', '1']);
          const member = family.members.find((m) => v.explain === m.rule)!;
          if (c.drill!.format === 'row') {
            const hidden = v.table!.rows.find((r) => r.out === null)!;
            const env = Object.fromEntries(family.inputs.map((x, i) => [x, hidden.values[i]!]));
            expect(v.answer).toBe(evalExpr(parseExpression(member.expr), env));
            expect(v.table!.rows.filter((r) => r.out === null)).toHaveLength(1);
          } else {
            expect(v.prompt.startsWith(`${member.name}: `)).toBe(true);
          }
        }
      }
  });

  it('mixes members and rows across reviews', () => {
    const c = card('L02-drill-gates-row');
    const members = new Set(Array.from({ length: 30 }, (_, n) => drillVariant(c, n)!.explain));
    expect(members.size).toBeGreaterThan(3);
    expect(drillVariant(card('L01-not-def'), 0)).toBeNull();
  });

  it('counts a wrong answer as Again, and a right one with its rating', () => {
    const c = card('L01-drill-gates-predict');
    const v = drillVariant(c, 0)!;
    expect(effectiveRating(c, 0, 3, v.answer)).toBe(3);
    expect(effectiveRating(c, 0, 4, 1 - v.answer)).toBe(1);
    expect(effectiveRating(c, 0, 3, undefined)).toBe(3);
    expect(effectiveRating(card('L01-not-def'), 0, 3, 0)).toBe(3);

    const base = [...['L01-not', 'L01-and', 'L01-or', 'L01-nor'].map(pass), pass('L01-xor')];
    const right = deriveProgress(
      play([...base, { type: 'card_reviewed', card: c.id, rating: 3, answer: v.answer }]),
      bundle,
    );
    const wrong = deriveProgress(
      play([...base, { type: 'card_reviewed', card: c.id, rating: 3, answer: 1 - v.answer }]),
      bundle,
    );
    expect(right.reviews.at(-1)).toMatchObject({ card: c.id, rating: 3 });
    expect(wrong.reviews.at(-1)).toMatchObject({ card: c.id, rating: 1 });
    expect(wrong.cards[c.id]!.lastRating).toBe(1);
    expect(wrong.cards[c.id]!.due < right.cards[c.id]!.due).toBe(true);
  });

  it('round-trips the answer in a save file and rejects a bad one', () => {
    const log = play([
      ...['L01-not', 'L01-and', 'L01-or', 'L01-nor', 'L01-xor'].map(pass),
      { type: 'card_reviewed', card: 'L01-drill-gates-which', rating: 3, answer: 2 },
    ]);
    const text = exportSave(log, bundle.content_version);
    expect(exportSave(parseSave(text, bundle.content_version).events, bundle.content_version)).toBe(
      text,
    );
    const bad = text.replace('"answer": 2', '"answer": -1');
    expect(() => parseSave(bad, bundle.content_version)).toThrow(/answer/);
  });
});

describe('review queue', () => {
  const at = '2026-12-01T00:00:00.000Z';
  const later = '2027-06-01T00:00:00.000Z';
  const deck = (list: [string, string][]): Record<string, CardSchedule> =>
    Object.fromEntries(list.map(([c, p]) => [c, newSchedule(c, p, at)]));

  it('interleaves: no two cards of one puzzle in a row while another card can go between', () => {
    const cards = deck([
      ['a1', 'P1'],
      ['a2', 'P1'],
      ['a3', 'P1'],
      ['b1', 'P2'],
      ['c1', 'P3'],
    ]);
    expect(dueCards(cards, later).map((c) => c.card)).toEqual(['a1', 'b1', 'a2', 'c1', 'a3']);
  });

  it('puts high-confidence errors first, then cards of weak puzzles', () => {
    const cards = deck([
      ['a1', 'P1'],
      ['b1', 'P2'],
      ['c1', 'P3'],
    ]);
    cards.c1 = reviewed(cards.c1!, 1, at, 5);
    expect(cards.c1.confidentError).toBe(true);
    expect(dueCards(cards, later, new Set(['P2'])).map((c) => c.card)).toEqual(['c1', 'b1', 'a1']);
  });

  it('schedules cards of hard concepts for a higher retention: they come back sooner', () => {
    const easy = reviewed(newSchedule('x', 'P', at), 3, at);
    const hard = reviewed(newSchedule('x', 'P', at, true), 3, at);
    const again = (s: CardSchedule) => reviewed(s, 3, s.due);
    expect(again(hard).due < again(easy).due).toBe(true);
    // In the game: a card is hard when its puzzle names a hard concept.
    expect(bundle.review.hard_concepts).toContain('mux');
    const log = play([pass('L01-not')]);
    expect(deriveProgress(log, bundle).cards['L01-not-def']!.hard).toBe(false);
    const rules = { ...bundle, review: { ...bundle.review, hard_concepts: ['universal-gate'] } };
    expect(deriveProgress(log, rules).cards['L01-not-def']!.hard).toBe(true);
  });
});

describe('review.yaml checks', () => {
  it('rejects look-alike members with the same table, unknown inputs and unknown families', () => {
    const broken = structuredClone(content);
    const gates = broken.review.families.find((f) => f.id === 'gates2')!;
    gates.members.push({ name: 'AND again', expr: 'B AND A', rule: 'Same as AND.' });
    gates.members.push({ name: 'With C', expr: 'A AND C', rule: 'Uses C.' });
    gates.members.push({ name: 'Always', expr: 'A OR NOT A', rule: 'Always 1.' });
    broken.review.daily.requires = ['L09-none'];
    broken.review.hard_concepts = ['nothing'];
    const extra: Card = {
      id: 'L01-drill-x',
      type: 'drill',
      front: 'X',
      drill: { family: 'nope', format: 'which' },
    };
    broken.cards.push({ file: 'cards/L01.yaml', level: 'L01', card: extra });
    const messages = checkContent(broken).map((p) => p.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        'Family "gates2", member "AND again": it has the same truth table as "AND".',
        'Family "gates2", member "With C": C is not an input of the family.',
        'Family "gates2", member "Always": the output never changes.',
        'daily.requires: puzzle "L09-none" does not exist.',
        'hard_concepts: no puzzle names concept "nothing".',
        'Card "L01-drill-x": family "nope" is not in review.yaml.',
      ]),
    );
  });
});

describe('convert drills', () => {
  it('ask for the same bits in another format; the wrong choices are classic mistakes', () => {
    const c = card('L04-drill-convert8');
    expect(c.family).toBeUndefined();
    const seen = new Set<string>();
    for (let n = 0; n < 60; n++) {
      const v = drillVariant(c, n)!;
      expect(drillVariant(c, n)).toEqual(v);
      expect(v.choices).toHaveLength(4);
      expect(new Set(v.choices).size).toBe(4);
      const m = /^8 bits: (\S+) in (.+)\. Which (.+) value has the same bits\?$/.exec(v.prompt)!;
      expect(m).not.toBeNull();
      expect(m[2]).not.toBe(m[3]);
      seen.add(`${m[2]}>${m[3]}`);
      // The explanation names the bits; the answer is those bits in the target format.
      const bits = /The bits are 0b([01]{8})\./.exec(v.explain)![1]!;
      const value = parseInt(bits, 2);
      const fmt = {
        binary: 'bin',
        hex: 'hex',
        'unsigned decimal': 'unsigned',
        'signed decimal': 'signed',
      } as const;
      expect(v.choices[v.answer]).toBe(formatValue(value, 8, fmt[m[3] as keyof typeof fmt]));
      expect(formatValue(value, 8, fmt[m[2] as keyof typeof fmt])).toBe(m[1]);
    }
    expect(seen.size).toBeGreaterThan(6);
  });

  it('counts a wrong convert answer as Again', () => {
    const c = card('L04-drill-convert4');
    const v = drillVariant(c, 3)!;
    expect(effectiveRating(c, 3, 4, v.answer)).toBe(4);
    expect(effectiveRating(c, 3, 4, (v.answer + 1) % 4)).toBe(1);
  });
});

describe('flags drills', () => {
  it('ask which flags an 8-bit ADD or SUB sets, with C and V as a CPU sets them', () => {
    const c = card('L06-drill-flags');
    const seen = new Set<number>();
    for (let n = 0; n < 80; n++) {
      const v = drillVariant(c, n)!;
      expect(drillVariant(c, n)).toEqual(v);
      expect(v.choices).toEqual(['No flag', 'C only', 'V only', 'C and V']);
      const m = /^8 bits: 0x([0-9A-F]{2}) ([+−]) 0x([0-9A-F]{2})\. Which flags/.exec(v.prompt)!;
      expect(m).not.toBeNull();
      const a = parseInt(m[1]!, 16);
      const b = parseInt(m[3]!, 16);
      const sa = a >= 128 ? a - 256 : a;
      const sb = b >= 128 ? b - 256 : b;
      const add = m[2] === '+';
      const carry = add ? a + b > 255 : a >= b;
      const s = add ? sa + sb : sa - sb;
      const over = s < -128 || s > 127;
      expect(v.answer).toBe(Number(carry) + 2 * Number(over));
      seen.add(v.answer);
    }
    // All four answers come up.
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });
});
