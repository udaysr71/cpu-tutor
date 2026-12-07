import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ankiExport, ankiField } from '../../src/core/anki.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';

const bundle = buildContent(
  loadContent(fileURLToPath(new URL('../../content', import.meta.url))),
).bundle;

describe('Anki export', () => {
  it('quotes each field as HTML, with single quotes inside', () => {
    expect(ankiField('A **NAND** gate; "a < b" & c\nnext')).toBe(
      `"A <b>NAND</b> gate; 'a &lt; b' &amp; c<br>next"`,
    );
  });

  it('writes the Anki header and one line per card, sorted, with deck and tags', () => {
    const cards = bundle.cards.filter((c) => c.id.startsWith('L01-not'));
    const text = ankiExport([...cards].reverse());
    const lines = text.trimEnd().split('\n');
    expect(lines.slice(0, 5)).toEqual([
      '#separator:semicolon',
      '#html:true',
      '#notetype:Basic',
      '#deck column:3',
      '#tags column:4',
    ]);
    expect(lines).toHaveLength(5 + cards.length);
    expect(lines[5]).toBe(
      `"What does a NOT gate do?";"It gives the opposite of its input: 0 becomes 1, and 1 becomes 0.";"CPU Build::L01";"cpu L01 not"`,
    );
    expect(lines[6]!.startsWith('"You connect input A')).toBe(true);
    expect(text.endsWith('\n')).toBe(true);
    expect(ankiExport(cards)).toBe(text);
  });

  it('exports every card of the content but the drill cards: 4 fields, each quoted', () => {
    const lines = ankiExport(bundle.cards).trimEnd().split('\n').slice(5);
    const drills = bundle.cards.filter((c) => c.type === 'drill');
    expect(drills.length).toBeGreaterThan(0);
    expect(lines).toHaveLength(bundle.cards.length - drills.length);
    for (const l of lines)
      expect(l).toMatch(/^"[^"]*";"[^"]*";"CPU Build::(L\d\d|Errors)";"cpu (L\d\d|Errors)[^"]*"$/);
    expect(lines.filter((l) => l.includes('"CPU Build::Errors"'))).toHaveLength(
      bundle.errors.length,
    );
  });
});
