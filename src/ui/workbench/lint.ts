/**
 * Lint issues in the editor: the text for each check (STE-80) and the canvas parts it marks.
 * The checks themselves are in the engine (src/engine/lint.ts).
 */
import type { LintCode, LintIssue } from '../../engine/index.ts';
import type { Doc } from './doc.ts';

export const LINT_TEXT: Record<LintCode, { title: string; hint: string }> = {
  'combinational-loop': {
    title: 'Loop',
    hint: 'A gate output goes back to its own input. Without a clock, a loop has no stable value. Remove one wire of the loop.',
  },
  'multiple-drivers': {
    title: 'Two drivers',
    hint: 'Two wires drive one pin. Keep one of them.',
  },
  'unconnected-input': {
    title: 'Floating input',
    hint: 'A part input has no wire, so it reads 0. Connect it, or the result can be wrong.',
  },
  'unconnected-output': {
    title: 'Output with no wire',
    hint: 'Connect a part to this output. Until then, it shows 0.',
  },
  'unused-part': {
    title: 'Unused part',
    hint: 'Nothing uses the output of this part, but it counts in the gate count. Connect it or delete it.',
  },
  'unused-input': {
    title: 'Unused input',
    hint: 'No wire comes from this input, so the outputs do not change with it. Make sure that is correct.',
  },
};

/** The doc parts of an issue: part ids as they are; pin names to their IN or OUT part. */
export function lintParts(doc: Doc, issue: LintIssue): string[] {
  const ids = new Set(doc.nodes.map((n) => n.id));
  const out = new Set<string>();
  for (const r of issue.refs) {
    if (ids.has(r)) out.add(r);
    else {
      const pin = doc.nodes.find(
        (n) => (n.data.kind === 'IN' || n.data.kind === 'OUT') && n.data.label === r,
      );
      if (pin) out.add(pin.id);
    }
  }
  return [...out];
}
