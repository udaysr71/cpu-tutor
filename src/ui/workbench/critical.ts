/**
 * Maps the engine's critical path (src/engine/criticalPath.ts) onto the canvas document: the
 * parts and wires that the slowest path goes through. A pure function, tested in Node.
 */
import type { CriticalPath } from '../../engine/index.ts';
import type { Doc } from './doc.ts';

export interface CriticalMarks {
  nodes: Set<string>;
  edges: Set<string>;
}

/** The doc part of a gate path: its first segment, without a bit index ("or1/n2[0]" → "or1"). */
export const partOfGate = (gate: string) => gate.split('/')[0]!.replace(/\[\d+\]$/, '');

export function criticalMarks(doc: Doc, path: CriticalPath): CriticalMarks {
  const pin = (kind: 'IN' | 'OUT', name: string | null) =>
    name === null
      ? undefined
      : doc.nodes.find((n) => n.data.kind === kind && (n.data.label ?? n.id) === name)?.id;
  const seq: string[] = [];
  const push = (id: string | undefined) => {
    if (id !== undefined && seq.at(-1) !== id) seq.push(id);
  };
  push(pin('IN', path.input));
  for (const g of path.gates) push(partOfGate(g));
  push(pin('OUT', path.output));

  const kindOf = new Map(doc.nodes.map((n) => [n.id, n.data.kind]));
  const nodes = new Set(seq.filter((id) => kindOf.has(id)));
  const edges = new Set<string>();
  const step = new Map<string, string>();
  for (let i = 0; i + 1 < seq.length; i++) step.set(seq[i]!, seq[i + 1]!);
  for (const e of doc.edges) {
    const next = step.get(e.source);
    if (next === undefined) continue;
    if (e.target === next) edges.add(e.id);
    else {
      // A split or merge between two path parts: mark both of its wires.
      const kind = kindOf.get(e.target);
      if (kind !== 'SPLIT' && kind !== 'MERGE') continue;
      const out = doc.edges.find((f) => f.source === e.target && f.target === next);
      if (out) {
        edges.add(e.id);
        edges.add(out.id);
        nodes.add(e.target);
      }
    }
  }
  return { nodes, edges };
}
