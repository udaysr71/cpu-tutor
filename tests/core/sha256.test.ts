import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng.ts';
import { sha256 } from '../../src/core/sha256.ts';

describe('sha256', () => {
  it('matches the standard test vectors', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it("matches Node's crypto for 200 seeded strings of many lengths, with non-ASCII text", () => {
    const rng = createRng(77);
    for (let i = 0; i < 200; i++) {
      const s = Array.from({ length: rng.int(0, 200) }, () =>
        String.fromCodePoint(rng.int(0, 3) === 0 ? rng.int(0x80, 0x2fff) : rng.int(32, 126)),
      ).join('');
      expect(sha256(s)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });
});
