/**
 * Review cards: the deck and its FSRS schedule.
 *
 * Deterministic (CLAUDE.md rule 3): ts-fsrs runs with fuzz off and fixed default parameters, and
 * every date comes from a stored event time. The same log always gives the same due dates.
 * The current time is only used by the app to pick which cards to show now.
 *
 * - A puzzle's cards join the deck when the puzzle first passes (a boss: its mastery check).
 * - A review of a card that is due at the stored time of the review earns +1 point, at most
 *   REVIEW_DAILY_CAP a day. The day is the UTC date of the stored time. Points follow evidence
 *   (learning review #20): under points rule 2 (events that say so) a drill card earns its point
 *   only when the pick is right, and self-rated cards earn at most SELF_RATED_DAILY_CAP a day.
 *   Older events keep the first rule, so old saves keep a clean ledger.
 * - A high-confidence error (rated Again with confidence 4 or 5) puts the card first in the due
 *   queue until a later review rates it Good or Easy.
 * - A card of a hard concept (content/review.yaml) is scheduled for a higher retention, so it
 *   comes back sooner.
 * - The queue interleaves: two cards of the same puzzle do not come one after the other when
 *   another card can go between (research: interleaved practice of look-alike topics).
 */
import { createEmptyCard, fsrs, generatorParameters, type Card as FsrsCard } from 'ts-fsrs';

export const REVIEW_DAILY_CAP = 20;
export const REVIEW_POINTS = 1;
/** Points rule 2: the most points a day from self-rated (not checked) reviews. */
export const SELF_RATED_DAILY_CAP = 10;
/** The points rule that new card reviews are recorded with. */
export const REVIEW_POINTS_RULE = 2;

/** Target retention of a normal card (the FSRS default) and of a card of a hard concept. */
export const RETENTION = 0.9;
export const HARD_RETENTION = 0.95;

/** Fixed schedulers: default parameters, no fuzz. */
const scheduler = fsrs(generatorParameters({ enable_fuzz: false, request_retention: RETENTION }));
const hardScheduler = fsrs(
  generatorParameters({ enable_fuzz: false, request_retention: HARD_RETENTION }),
);

/** The schedule of one card, as plain JSON. */
export interface CardSchedule {
  card: string;
  /** The puzzle whose pass added the card. */
  puzzle: string;
  /** ISO time the card joined the deck. */
  added: string;
  /** ISO time the card is next due. */
  due: string;
  reviews: number;
  lapses: number;
  /** FSRS state: 0 new, 1 learning, 2 review, 3 relearning. */
  state: number;
  stability: number;
  difficulty: number;
  /** The newest rating (0 before the first review) and its confidence (0 if not given). */
  lastRating: number;
  lastConfidence: number;
  /** A high-confidence error that a later Good or Easy has not cleared yet. */
  confidentError: boolean;
  /** A card of a hard concept: scheduled for HARD_RETENTION. */
  hard: boolean;
  /** Internal FSRS card, kept to schedule the next review exactly. */
  fsrs: FsrsCard;
}

/** A stored time as a Date. A time that does not parse counts as the epoch (old test logs). */
export function storedTime(at: string): Date {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}

/** The UTC day of a stored time, for the daily cap. */
export const reviewDay = (at: string): string => storedTime(at).toISOString().slice(0, 10);

export function newSchedule(card: string, puzzle: string, at: string, hard = false): CardSchedule {
  const c = createEmptyCard(storedTime(at));
  return toSchedule({ card, puzzle, added: storedTime(at).toISOString(), hard }, c, 0, 0, false);
}

/** Confidence at or above this, with an Again rating, is a high-confidence error. */
export const CONFIDENT = 4;

function toSchedule(
  base: Pick<CardSchedule, 'card' | 'puzzle' | 'added' | 'hard'>,
  c: FsrsCard,
  lastRating: number,
  lastConfidence: number,
  confidentError: boolean,
): CardSchedule {
  return {
    card: base.card,
    puzzle: base.puzzle,
    added: base.added,
    due: c.due.toISOString(),
    reviews: c.reps,
    lapses: c.lapses,
    state: c.state,
    stability: c.stability,
    difficulty: c.difficulty,
    lastRating,
    lastConfidence,
    confidentError,
    hard: base.hard,
    fsrs: c,
  };
}

/** True if the card is due at the given time. */
export const isDue = (s: CardSchedule, at: string): boolean =>
  s.due <= storedTime(at).toISOString();

/** The schedule after one review at the stored time `at`. */
export function reviewed(
  s: CardSchedule,
  rating: 1 | 2 | 3 | 4,
  at: string,
  confidence?: number,
): CardSchedule {
  const next = (s.hard ? hardScheduler : scheduler).next(s.fsrs, storedTime(at), rating).card;
  const confidentError =
    rating === 1 && (confidence ?? 0) >= CONFIDENT ? true : rating >= 3 ? false : s.confidentError;
  return toSchedule(s, next, rating, confidence ?? 0, confidentError);
}

/**
 * Cards due at `now` (an ISO time), in the order to show them. Tiers: high-confidence errors,
 * then cards of the `weak` puzzles (puzzles that teach a weak concept), then the rest; in a tier,
 * the most overdue first, then by id. Then the queue interleaves: the next card is the first one
 * of the same tier whose puzzle is not the puzzle of the card before it, if there is one.
 */
export function dueCards(
  cards: Record<string, CardSchedule>,
  now: string,
  weak: ReadonlySet<string> = new Set(),
): CardSchedule[] {
  const tier = (s: CardSchedule) => (s.confidentError ? 0 : weak.has(s.puzzle) ? 1 : 2);
  const sorted = Object.values(cards)
    .filter((s) => isDue(s, now))
    .sort((a, b) =>
      tier(a) !== tier(b)
        ? tier(a) - tier(b)
        : a.due === b.due
          ? a.card < b.card
            ? -1
            : 1
          : a.due < b.due
            ? -1
            : 1,
    );
  const out: CardSchedule[] = [];
  while (sorted.length > 0) {
    const prev = out[out.length - 1];
    const first = sorted[0]!;
    let i = 0;
    if (prev && first.puzzle === prev.puzzle) {
      const j = sorted.findIndex((s) => tier(s) === tier(first) && s.puzzle !== prev.puzzle);
      if (j > 0) i = j;
    }
    out.push(sorted.splice(i, 1)[0]!);
  }
  return out;
}
