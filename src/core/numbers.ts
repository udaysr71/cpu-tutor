/**
 * Number formats (backlog item 19): 1-bit values as 0 or 1; buses in the chosen number format.
 * One toggle in the workbench panel sets the format for the canvas, the panel and the test
 * report. Drill cards use the same functions (src/core/drill.ts).
 */
export type NumberFormat = 'hex' | 'bin' | 'unsigned' | 'signed';

export const NUMBER_FORMATS: readonly { id: NumberFormat; label: string; title: string }[] = [
  { id: 'hex', label: 'Hex', title: 'Hexadecimal, for example 0xFA' },
  { id: 'bin', label: 'Bin', title: 'Binary, for example 0b11111010' },
  { id: 'unsigned', label: 'Unsigned', title: 'Unsigned decimal, for example 250' },
  { id: 'signed', label: 'Signed', title: "Two's complement decimal, for example −6" },
];

export function formatValue(
  value: number | undefined,
  width: number,
  format: NumberFormat = 'hex',
): string {
  if (value === undefined) return '?';
  if (width === 1) return String(value);
  switch (format) {
    case 'hex':
      return `0x${value
        .toString(16)
        .toUpperCase()
        .padStart(Math.ceil(width / 4), '0')}`;
    case 'bin':
      return `0b${value.toString(2).padStart(width, '0')}`;
    case 'unsigned':
      return String(value);
    case 'signed':
      return String(value >= 2 ** (width - 1) ? value - 2 ** width : value);
  }
}

/** Pin values as "A=0xFA B=1", each in the format for its width. */
export function formatRow(
  values: Record<string, number>,
  widths: Record<string, number>,
  format: NumberFormat,
  sep = '=',
): string {
  return Object.entries(values)
    .map(([k, x]) => `${k}${sep}${formatValue(x, widths[k] ?? 1, format)}`)
    .join(' ');
}

/**
 * A typed bus value: decimal, 0x hex, 0b binary, or a negative decimal (two's complement).
 * Null if it does not fit the width.
 */
export function parseValue(text: string, width: number): number | null {
  const t = text.trim().replace(/_/g, '').replace(/^−/, '-');
  let v: number;
  if (/^0x[0-9a-f]+$/i.test(t)) v = parseInt(t.slice(2), 16);
  else if (/^0b[01]+$/i.test(t)) v = parseInt(t.slice(2), 2);
  else if (/^-?\d+$/.test(t)) v = Number(t);
  else return null;
  if (v < 0) {
    if (v < -(2 ** (width - 1))) return null;
    v += 2 ** width;
  }
  return Number.isSafeInteger(v) && v < 2 ** width ? v : null;
}
