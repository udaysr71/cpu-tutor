/**
 * Export review cards to Anki, in its text import format: semicolon separator, every field in double quotes,
 * HTML on, Basic note type, one deck per level (error cards: CPU Build::Errors), tags. Needs Anki 2.1.55 or newer.
 * A pure function: the same cards give the same file.
 */
import type { Card } from '../engine/index.ts';

export const ANKI_DECK_ROOT = 'CPU Build';

/** One field as HTML in double quotes. Double quotes inside become single quotes . */
export function ankiField(text: string): string {
  const html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\r?\n/g, '<br>')
    .replace(/"/g, "'");
  return `"${html}"`;
}

/** The deck of a card under CPU Build: its level from the id (L01-not-def → L01), or Errors. */
export const cardLevel = (card: Pick<Card, 'id' | 'type'>): string =>
  card.type === 'error' ? 'Errors' : card.id.slice(0, 3);

/** The import file for these cards, sorted by id. Drill cards are left out: Anki cannot make their variants. */
export function ankiExport(
  cards: readonly Card[],
  /** The player's notebook note for a card's puzzle, added under the answer. */
  noteOf: (card: Card) => string | undefined = () => undefined,
): string {
  const lines = [
    '#separator:semicolon',
    '#html:true',
    '#notetype:Basic',
    '#deck column:3',
    '#tags column:4',
  ];
  for (const c of [...cards].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (c.back === undefined) continue;
    const level = cardLevel(c);
    const tags = ['cpu', level, ...(c.tags ?? [])].join(' ');
    lines.push(
      [
        ankiField(c.front),
        ankiField(
          noteOf(c)
            ? `${c.back}

My note: ${noteOf(c)}`
            : c.back,
        ),
        `"${ANKI_DECK_ROOT}::${level}"`,
        `"${tags}"`,
      ].join(';'),
    );
  }
  return lines.join('\n') + '\n';
}
