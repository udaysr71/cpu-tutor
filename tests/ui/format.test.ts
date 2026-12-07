import { describe, expect, it } from 'vitest';
import { formatRow, formatValue, parseValue } from '../../src/ui/workbench/format.ts';

describe('number formats', () => {
  it('shows a bus in each format; 1-bit values stay 0 or 1', () => {
    expect(formatValue(250, 8)).toBe('0xFA');
    expect(formatValue(250, 8, 'bin')).toBe('0b11111010');
    expect(formatValue(250, 8, 'unsigned')).toBe('250');
    expect(formatValue(250, 8, 'signed')).toBe('-6');
    expect(formatValue(5, 4, 'signed')).toBe('5');
    expect(formatValue(1, 1, 'signed')).toBe('1');
    expect(formatValue(undefined, 8)).toBe('?');
    expect(formatRow({ A: 250, S: 1 }, { A: 8, S: 1 }, 'signed')).toBe('A=-6 S=1');
  });

  it('reads typed values: decimal, hex, binary and negative decimal', () => {
    expect(parseValue('250', 8)).toBe(250);
    expect(parseValue('0xfa', 8)).toBe(250);
    expect(parseValue('0b1111_1010', 8)).toBe(250);
    expect(parseValue('-6', 8)).toBe(250);
    expect(parseValue('−128', 8)).toBe(128);
    expect(parseValue('-129', 8)).toBeNull();
    expect(parseValue('256', 8)).toBeNull();
    expect(parseValue('ten', 8)).toBeNull();
  });
});
