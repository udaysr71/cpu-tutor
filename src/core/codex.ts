/**
 * The Codex : the terms the player has met. A term is met when the player first
 * opens a puzzle that names it (any event of that puzzle). A pure function of the event log.
 */
import type { Bundle, CodexEntry } from '../engine/index.ts';
import type { GameEvent } from './events.ts';

export interface MetTerm extends CodexEntry {
  /** The puzzle where the player met the term. */
  puzzle: string;
  /** Seq of the first event of that puzzle. */
  seq: number;
}

/** Terms met, in the order the player met them (then by the puzzle's term order). */
export function metTerms(
  events: readonly GameEvent[],
  rules: Pick<Bundle, 'puzzles' | 'codex'>,
): MetTerm[] {
  const entries = new Map(rules.codex.map((e) => [e.term.toLowerCase(), e]));
  const puzzles = new Map(rules.puzzles.map((p) => [p.id, p]));
  const met = new Map<string, MetTerm>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    if (!('puzzle' in e) || e.type === 'points') continue;
    for (const t of puzzles.get(e.puzzle)?.terms ?? []) {
      const entry = entries.get(t.toLowerCase());
      if (entry && !met.has(entry.term))
        met.set(entry.term, { ...entry, puzzle: e.puzzle, seq: e.seq });
    }
  }
  return [...met.values()];
}

/** Codex entries whose term or definition contains the query (case ignored). */
export function searchCodex<T extends CodexEntry>(entries: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...entries];
  return entries.filter(
    (e) => e.term.toLowerCase().includes(q) || e.definition.toLowerCase().includes(q),
  );
}
