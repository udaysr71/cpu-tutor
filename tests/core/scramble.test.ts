import { describe, expect, it } from 'vitest';
import { scramble, solutionKey, unscramble } from '../../src/core/scramble.ts';

describe('solution scrambling', () => {
  const text = JSON.stringify({ steps: ['Build OR.', 'Add NOT → done ✓'] });
  const key = solutionKey('L01-nor-min', 'salt');

  it('round-trips, including non-ASCII text', () => {
    expect(unscramble(scramble(text, key), key)).toBe(text);
  });

  it('is deterministic', () => {
    expect(scramble(text, key)).toBe(scramble(text, key));
  });

  it('hides the text and depends on the key', () => {
    const data = scramble(text, key);
    expect(data).not.toContain('Build');
    expect(atob(data)).not.toContain('Build');
    expect(scramble(text, solutionKey('L01-nor-min', 'other'))).not.toBe(data);
    expect(() => unscramble(data, solutionKey('L01-other', 'salt'))).toThrow();
  });
});
