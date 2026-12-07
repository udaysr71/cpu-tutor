/**
 * Documents made from content: the start circuit of a worked or faded puzzle, laid out in
 * columns by depth, and the canvas of a staged boss section, carried over from an earlier
 * section. Pure functions only.
 */
import type { Netlist, PinDef, PuzzlePins } from '../../engine/index.ts';
import {
  connect,
  nextId,
  pinsOf,
  puzzleDoc,
  type Doc,
  type DocNode,
  type PartData,
} from './doc.ts';
import { partRect, partWidth } from './layout.ts';

/** Space between columns and between parts in a column (world units). */
const COL_GAP = 80;
const ROW_GAP = 40;
/** Most parts in one column; a deeper column is split into even columns side by side. */
const MAX_ROWS = 4;

function partData(p: Netlist['parts'][number], netlist: Netlist): PartData {
  switch (p.type) {
    case 'NAND':
      return { kind: 'NAND', width: p.width ?? 1 };
    case 'CONST':
      return { kind: 'CONST', width: p.width ?? 1, value: p.value };
    case 'SPLIT':
    case 'MERGE':
      return { kind: p.type, width: p.width };
    case 'CHIP': {
      const def = netlist.chips?.[p.chip];
      const pins = (x: PinDef[] | undefined) => structuredClone(x ?? []);
      return {
        kind: 'CHIP',
        width: 1,
        chip: p.chip,
        chipPins: { inputs: pins(def?.inputs), outputs: pins(def?.outputs) },
      };
    }
  }
}

/**
 * The start canvas for a netlist: the puzzle pins (locked) on the left and right, and the
 * netlist's parts in columns. A part's column is one more than the deepest part that drives
 * it; a part with no driver is in the first column. Wires that do not fit are left out.
 */
export function netlistDoc(netlist: Netlist, pins: PuzzlePins): Doc {
  const fresh = puzzleDoc(pins);
  const pinNode = new Map(fresh.nodes.map((n) => [n.data.label!, n]));
  const used = new Set(fresh.nodes.map((n) => n.id));
  const idOf = new Map<string, string>();
  const parts: DocNode[] = netlist.parts.map((p) => {
    const id = used.has(p.id) ? nextId(used, 'p') : p.id;
    used.add(id);
    idOf.set(p.id, id);
    return { id, type: 'part', position: { x: 0, y: 0 }, data: partData(p, netlist) };
  });

  // Columns by depth. Each pass can only raise a column; a loop stops at the cap.
  const col = new Map(parts.map((n) => [n.id, 1]));
  const partOf = (endpoint: string) => {
    const dot = endpoint.indexOf('.');
    return dot < 0 ? null : (idOf.get(endpoint.slice(0, dot)) ?? null);
  };
  for (let pass = 0; pass < parts.length; pass++) {
    let changed = false;
    for (const w of netlist.wires) {
      const from = partOf(w.from);
      const to = partOf(w.to);
      if (!from || !to) continue;
      const want = Math.min(col.get(from)! + 1, parts.length);
      if (want > col.get(to)!) {
        col.set(to, want);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const byDepth: DocNode[][] = [];
  for (const n of parts) (byDepth[col.get(n.id)! - 1] ??= []).push(n);
  const columns: DocNode[][] = [];
  for (const c of byDepth.filter(Boolean)) {
    const size = Math.ceil(c.length / Math.ceil(c.length / MAX_ROWS));
    for (let i = 0; i < c.length; i += size) columns.push(c.slice(i, i + size));
  }

  const inputs = fresh.nodes.filter((n) => n.data.kind === 'IN');
  const outputs = fresh.nodes.filter((n) => n.data.kind === 'OUT');
  const stack = (nodes: DocNode[], x: number) => {
    let y = 40;
    for (const n of nodes) {
      n.position = { x, y };
      y += partRect(n).h + ROW_GAP;
    }
  };
  let x = 0;
  stack(inputs, x);
  x += Math.max(120, ...inputs.map(partWidth)) + COL_GAP;
  for (const c of columns) {
    stack(c, x);
    x += Math.max(...c.map(partWidth)) + COL_GAP;
  }
  stack(outputs, x);

  let doc: Doc = { nodes: [...inputs, ...parts, ...outputs], edges: [] };
  const end = (endpoint: string) => {
    const dot = endpoint.indexOf('.');
    if (dot < 0) {
      const n = pinNode.get(endpoint);
      if (!n) return null;
      return { node: n.id, handle: n.data.kind === 'IN' ? 'out' : 'in' };
    }
    const id = idOf.get(endpoint.slice(0, dot));
    return id ? { node: id, handle: endpoint.slice(dot + 1) } : null;
  };
  for (const w of netlist.wires) {
    const s = end(w.from);
    const t = end(w.to);
    if (!s || !t) continue;
    doc = connect(doc, {
      source: s.node,
      sourceHandle: s.handle,
      target: t.node,
      targetHandle: t.handle,
    });
  }
  return doc;
}

/**
 * A staged boss section's canvas from the player's circuit of an earlier section: the parts and
 * wires stay; pins the section has are kept (and locked), new pins are added at the left or
 * right edge, and pins the section does not have are removed with their wires.
 */
export function carryDoc(previous: Doc, pins: PuzzlePins): Doc {
  const fresh = puzzleDoc(pins);
  const key = (n: DocNode) => `${n.data.kind}:${n.data.label ?? ''}:${n.data.width}`;
  const want = new Map(fresh.nodes.map((n) => [key(n), n]));
  const isPin = (n: DocNode) => n.data.kind === 'IN' || n.data.kind === 'OUT';
  const kept = previous.nodes.filter((n) => !isPin(n) || want.has(key(n)));
  const keptIds = new Set(kept.map((n) => n.id));
  const have = new Set(kept.filter(isPin).map(key));
  const xs = previous.nodes.map((n) => n.position.x);
  const left = Math.min(0, ...xs);
  const right = Math.max(400, ...previous.nodes.map((n) => n.position.x + partWidth(n)));
  const bottom = (kind: 'IN' | 'OUT') =>
    Math.max(
      0,
      ...kept.filter((n) => n.data.kind === kind).map((n) => partRect(n).y + partRect(n).h),
    );
  const ids = new Set(previous.nodes.map((n) => n.id));
  const added: DocNode[] = [];
  const nextY = { IN: bottom('IN') + ROW_GAP, OUT: bottom('OUT') + ROW_GAP };
  for (const n of fresh.nodes) {
    if (have.has(key(n))) continue;
    const kind = n.data.kind as 'IN' | 'OUT';
    const id = nextId(ids, kind === 'IN' ? 'in' : 'out');
    ids.add(id);
    added.push({
      ...n,
      id,
      position: { x: kind === 'IN' ? left : right + COL_GAP, y: nextY[kind] },
    });
    nextY[kind] += partRect(n).h + ROW_GAP;
  }
  return {
    nodes: [
      ...kept.map((n) => (isPin(n) ? { ...n, data: { ...n.data, locked: true } } : n)),
      ...added,
    ],
    edges: previous.edges.filter((e) => keptIds.has(e.source) && keptIds.has(e.target)),
  };
}

/**
 * "Wire all" (Shift+W): from the left part to the right part, connect each output that has no
 * wire yet to the next free input of the same width, in pin order. A part with one output feeds
 * every free input of a merger (fan-out, for example a SUB pin to all 8 merger inputs).
 */
export function wireAll(doc: Doc, a: string, b: string): Doc {
  const [left, right] = [a, b]
    .map((id) => doc.nodes.find((n) => n.id === id))
    .filter((n): n is DocNode => n !== undefined)
    .sort((x, y) => x.position.x - y.position.x || (x.id < y.id ? -1 : 1));
  if (!left || !right || left === right) return doc;
  const outs = pinsOf(left.data).outputs;
  const fanOut = outs.length === 1 && right.data.kind === 'MERGE';
  const wired = new Set(doc.edges.filter((e) => e.source === left.id).map((e) => e.sourceHandle));
  let next = doc;
  for (const out of outs) {
    if (!fanOut && wired.has(out.id)) continue;
    const taken = new Set(
      next.edges.filter((e) => e.target === right.id).map((e) => e.targetHandle),
    );
    const free = pinsOf(right.data).inputs.filter((p) => !taken.has(p.id) && p.width === out.width);
    for (const inp of fanOut ? free : free.slice(0, 1))
      next = connect(next, {
        source: left.id,
        sourceHandle: out.id,
        target: right.id,
        targetHandle: inp.id,
      });
  }
  return next;
}
