import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/core/events.ts';
import { firstTryStreak } from '../../src/core/adapt.ts';

let seq = 0;
const run = (puzzle: string, status: 'pass' | 'fail') =>
  ({ type: 'attempt', puzzle, status, seq: ++seq, at: 't' }) as unknown as GameEvent;

describe('adaptivity', () => {
  it('counts first-try passes in a row; a fail before a pass starts again', () => {
    expect(firstTryStreak([run('a', 'pass'), run('b', 'pass'), run('c', 'pass')])).toBe(3);
    expect(
      firstTryStreak([run('a', 'pass'), run('b', 'fail'), run('b', 'pass'), run('c', 'pass')]),
    ).toBe(1);
    // A replay of a passed puzzle changes nothing.
    expect(firstTryStreak([run('a', 'pass'), run('a', 'fail'), run('b', 'pass')])).toBe(2);
  });
});
