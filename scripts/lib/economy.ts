/**
 * Economy simulation ("for each world, a player who uses every hint 3 but no solutions
 * still ends the world with points left"). Runs the real ledger rules (src/core/progress.ts) on
 * a made-up event log, the same way the app records events.
 */
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import { answerHash } from '../../src/core/mastery.ts';
import { deriveProgress, pendingPoints, type PointsRules } from '../../src/core/progress.ts';
import { dueCards } from '../../src/core/review.ts';
import type { Bundle, Netlist } from '../../src/engine/index.ts';

/** Appends an event and the ledger entries it earns, as the app does. Returns the new log. */
export function recordWithPoints(
  events: readonly GameEvent[],
  payload: EventPayload,
  rules: PointsRules,
  /** The stored time of the new events. Review schedules use it. */
  at = 'sim',
): GameEvent[] {
  const out = [...events];
  const add = (p: EventPayload) => out.push({ ...p, seq: out.length + 1, at });
  add(payload);
  for (const pts of pendingPoints(out, rules)) add(pts);
  return out;
}

const EMPTY_NETLIST: Netlist = {
  format: 'cpu-tutor/netlist',
  version: 1,
  name: 'sim',
  inputs: [],
  outputs: [],
  parts: [],
  wires: [],
};

export interface WorldResult {
  world: number;
  puzzles: number;
  /** Balance after the last puzzle of the world. */
  balance: number;
  /** Lowest balance at any point in the world. */
  lowest: number;
  /** Hint purchases the rules refused (the player could not pay). */
  refused: string[];
}

/**
 * A worst-case player: in every puzzle (and boss section) opens every hint, fails 3 test runs,
 * then passes with 1 star. Never buys a solution. A boss's mastery check is failed once (no
 * right answers), then passed. With `reviews`, after each puzzle it also reviews every due card
 * (rating good). All events share one stored time, so the daily review cap holds for the whole run.
 */
export function simulateHintHeavyPlayer(
  bundle: Bundle,
  options: { reviews?: boolean } = {},
): WorldResult[] {
  const rules: PointsRules = bundle;
  let events = recordWithPoints([], { type: 'game_started' }, rules);
  const results: WorldResult[] = [];
  const worlds = [...new Set(bundle.puzzles.map((p) => p.world))].sort((a, b) => a - b);
  for (const world of worlds) {
    const r: WorldResult = { world, puzzles: 0, balance: 0, lowest: Infinity, refused: [] };
    const track = () => {
      const b = deriveProgress(events, rules).balance;
      r.lowest = Math.min(r.lowest, b);
      return b;
    };
    for (const p of bundle.puzzles.filter((x) => x.world === world)) {
      r.puzzles++;
      const units: { section?: string; hints: number; costs: number[] }[] = p.sections
        ? p.sections.map((s) => ({
            section: s.id,
            hints: s.hints.length,
            costs: s.hints.map((h) => h.cost),
          }))
        : [{ hints: p.hints.length, costs: p.hints.map((h) => h.cost) }];
      for (const u of units) {
        const where = { puzzle: p.id, ...(u.section !== undefined ? { section: u.section } : {}) };
        const attempt = (status: 'pass' | 'fail'): EventPayload => ({
          type: 'attempt',
          ...where,
          content_version: bundle.content_version,
          status,
          stars: status === 'pass' ? 1 : 0,
          gate_count: null,
          depth: null,
          netlist: EMPTY_NETLIST,
        });
        // Each hint, then a failed run (the hint guard asks for one before the next paid hint).
        for (let h = 0; h < u.hints; h++) {
          const before = events.length;
          events = recordWithPoints(
            events,
            { type: 'hint_opened', ...where, hint: h, cost: u.costs[h]! },
            rules,
          );
          const seq = before + 1;
          if (deriveProgress(events, rules).rejected.includes(seq))
            r.refused.push(`${p.id}${u.section ? '#' + u.section : ''} hint ${h + 1}`);
          track();
          events = recordWithPoints(events, attempt('fail'), rules);
        }
        for (let f = u.hints; f < 3; f++) events = recordWithPoints(events, attempt('fail'), rules);
        events = recordWithPoints(events, attempt('pass'), rules);
        track();
      }
      if (p.mastery_check) {
        const right = p.mastery_check.map((q) =>
          q.choices.findIndex(
            (_, i) => answerHash(bundle.solution_salt, p.id, q.id, i) === q.answer_hash,
          ),
        );
        const wrong = right.map((a) => (a === 0 ? 1 : 0));
        for (const answers of [wrong, right])
          events = recordWithPoints(
            events,
            { type: 'mastery_answered', puzzle: p.id, answers },
            rules,
          );
        track();
      }
      if (options.reviews) {
        for (const c of dueCards(deriveProgress(events, rules).cards, 'sim'))
          events = recordWithPoints(
            events,
            { type: 'card_reviewed', card: c.card, rating: 3 },
            rules,
          );
        track();
      }
    }
    r.balance = track();
    results.push(r);
  }
  return results;
}
