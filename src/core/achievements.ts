/**
 * Achievements: which ones the player has earned, and the event that earned
 * each. A pure function of the event log and the content, like stars (CLAUDE.md rule 3). Stored
 * times count only for the review-gap rule, as stored data; the current time is never read.
 */
import type { Achievement, AchievementRule, Bundle } from '../engine/index.ts';
import type { GameEvent } from './events.ts';
import { gradeMastery } from './mastery.ts';
import { migrateLog } from './migrate.ts';
import { deriveProgress, unitKey, type PointsRules } from './progress.ts';
import { streakReachedAt } from './streak.ts';

export interface EarnedAchievement {
  id: string;
  /** Seq of the event that earned it. */
  seq: number;
}

export type AchievementRules = PointsRules & Pick<Bundle, 'achievements'>;

const DAY_MS = 86_400_000;

/** Facts about the log that the rules read, collected in one pass. */
interface Facts {
  /** By unit key: seq of each passing attempt, with its metrics and whether help came before. */
  passes: Map<
    string,
    { seq: number; gates: number | null; depth: number | null; stars: number; helped: boolean }[]
  >;
  /** By boss id: seq of the mastery check that passed it. */
  bossPass: Map<string, number>;
  fixedNextRun: number | null;
  reviewGaps: { seq: number; days: number }[];
  rebuildPass: number | null;
  /** By error type: seq of the first run that showed it. */
  mistakes: Map<string, number>;
  /** The log in seq order, with renamed ids. */
  events: GameEvent[];
}

function collect(events: readonly GameEvent[], rules: AchievementRules): Facts {
  const rejected = new Set(deriveProgress(events, rules).rejected);
  const facts: Facts = {
    passes: new Map(),
    bossPass: new Map(),
    fixedNextRun: null,
    reviewGaps: [],
    rebuildPass: null,
    mistakes: new Map(),
    events: [],
  };
  const helped = new Set<string>();
  /** Units with the worked solution open: their stars are capped at 1, as in the game. */
  const assisted = new Set<string>();
  const lastStatus = new Map<string, string>();
  const rebuilding = new Set<string>();
  let lastReview: number | null = null;
  const sorted = migrateLog([...events], rules.renames).sort((a, b) => a.seq - b.seq);
  facts.events = sorted;
  for (const e of sorted) {
    if (rejected.has(e.seq)) continue;
    switch (e.type) {
      case 'hint_opened': {
        const p = rules.puzzles.find((x) => x.id === e.puzzle);
        const hints =
          e.section === undefined ? p?.hints : p?.sections?.find((s) => s.id === e.section)?.hints;
        if ((hints?.[e.hint]?.cost ?? 0) > 0) helped.add(unitKey(e.puzzle, e.section));
        break;
      }
      case 'solution_opened':
        helped.add(unitKey(e.puzzle, e.section));
        assisted.add(unitKey(e.puzzle, e.section));
        break;
      case 'rebuild_started':
        rebuilding.add(unitKey(e.puzzle, e.section));
        break;
      case 'attempt': {
        const key = unitKey(e.puzzle, e.section);
        for (const t of e.errors ?? []) if (!facts.mistakes.has(t)) facts.mistakes.set(t, e.seq);
        if (e.status === 'pass') {
          // A passed rebuild removes the assisted mark, as in the game: full stars again.
          if (rebuilding.has(key)) {
            facts.rebuildPass ??= e.seq;
            rebuilding.delete(key);
            assisted.delete(key);
          }
          const list = facts.passes.get(key) ?? [];
          list.push({
            seq: e.seq,
            gates: e.gate_count,
            depth: e.depth,
            stars: assisted.has(key) ? Math.min(1, e.stars) : e.stars,
            helped: helped.has(key),
          });
          facts.passes.set(key, list);
          if (lastStatus.get(key) === 'fail') facts.fixedNextRun ??= e.seq;
        }
        lastStatus.set(key, e.status);
        break;
      }
      case 'mastery_answered': {
        const boss = rules.puzzles.find((x) => x.id === e.puzzle);
        if (!boss || facts.bossPass.has(e.puzzle)) break;
        if (gradeMastery(boss, rules.solution_salt, e.answers).passed)
          facts.bossPass.set(e.puzzle, e.seq);
        break;
      }
      case 'card_reviewed': {
        const t = Date.parse(e.at);
        if (lastReview !== null)
          facts.reviewGaps.push({ seq: e.seq, days: (t - lastReview) / DAY_MS });
        lastReview = t;
        break;
      }
    }
  }
  return facts;
}

/** Seq of the first pass of a unit with no help before it, or null. */
function cleanPass(f: Facts, key: string): number | null {
  return f.passes.get(key)?.find((p) => !p.helped)?.seq ?? null;
}

/** Seq of the first 3-star pass of a unit (stars capped after help), or null. */
function threeStars(f: Facts, key: string): number | null {
  return f.passes.get(key)?.find((p) => p.stars >= 3)?.seq ?? null;
}

/** The seq when every unit gives a seq (the latest one), or null if one gives null. */
function all(seqs: (number | null)[]): number | null {
  if (seqs.some((s) => s === null)) return null;
  return seqs.length === 0 ? null : Math.max(...(seqs as number[]));
}

function earnedAt(rule: AchievementRule, f: Facts, rules: AchievementRules): number | null {
  const boss = (id: string) => rules.puzzles.find((p) => p.id === id);
  /** A boss counts as clean when its sections passed clean, at its mastery pass. */
  const bossClean = (id: string) => {
    const b = boss(id);
    const pass = f.bossPass.get(id);
    if (!b?.sections || pass === undefined) return null;
    const sections = all(b.sections.map((s) => cleanPass(f, unitKey(id, s.id))));
    return sections === null ? null : Math.max(sections, pass);
  };
  switch (rule.kind) {
    case 'pass': {
      const hit = f.passes
        .get(unitKey(rule.puzzle, rule.section))
        ?.find(
          (p) =>
            (rule.max_gates === undefined || (p.gates !== null && p.gates <= rule.max_gates)) &&
            (rule.max_depth === undefined || (p.depth !== null && p.depth <= rule.max_depth)) &&
            (rule.min_stars === undefined || p.stars >= rule.min_stars) &&
            (!rule.no_help || !p.helped),
        );
      return hit?.seq ?? null;
    }
    case 'boss_clean':
      return bossClean(rule.puzzle);
    case 'world_clean':
      return all(
        rules.puzzles
          .filter((p) => p.world === rule.world && p.sections)
          .map((p) => bossClean(p.id)),
      );
    case 'level_clean':
    case 'level_stars': {
      // Lessons have no stars and nothing to get wrong: level feats count the puzzles only.
      const ps = rules.puzzles.filter((p) => p.level === rule.level && p.type !== 'lesson');
      return all(
        ps.flatMap((p) => {
          if (rule.kind === 'level_clean')
            return [p.sections ? bossClean(p.id) : cleanPass(f, p.id)];
          return p.sections
            ? p.sections.map((s) => threeStars(f, unitKey(p.id, s.id)))
            : [threeStars(f, p.id)];
        }),
      );
    }
    case 'fixed_next_run':
      return f.fixedNextRun;
    case 'review_gap':
      return f.reviewGaps.find((g) => g.days >= rule.days)?.seq ?? null;
    case 'review_streak':
      return streakReachedAt(f.events, rules, rule.days);
    case 'rebuild':
      return f.rebuildPass;
    case 'skip_test': {
      // A boss passed while a puzzle of its level was not yet passed.
      const hits = [...f.bossPass].flatMap(([id, seq]) => {
        const level = boss(id)?.level;
        const early = rules.puzzles.some(
          (p) =>
            p.level === level &&
            !p.sections &&
            p.type !== 'lesson' &&
            !(f.passes.get(p.id) ?? []).some((x) => x.seq < seq),
        );
        return early ? [seq] : [];
      });
      return hits.length > 0 ? Math.min(...hits) : null;
    }
    case 'mistake':
      return f.mistakes.get(rule.error_type) ?? null;
    case 'mistakes': {
      const seqs = [...f.mistakes.values()].sort((a, b) => a - b);
      return seqs[rule.count - 1] ?? null;
    }
  }
}

/** The achievements earned by this log, in the order they were earned (ties: content order). */
export function earnedAchievements(
  events: readonly GameEvent[],
  rules: AchievementRules,
): EarnedAchievement[] {
  if (rules.achievements.length === 0) return [];
  const facts = collect(events, rules);
  return rules.achievements
    .flatMap((a: Achievement) => {
      const seq = earnedAt(a.rule, facts, rules);
      return seq === null ? [] : [{ id: a.id, seq }];
    })
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) => a.seq - b.seq || a.i - b.i)
    .map(({ id, seq }) => ({ id, seq }));
}
