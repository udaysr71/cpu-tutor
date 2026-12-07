/**
 * Save migrations (CLAUDE.md: "Renames need a migration entry"). The stored
 * log never changes (it is append-only, and ledger hashes cover puzzle ids). The game reads it
 * through migrateLog(), which gives old puzzle and card ids their current names. Ledger entries
 * keep their stored ids; deriveProgress() renames them only to compare them with the rules.
 */
import type { Renames } from '../engine/index.ts';
import type { GameEvent } from './events.ts';

/** The current id of a possibly old id. */
export const renamed = (map: Record<string, string> | undefined, id: string): string =>
  map?.[id] ?? id;

/** The log with current ids. Returns the same array when nothing is renamed. */
export function migrateLog(events: GameEvent[], renames: Renames | undefined): GameEvent[] {
  if (!renames) return events;
  const { puzzles, cards } = renames;
  if (Object.keys(puzzles).length === 0 && Object.keys(cards).length === 0) return events;
  return events.map((e) => {
    if (e.type === 'points') return e;
    if (e.type === 'card_reviewed') {
      const card = renamed(cards, e.card);
      return card === e.card ? e : { ...e, card };
    }
    if (!('puzzle' in e)) return e;
    const puzzle = renamed(puzzles, e.puzzle);
    return puzzle === e.puzzle ? e : { ...e, puzzle };
  });
}
