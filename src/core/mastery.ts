/**
 * The boss mastery check: 5 fixed questions, pass with 4 of 5.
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

/** The question as shipped in the bundle. */
export function publicQuestion(
  salt: string,
  puzzle: string,
  q: MasteryQuestion,
): PublicMasteryQuestion {
  const { answer, ...rest } = q;
  return { ...rest, answer_hash: answerHash(salt, puzzle, q.id, answer) };
}

export interface MasteryResult {
  correct: number;
  total: number;
  passed: boolean;
}

/**
 * Grades answers (one choice index per question, in question order). A missing or out-of-range
 * answer is wrong.
 */
export function gradeMastery(
  puzzle: Pick<PublicPuzzle, 'id' | 'mastery_check'>,
  salt: string,
  answers: readonly number[],
): MasteryResult {
  const qs = puzzle.mastery_check ?? [];
  let correct = 0;
  qs.forEach((q, i) => {
    const a = answers[i];
    if (a !== undefined && Number.isInteger(a) && a >= 0 && a < q.choices.length)
      if (answerHash(salt, puzzle.id, q.id, a) === q.answer_hash) correct++;
  });
  return { correct, total: qs.length, passed: qs.length > 0 && correct >= MASTERY_PASS };
}
