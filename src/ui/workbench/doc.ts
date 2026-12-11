/**
 * The workbench document: parts on the canvas and the wires between their pins.
 * Pure functions only (no React, no store), so every edit is testable.
 *
 * Nodes and edges keep the shape React Flow used (id, position, data; source/target handles).
 * toNetlist() turns a document into the engine's netlist format.
 */
import type {
  CircuitDef,
  GradeSpec,
  Netlist,
  Part,
  PinDef,
  PuzzlePins,
} from '../../engine/index.ts';
import { usedChips } from '../../core/chips.ts';
import { IDENT_PATTERN } from '../../engine/index.ts';

export type PartKind = 'IN' | 'OUT' | 'NAND' | 'CONST' | 'SPLIT' | 'MERGE' | 'CHIP';

export interface PartData extends Record<string, unknown> {
  kind: PartKind;
  width: number;
  /** IN and OUT: the circuit pin name. */
  label?: string;
  /** CONST: its value. */
  value?: number;
  /** CHIP: the chip name and its pins (from the parts bin when it was placed). */
  chip?: string;
  chipPins?: { inputs: PinDef[]; outputs: PinDef[] };
  /** Puzzle pins: the player cannot delete or rename them. */
  locked?: boolean;
}

/**
 * True if the bin offers this built-in part. In a puzzle the pins are given, so Input and
 * Output are not offered, and other parts only when the puzzle allows them.
 */
export function binOffers(kind: PartKind, allowed: string[] | null, puzzle: boolean): boolean {
  if (kind === 'IN' || kind === 'OUT') return !puzzle;
  return allowed === null || allowed.includes(kind);
}

/**
 * True if the parts bin offers this part: a built-in part by binOffers, a chip when the bin has
 * a chip of that name with the same pins.
 */
export function offersPart(
  n: DocNode,
  allowed: string[] | null,
  puzzle: boolean,
  chips: readonly ChipSpec[],
): boolean {
  if (n.data.kind !== 'CHIP') return binOffers(n.data.kind, allowed, puzzle);
  const c = chips.find((x) => x.name === n.data.chip);
  const pins = n.data.chipPins;
  return (
    c !== undefined &&
    pins !== undefined &&
    JSON.stringify([c.inputs, c.outputs]) === JSON.stringify([pins.inputs, pins.outputs])
  );
}

/** What the parts bin needs to know about a chip. */
export interface ChipSpec {
  name: string;
  inputs: PinDef[];
  outputs: PinDef[];
}

export interface DocNode {
  id: string;
  type: 'part';
  position: { x: number; y: number };
  data: PartData;
  selected?: boolean;
  measured?: { width?: number; height?: number };
}

export interface DocEdge {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
  selected?: boolean;
}

export interface Doc {
  nodes: DocNode[];
  edges: DocEdge[];
}

export const EMPTY_DOC: Doc = { nodes: [], edges: [] };

export interface PinSpec {
  /** Handle id; for parts it is the engine pin name. */
  id: string;
  width: number;
}

/** The input and output pins of a node, in display order (top to bottom). */
export function pinsOf(data: PartData): { inputs: PinSpec[]; outputs: PinSpec[] } {
  const w = data.width;
  switch (data.kind) {
    case 'IN':
      return { inputs: [], outputs: [{ id: 'out', width: w }] };
    case 'OUT':
      return { inputs: [{ id: 'in', width: w }], outputs: [] };
    case 'NAND':
      return {
        inputs: [
          { id: 'a', width: w },
          { id: 'b', width: w },
        ],
        outputs: [{ id: 'out', width: w }],
      };
    case 'CONST':
      return { inputs: [], outputs: [{ id: 'out', width: w }] };
    case 'SPLIT':
      return {
        inputs: [{ id: 'in', width: w }],
        outputs: Array.from({ length: w }, (_, i) => ({ id: `o${i}`, width: 1 })),
      };
    case 'MERGE':
      return {
        inputs: Array.from({ length: w }, (_, i) => ({ id: `i${i}`, width: 1 })),
        outputs: [{ id: 'out', width: w }],
      };
    case 'CHIP': {
      const toSpec = (p: PinDef) => ({ id: p.name, width: p.width });
      return {
        inputs: (data.chipPins?.inputs ?? []).map(toSpec),
        outputs: (data.chipPins?.outputs ?? []).map(toSpec),
      };
    }
  }
}

/** The netlist endpoint for a node pin: the pin name for IN/OUT, else "id.pin". */
export function endpointOf(node: DocNode, handle: string): string {
  if (node.data.kind === 'IN' || node.data.kind === 'OUT') return node.data.label ?? node.id;
  return `${node.id}.${handle}`;
}

export function pinWidth(node: DocNode, handle: string, side: 'in' | 'out'): number | null {
  const pins = pinsOf(node.data);
  const pin = (side === 'in' ? pins.inputs : pins.outputs).find((p) => p.id === handle);
  return pin ? pin.width : null;
}

export const PREFIX: Record<PartKind, string> = {
  IN: 'in',
  OUT: 'out',
  NAND: 'n',
  CONST: 'k',
  SPLIT: 's',
  MERGE: 'm',
  CHIP: 'c',
};

/** Smallest unused id with the given prefix: n1, n2, … Deterministic for the same document. */
export function nextId(ids: Iterable<string>, prefix: string): string {
  const used = new Set(ids);
  for (let i = 1; ; i++) if (!used.has(`${prefix}${i}`)) return `${prefix}${i}`;
}

/** Next free pin name: inputs A, B, … Z, A1, …; outputs OUT, OUT2, … */
export function nextLabel(doc: Doc, kind: 'IN' | 'OUT'): string {
  const used = new Set(
    doc.nodes.map((n) => n.data.label).filter((l): l is string => l !== undefined),
  );
  if (kind === 'OUT') {
    if (!used.has('OUT')) return 'OUT';
    for (let i = 2; ; i++) if (!used.has(`OUT${i}`)) return `OUT${i}`;
  }
  for (let round = 0; ; round++) {
    for (let c = 0; c < 26; c++) {
      const name = String.fromCharCode(65 + c) + (round === 0 ? '' : String(round));
      if (!used.has(name)) return name;
    }
  }
}

export function addPart(
  doc: Doc,
  kind: PartKind,
  position: { x: number; y: number },
  options: { width?: number; value?: number } = {},
): { doc: Doc; id: string } {
  const minWidth = kind === 'SPLIT' || kind === 'MERGE' ? 2 : 1;
  const width = Math.max(minWidth, Math.min(32, options.width ?? minWidth));
  const id = nextId(
    doc.nodes.map((n) => n.id),
    PREFIX[kind],
  );
  const data: PartData = { kind, width };
  if (kind === 'IN' || kind === 'OUT') data.label = nextLabel(doc, kind);
  if (kind === 'CONST') data.value = (options.value ?? 0) % 2 ** width;
  const node: DocNode = {
    id,
    type: 'part',
    position: { x: Math.round(position.x), y: Math.round(position.y) },
    data,
  };
  return { doc: { ...doc, nodes: [...doc.nodes, node] }, id };
}

/** Places a chip from the parts bin. */
export function addChip(
  doc: Doc,
  chip: ChipSpec,
  position: { x: number; y: number },
): { doc: Doc; id: string } {
  const id = nextId(
    doc.nodes.map((n) => n.id),
    PREFIX.CHIP,
  );
  const node: DocNode = {
    id,
    type: 'part',
    position: { x: Math.round(position.x), y: Math.round(position.y) },
    data: {
      kind: 'CHIP',
      width: 1,
      chip: chip.name,
      chipPins: { inputs: chip.inputs, outputs: chip.outputs },
    },
  };
  return { doc: { ...doc, nodes: [...doc.nodes, node] }, id };
}

/** A new puzzle canvas: the puzzle's input pins on the left, output pins on the right, all locked. */
export function puzzleDoc(pins: PuzzlePins): Doc {
  const node = (kind: 'IN' | 'OUT', p: PinDef, i: number, x: number): DocNode => ({
    id: `${PREFIX[kind]}${i + 1}`,
    type: 'part',
    position: { x, y: 40 + i * 100 },
    data: { kind, width: p.width, label: p.name, locked: true },
  });
  return {
    nodes: [
      ...pins.inputs.map((p, i) => node('IN', p, i, 0)),
      ...pins.outputs.map((p, i) => node('OUT', p, i, 400)),
    ],
    edges: [],
  };
}

export interface ConnectRequest {
  source: string;
  sourceHandle: string | null;
  target: string;
  targetHandle: string | null;
}

/** Why a wire cannot be drawn, or null if it can. */
export function connectProblem(doc: Doc, c: ConnectRequest): string | null {
  const s = doc.nodes.find((n) => n.id === c.source);
  const t = doc.nodes.find((n) => n.id === c.target);
  if (!s || !t || c.sourceHandle === null || c.targetHandle === null) return 'Pin not found.';
  if (s.id === t.id) return 'A wire cannot go from a part to itself.';
  const sw = pinWidth(s, c.sourceHandle, 'out');
  const tw = pinWidth(t, c.targetHandle, 'in');
  if (sw === null || tw === null) return 'A wire goes from an output pin to an input pin.';
  if (sw !== tw) return `Widths differ: ${sw} bit → ${tw} bit.`;
  return null;
}

/** Adds a wire. A wire into an input that already has one replaces the old wire (one driver per input). */
export function connect(doc: Doc, c: ConnectRequest): Doc {
  if (connectProblem(doc, c) !== null) return doc;
  const edges = doc.edges.filter(
    (e) => !(e.target === c.target && e.targetHandle === c.targetHandle),
  );
  const id = nextId(
    doc.edges.map((e) => e.id),
    'w',
  );
  edges.push({
    id,
    source: c.source,
    sourceHandle: c.sourceHandle!,
    target: c.target,
    targetHandle: c.targetHandle!,
  });
  return { ...doc, edges };
}

/** Deletes nodes (and their wires) and wires. */
export function removeElements(
  doc: Doc,
  nodeIds: Iterable<string>,
  edgeIds: Iterable<string>,
): Doc {
  const locked = new Set(doc.nodes.filter((n) => n.data.locked).map((n) => n.id));
  const nodes = new Set([...nodeIds].filter((id) => !locked.has(id)));
  const edges = new Set(edgeIds);
  return {
    nodes: doc.nodes.filter((n) => !nodes.has(n.id)),
    edges: doc.edges.filter(
      (e) => !edges.has(e.id) && !nodes.has(e.source) && !nodes.has(e.target),
    ),
  };
}

export function setNodeData(doc: Doc, id: string, patch: Partial<PartData>): Doc {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)),
  };
}

/** True if the label can be used as a pin name in this document. */
export function labelProblem(doc: Doc, id: string, label: string): string | null {
  if (doc.nodes.find((n) => n.id === id)?.data.locked) return 'Puzzle pins keep their names.';
  if (!IDENT_PATTERN.test(label)) return 'Use letters, digits and _; start with a letter.';
  if (doc.nodes.some((n) => n.id !== id && (n.data.label === label || n.id === label)))
    return 'This name is used.';
  return null;
}

/**
 * Wire selected parts with one key: from the first free output of the left part to the first
 * free input of the right part with the same width.
 */
export function quickWire(doc: Doc, a: string, b: string): Doc {
  const [left, right] = [a, b]
    .map((id) => doc.nodes.find((n) => n.id === id))
    .filter((n): n is DocNode => n !== undefined)
    .sort((x, y) => x.position.x - y.position.x || (x.id < y.id ? -1 : 1));
  if (!left || !right) return doc;
  const used = new Set(doc.edges.filter((e) => e.target === right.id).map((e) => e.targetHandle));
  for (const out of pinsOf(left.data).outputs) {
    const inp = pinsOf(right.data).inputs.find((p) => !used.has(p.id) && p.width === out.width);
    if (inp)
      return connect(doc, {
        source: left.id,
        sourceHandle: out.id,
        target: right.id,
        targetHandle: inp.id,
      });
  }
  return doc;
}

/**
 * The engine netlist for this document. Order: nodes in document order, wires in document order.
 * Chip parts take their circuits from `library`; the netlist carries only the chips it uses.
 */
export function toNetlist(
  doc: Doc,
  name = 'workbench',
  library: Record<string, CircuitDef> = {},
): Netlist {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const inputs = doc.nodes
    .filter((n) => n.data.kind === 'IN')
    .map((n) => ({ name: n.data.label ?? n.id, width: n.data.width }));
  const outputs = doc.nodes
    .filter((n) => n.data.kind === 'OUT')
    .map((n) => ({ name: n.data.label ?? n.id, width: n.data.width }));
  const parts: Part[] = [];
  for (const n of doc.nodes) {
    const { kind, width } = n.data;
    if (kind === 'NAND')
      parts.push(width === 1 ? { id: n.id, type: 'NAND' } : { id: n.id, type: 'NAND', width });
    else if (kind === 'CONST')
      parts.push({ id: n.id, type: 'CONST', width, value: n.data.value ?? 0 });
    else if (kind === 'SPLIT' || kind === 'MERGE') parts.push({ id: n.id, type: kind, width });
    else if (kind === 'CHIP') parts.push({ id: n.id, type: 'CHIP', chip: n.data.chip ?? '' });
  }
  const wires = doc.edges.flatMap((e) => {
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    return s && t
      ? [{ from: endpointOf(s, e.sourceHandle), to: endpointOf(t, e.targetHandle) }]
      : [];
  });
  const netlist: Netlist = {
    format: 'cpu-tutor/netlist',
    version: 1,
    name,
    inputs,
    outputs,
    parts,
    wires,
  };
  const chipNames = parts.flatMap((p) => (p.type === 'CHIP' ? [p.chip] : []));
  if (chipNames.length > 0) netlist.chips = usedChips(chipNames, library);
  return netlist;
}

/** Removes view-only fields, for history and saving. */
export function stripView(doc: Doc): Doc {
  return {
    nodes: doc.nodes.map(({ id, type, position, data }) => ({ id, type, position, data })),
    edges: doc.edges.map(({ id, source, sourceHandle, target, targetHandle }) => ({
      id,
      source,
      sourceHandle,
      target,
      targetHandle,
    })),
  };
}

/** A grid of NAND chains for frame-rate tests: `gates` NANDs, one chain per row, each row fed by input A. */
export function benchmarkDoc(gates: number, columns = 40): Doc {
  let doc = EMPTY_DOC;
  doc = addPart(doc, 'IN', { x: -200, y: 0 }).doc;
  const nodes = [...doc.nodes];
  const edges: DocEdge[] = [];
  for (let i = 0; i < gates; i++) {
    const id = `n${i + 1}`;
    nodes.push({
      id,
      type: 'part',
      position: { x: (i % columns) * 140, y: Math.floor(i / columns) * 110 },
      data: { kind: 'NAND', width: 1 },
    });
    const prev = i % columns === 0 ? 'in1' : `n${i}`;
    const prevHandle = 'out';
    edges.push({
      id: `w${2 * i + 1}`,
      source: prev,
      sourceHandle: prevHandle,
      target: id,
      targetHandle: 'a',
    });
    edges.push({
      id: `w${2 * i + 2}`,
      source: prev,
      sourceHandle: prevHandle,
      target: id,
      targetHandle: 'b',
    });
  }
  return { nodes, edges };
}

/** Parts the sandbox allows: every built-in part. */
export const SANDBOX_PARTS = ['NAND', 'CONST', 'SPLIT', 'MERGE'];

/**
 * A sandbox test for the workbench: the pins of the document, exhaustive tests against
 * the expected-output text the player types. Puzzle specs replace it.
 */
export function sandboxSpec(doc: Doc, expected: string): GradeSpec {
  const pins = (kind: 'IN' | 'OUT') =>
    doc.nodes
      .filter((n) => n.data.kind === kind)
      .map((n) => ({ name: n.data.label ?? n.id, width: n.data.width }));
  return {
    allowed_parts: SANDBOX_PARTS,
    pins: { inputs: pins('IN'), outputs: pins('OUT') },
    tests: { mode: 'exhaustive', expected },
  };
}

/** Size a part is assumed to have before the canvas has measured it, and the gap to keep. */
const PART_BOX = { w: 100, h: 80 };

/** Offsets on a 20-unit grid, nearest first; ties: below before above, then right before left. */
const SPOT_OFFSETS: { x: number; y: number }[] = (() => {
  const out: { x: number; y: number }[] = [];
  for (let dx = -400; dx <= 400; dx += 20)
    for (let dy = -400; dy <= 400; dy += 20) out.push({ x: dx, y: dy });
  const rank = (o: { x: number; y: number }) => [o.x * o.x + o.y * o.y, -o.y, -o.x];
  return out.sort((a, b) => {
    const [ra, rb] = [rank(a), rank(b)];
    for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return ra[i]! - rb[i]!;
    return 0;
  });
})();

/**
 * The spot nearest to `pos` (on a 20-unit grid) where a new part's box overlaps no other part's
 * box, so new parts never stack and stay near where the player looks. Uses measured sizes when
 * the canvas has them. Far from everything (400 units), it gives the first free spot below.
 */
export function freeSpot(doc: Doc, pos: { x: number; y: number }): { x: number; y: number } {
  const taken = (p: { x: number; y: number }) =>
    doc.nodes.some((n) => {
      const w = (n.measured?.width ?? PART_BOX.w - 20) + 20;
      const h = (n.measured?.height ?? PART_BOX.h - 20) + 20;
      return (
        p.x < n.position.x + w &&
        n.position.x < p.x + PART_BOX.w &&
        p.y < n.position.y + h &&
        n.position.y < p.y + PART_BOX.h
      );
    });
  for (const o of SPOT_OFFSETS) {
    const p = { x: pos.x + o.x, y: pos.y + o.y };
    if (!taken(p)) return p;
  }
  let p = { x: pos.x, y: pos.y + 420 };
  while (taken(p)) p = { x: p.x, y: p.y + 20 };
  return p;
}

/**
 * "Repeat for all bits" (game designer review #10): a part wired as bit k of a bus (an input
 * from SPLIT output ok, or an output into MERGE input ik) is copied for the next bits. Each copy
 * takes the next bit of every split and merge it touches; its other inputs come from the same
 * source as the original (a shared CLK or LOAD). Other outputs are not copied, so no input gets
 * two drivers. Returns the problem as text when the part has no bus bit to repeat.
 */
export function repeatForBits(
  doc: Doc,
  id: string,
): { doc: Doc; ids: string[] } | { problem: string } {
  const node = doc.nodes.find((n) => n.id === id);
  if (!node || node.data.kind === 'IN' || node.data.kind === 'OUT')
    return { problem: 'Select one part that is wired to a bit of a split or a merge.' };
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const bitOf = (h: string, prefix: 'o' | 'i') =>
    h.startsWith(prefix) && /^\d+$/.test(h.slice(1)) ? Number(h.slice(1)) : null;
  const ins = doc.edges.filter((e) => e.target === id);
  const outs = doc.edges.filter((e) => e.source === id);
  // How many more bits each bus connection has room for.
  const room: number[] = [];
  for (const e of ins) {
    const s = byId.get(e.source)!;
    const k = s.data.kind === 'SPLIT' ? bitOf(e.sourceHandle, 'o') : null;
    if (k !== null) room.push(s.data.width - 1 - k);
  }
  for (const e of outs) {
    const t = byId.get(e.target)!;
    const k = t.data.kind === 'MERGE' ? bitOf(e.targetHandle, 'i') : null;
    if (k !== null) room.push(t.data.width - 1 - k);
  }
  if (room.length === 0)
    return { problem: 'Wire this part to one bit of a split or a merge first, then repeat it.' };
  const copies = Math.min(...room);
  if (copies <= 0) return { problem: 'This part already uses the last bit of its bus.' };
  const height = node.measured?.height ?? 40 + 20 * Math.max(1, pinsOf(node.data).inputs.length);
  let out: Doc = doc;
  const ids: string[] = [];
  for (let j = 1; j <= copies; j++) {
    const cid = nextId(
      out.nodes.map((n) => n.id),
      PREFIX[node.data.kind],
    );
    const data: PartData = { ...node.data };
    delete data.label;
    delete data.locked;
    out = {
      ...out,
      nodes: [
        ...out.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
        {
          id: cid,
          type: 'part',
          position: { x: node.position.x, y: node.position.y + j * (height + 20) },
          data,
        },
      ],
    };
    ids.push(cid);
    for (const e of ins) {
      const s = byId.get(e.source)!;
      const k = s.data.kind === 'SPLIT' ? bitOf(e.sourceHandle, 'o') : null;
      out = connect(out, {
        source: e.source,
        sourceHandle: k === null ? e.sourceHandle : `o${k + j}`,
        target: cid,
        targetHandle: e.targetHandle,
      });
    }
    for (const e of outs) {
      const t = byId.get(e.target)!;
      const k = t.data.kind === 'MERGE' ? bitOf(e.targetHandle, 'i') : null;
      if (k === null) continue;
      out = connect(out, {
        source: cid,
        sourceHandle: e.sourceHandle,
        target: e.target,
        targetHandle: `i${k + j}`,
      });
    }
  }
  return { doc: out, ids };
}
