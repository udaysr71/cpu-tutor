/**
 * Lint checks for the editor: mistakes that the player
 * should see while building, each with the top-level parts or pins it is about. Lint never
 * grades; grade() stays the only judge of a circuit.
 */
import type { Netlist, NetlistError } from './netlist.ts';

export type LintCode =
  | 'combinational-loop'
  | 'multiple-drivers'
  | 'unconnected-input'
  | 'unconnected-output'
  | 'unused-part'
  | 'unused-input';

/** The order the editor lists them in: most harmful first. */
export const LINT_CODES: readonly LintCode[] = [
  'combinational-loop',
  'multiple-drivers',
  'unconnected-input',
  'unconnected-output',
  'unused-part',
  'unused-input',
];

export interface LintIssue {
  code: LintCode;
  /** Top-level part ids and circuit pin names, sorted, without repeats. */
  refs: string[];
}

/**
 * The top-level part or pin of a reference: "n1.a" → "n1", "or1/n2[0]" → "or1", "A" → "A".
 * A bit index on a pin name is removed ("A[3]" → "A").
 */
export function topRef(ref: string): string {
  return ref.split(/[./]/)[0]!.replace(/\[\d+\]$/, '');
}

/**
 * Lint issues of a top-level netlist, one per code, in LINT_CODES order. `problems` are the
 * errors and warnings that compile() gave for it (compile finds the loops and the free pins).
 */
export function lintNetlist(netlist: Netlist, problems: readonly NetlistError[]): LintIssue[] {
  const refs = new Map<LintCode, Set<string>>();
  const add = (code: LintCode, r: string) => {
    let s = refs.get(code);
    if (!s) refs.set(code, (s = new Set()));
    s.add(topRef(r));
  };
  for (const p of problems) {
    if (p.circuit !== netlist.name && p.code !== 'combinational-loop') continue;
    if (!(LINT_CODES as readonly string[]).includes(p.code)) continue;
    // A two-driver error names the pin first, then its drivers: mark the pin's part.
    const rs = p.code === 'multiple-drivers' ? p.refs.slice(0, 1) : p.refs;
    for (const r of rs) add(p.code as LintCode, r);
  }
  const driven = new Set(netlist.wires.map((w) => topRef(w.from)));
  for (const part of netlist.parts) if (!driven.has(part.id)) add('unused-part', part.id);
  for (const pin of netlist.inputs) if (!driven.has(pin.name)) add('unused-input', pin.name);
  return LINT_CODES.flatMap((code) => {
    const s = refs.get(code);
    return s ? [{ code, refs: [...s].sort() }] : [];
  });
}
