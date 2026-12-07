import { describe, expect, it } from 'vitest';
import {
  gradeWorksheet,
  normalizeAnswer,
  publicMistake,
  publicWorksheet,
  type Worksheet,
} from '../../src/engine/index.ts';

const sheet: Worksheet = {
  fields: [
    { id: 'addr', label: 'Address', kind: 'number', base: 16, answer: 0x0d },
    { id: 'size', label: 'Bytes', kind: 'number', answer: 17 },
    {
      id: 'line',
      label: 'Instruction',
      kind: 'text',
      answer: 'LD R1, [R2]',
      accept: ['LD R1,[R2]'],
    },
  ],
};

describe('worksheets', () => {
  it('normalizes numbers by value and text by case and spaces', () => {
    const hex = { kind: 'number' as const, base: 16 as const };
    expect(['0D', '0x0d', 'd', '13'].map((x) => normalizeAnswer(hex, x))).toEqual([
      '13',
      '13',
      '13',
      '19',
    ]);
    expect(normalizeAnswer({ kind: 'number' }, '0b101')).toBe('5');
    expect(normalizeAnswer({ kind: 'number' }, 'x')).toBeNull();
    expect(normalizeAnswer({ kind: 'text' }, '  ld  r1 ,[ r2 ] ')).toBe('LD R1, [R2]');
  });

  it('grades each field against a hash, and names a known wrong value', () => {
    const pub = publicWorksheet('salt', 'L99-x', sheet);
    expect(JSON.stringify(pub)).not.toContain('LD R1');
    const mistakes = [
      {
        match: {
          field_equals: publicMistake('salt', 'L99-x', sheet, { field: 'size', value: 11 }),
        },
        hint: 'Bytes, not instructions.',
        error_type: 'counted-instructions',
      },
    ];
    const ok = gradeWorksheet(
      pub,
      { addr: '0D', size: '17', line: 'ld r1, [r2]' },
      'salt',
      'L99-x',
      mistakes,
    );
    expect(ok.status).toBe('pass');
    const bad = gradeWorksheet(pub, { addr: '0d', size: '11' }, 'salt', 'L99-x', mistakes);
    expect(bad.status).toBe('fail');
    expect(bad.results.map((r) => r.correct)).toEqual([true, false, false]);
    expect(bad.results[2]!.empty).toBe(true);
    expect(bad.misconceptions.map((m) => m.error_type)).toEqual(['counted-instructions']);
    // Another unit: the same answers do not match (the hash includes the unit).
    expect(
      gradeWorksheet(pub, { addr: '0D', size: '17', line: 'LD R1, [R2]' }, 'salt', 'L99-y').status,
    ).toBe('fail');
  });
});
