/**
 * The boss mastery check: 5 questions, pass with 4 of 5. A question may have variants (the same
 * concept with other numbers or another case); attempt n shows variant n mod (1 + variants), and
 * the submission records which variant it answered, so grading stays a pure function of the log.
 * The bundle stores a hash of each right answer, not the answer itself.
 */
import type { MasteryQuestion, PublicMasteryQuestion, PublicPuzzle } from '../engine/index.ts';
import { sha256 } from './sha256.ts';

/** Right answers needed to pass. */
export const MASTERY_PASS = 4;

/** Hash of one choice of one question. The same inputs always give the same hash. */
export function answerHash(salt: string, puzzle: string, question: string, choice: number): string {
  return sha256(`mastery|${salt}|${puzzle}|${question}|${choice}`).slice(0, 32);
}

/** The hash key of a variant: the question id for the base case, "id~n" for variant n. */
export const variantKey = (id: string, variant: number) =>
  variant === 0 ? id : `${id}~${variant}`;

/** The question as shipped in the bundle. */
export function publicQuestion(
  salt: string,
  puzzle: string,
  q: MasteryQuestion,
): PublicMasteryQuestion {
  const { answer, variants, was, ...rest } = q;
  return {
    ...rest,
    answer_hash: answerHash(salt, puzzle, q.id, answer),
    ...(was && was.length > 0
      ? { was_hashes: was.map((c) => answerHash(salt, puzzle, `${q.id}~was`, c)) }
      : {}),
    ...(variants && variants.length > 0
      ? {
          variants: variants.map((v, i) => ({
            question: v.question,
            choices: v.choices,
            answer_hash: answerHash(salt, puzzle, variantKey(q.id, i + 1), v.answer),
          })),
        }
      : {}),
  };
}

/** How many cases a question has (the base case and its variants). */
export const caseCount = (q: PublicMasteryQuestion) => 1 + (q.variants?.length ?? 0);

/** The variant to show on attempt `attempt` (0 = the first attempt). */
export const variantFor = (q: PublicMasteryQuestion, attempt: number) => attempt % caseCount(q);

/** The text, choices and answer hash of one case of a question. An unknown case is the base. */
export function caseOf(
  q: PublicMasteryQuestion,
  variant: number,
): { question: string; choices: string[]; answer_hash: string; key: string } {
  const v = variant > 0 ? q.variants?.[variant - 1] : undefined;
  return v
    ? { ...v, key: variantKey(q.id, variant) }
    : { question: q.question, choices: q.choices, answer_hash: q.answer_hash, key: q.id };
}

/** True if `choice` is the right answer to case `variant` of question `q`. */
export function isRight(
  salt: string,
  puzzle: string,
  q: PublicMasteryQuestion,
  variant: number,
  choice: number | undefined,
): boolean {
  const c = caseOf(q, variant);
  return (
    choice !== undefined &&
    Number.isInteger(choice) &&
    choice >= 0 &&
    choice < c.choices.length &&
    answerHash(salt, puzzle, c.key, choice) === c.answer_hash
  );
}

export interface MasteryResult {
  correct: number;
  total: number;
  passed: boolean;
}

/**
 * True if answer `choice` to question `q` is right, for a submission that recorded `variants`
 * (the cases shown) or, for a save from before variants (`variants` undefined), the base case
 * or an earlier wording of it (`was`).
 */
export function answeredRight(
  salt: string,
  puzzle: string,
  q: PublicMasteryQuestion,
  variants: readonly number[] | undefined,
  i: number,
  choice: number | undefined,
): boolean {
  if (isRight(salt, puzzle, q, variants?.[i] ?? 0, choice)) return true;
  return (
    variants === undefined &&
    choice !== undefined &&
    (q.was_hashes ?? []).includes(answerHash(salt, puzzle, `${q.id}~was`, choice))
  );
}

/**
 * Grades answers (one choice index per question, in question order). `variants` says which case
 * of each question was shown; undefined means a save from before variants (see answeredRight).
 * A missing or out-of-range answer is wrong.
 */
export function gradeMastery(
  puzzle: Pick<PublicPuzzle, 'id' | 'mastery_check'>,
  salt: string,
  answers: readonly number[],
  variants?: readonly number[],
): MasteryResult {
  const qs = puzzle.mastery_check ?? [];
  let correct = 0;
  qs.forEach((q, i) => {
    if (answeredRight(salt, puzzle.id, q, variants, i, answers[i])) correct++;
  });
  return { correct, total: qs.length, passed: qs.length > 0 && correct >= MASTERY_PASS };
}
