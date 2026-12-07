import { describe, expect, it } from 'vitest';
import { createRng, hashString } from '../../src/core/rng.ts';

describe('seeded generator', () => {
  it('gives the same sequence for the same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 100 }, () => a.nextU32());
    const seqB = Array.from({ length: 100 }, () => b.nextU32());
    expect(seqA).toEqual(seqB);
  });

  it('matches the canonical mulberry32 output for seed 1', () => {
    const r = createRng(1);
    expect([r.nextU32(), r.nextU32(), r.nextU32()]).toEqual([2693262067, 11749833, 2265367787]);
  });

  it('gives different sequences for different seeds', () => {
    expect(createRng(1).nextU32()).not.toBe(createRng(2).nextU32());
  });

  it('keeps int() inside the range, ends included', () => {
    const r = createRng(9);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = r.int(-3, 3);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThanOrEqual(3);
      seen.add(v);
    }
    expect(seen.size).toBe(7);
  });

  it('keeps next() in [0, 1)', () => {
    const r = createRng(5);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('rejects bad input', () => {
    expect(() => createRng(1.5)).toThrow(RangeError);
    expect(() => createRng(1).int(3, 2)).toThrow(RangeError);
  });

  it('hashes strings to stable seeds (FNV-1a)', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
    expect(hashString('L01-nor-min')).toBe(hashString('L01-nor-min'));
  });
});
