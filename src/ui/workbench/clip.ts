/**
 * Copy and paste, and share codes. Pure functions on the document.
 *
 * A clip is a piece of a document: some parts and the wires between them. A share code is a
 * whole circuit as text: "CPU1-" and the base64 of its canonical JSON, so the same circuit
 * always gives the same code.
 */
import { canonicalJson } from '../../storage/saveFile.ts';
import { IDENT_PATTERN } from '../../engine/index.ts';
import {
  nextId,
  nextLabel,
  pinsOf,
  PREFIX,
  stripView,
  type Doc,
  type DocEdge,
  type DocNode,
  type PartKind,
} from './doc.ts';
import { GRID } from './layout.ts';

export type Clip = Doc;

/**
 * The selected parts and the wires between them. Puzzle pins (locked IN and OUT) are left out
 * when `keepPins` is false. Null if nothing is selected.
 */
export function copySelection(doc: Doc, keepPins: boolean): Clip | null {
  const nodes = stripView(doc).nodes.filter(
    (n, i) =>
      doc.nodes[i]!.selected && (keepPins || (n.data.kind !== 'IN' && n.data.kind !== 'OUT')),
  );
  if (nodes.length === 0) return null;
  const ids = new Set(nodes.map((n) => n.id));
  const edges = stripView(doc).edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  return structuredClone({ nodes, edges });
}

export interface PasteResult {
  doc: Doc;
  /** Ids of the pasted parts. */
  ids: string[];
  /** Why nothing was pasted, or null. */
  problem: string | null;
}

/**
 * Adds a clip with new ids, its top-left part at `at` (on the grid). Pasted parts are the new
 * selection. A part the parts bin does not offer (`offers` is false) stops the paste.
 */
export function pasteClip(
  doc: Doc,
  clip: Clip,
  at: { x: number; y: number },
  offers: (n: DocNode) => boolean,
): PasteResult {
  const no = (problem: string): PasteResult => ({ doc, ids: [], problem });
  if (clip.nodes.length === 0) return no('Nothing to paste. Select parts and press Ctrl+C.');
  const bad = clip.nodes.find((n) => !offers(n));
  if (bad)
    return no(
      bad.data.kind === 'CHIP'
        ? `Chip ${bad.data.chip ?? ''} is not in your parts bin here.`
        : `This puzzle does not allow ${bad.data.kind === 'IN' || bad.data.kind === 'OUT' ? 'new pins' : bad.data.kind} parts.`,
    );
  const x0 = Math.min(...clip.nodes.map((n) => n.position.x));
  const y0 = Math.min(...clip.nodes.map((n) => n.position.y));
  const dx = Math.round(at.x / GRID) * GRID - x0;
  const dy = Math.round(at.y / GRID) * GRID - y0;

  let out: Doc = {
    nodes: doc.nodes.map((n) => (n.selected ? deselect(n) : n)),
    edges: doc.edges.map((e) => (e.selected ? deselect(e) : e)),
  };
  const newId = new Map<string, string>();
  const ids: string[] = [];
  for (const n of clip.nodes) {
    const id = nextId(
      out.nodes.map((m) => m.id),
      PREFIX[n.data.kind],
    );
    newId.set(n.id, id);
    ids.push(id);
    const data = structuredClone(n.data);
    delete data.locked;
    if (data.kind === 'IN' || data.kind === 'OUT') data.label = nextLabel(out, data.kind);
    const node: DocNode = {
      id,
      type: 'part',
      position: { x: n.position.x + dx, y: n.position.y + dy },
      data,
      selected: true,
    };
    out = { ...out, nodes: [...out.nodes, node] };
  }
  const edges = [...out.edges];
  for (const e of clip.edges) {
    const source = newId.get(e.source);
    const target = newId.get(e.target);
    if (!source || !target) continue;
    edges.push({
      id: nextId(
        edges.map((x) => x.id),
        'w',
      ),
      source,
      sourceHandle: e.sourceHandle,
      target,
      targetHandle: e.targetHandle,
    });
  }
  return { doc: { ...out, edges }, ids, problem: null };
}

function deselect<T extends { selected?: boolean }>(x: T): T {
  const copy = { ...x };
  delete copy.selected;
  return copy;
}

// ---- Share codes ----

export const CODE_PREFIX = 'CPU1-';

const KINDS: readonly PartKind[] = ['IN', 'OUT', 'NAND', 'CONST', 'SPLIT', 'MERGE', 'CHIP'];

/** The share code of a document: parts and wires only, without selection or puzzle locks. */
export function shareCode(doc: Doc): string {
  const plain = stripView(doc);
  for (const n of plain.nodes) delete n.data.locked;
  const bytes = new TextEncoder().encode(canonicalJson(plain).trimEnd());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return CODE_PREFIX + btoa(bin);
}

export class CodeError extends Error {
  override name = 'CodeError';
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** Reads a share code. Throws CodeError with a message for the player if the code is broken. */
export function readCode(text: string): Doc {
  const t = text.replace(/\s+/g, '');
  if (!t.startsWith(CODE_PREFIX))
    throw new CodeError(`A circuit code starts with "${CODE_PREFIX}".`);
  let data: unknown;
  try {
    const bin = atob(t.slice(CODE_PREFIX.length));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new CodeError('The code is broken. Copy the whole code again.');
  }
  const broken = () => new CodeError('The code does not hold a valid circuit.');
  if (!isObject(data) || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) throw broken();
  const nodes: DocNode[] = [];
  const seen = new Set<string>();
  for (const n of data.nodes as unknown[]) {
    if (!isObject(n) || typeof n.id !== 'string' || !IDENT_PATTERN.test(n.id) || seen.has(n.id))
      throw broken();
    const p = n.position;
    const d = n.data;
    if (!isObject(p) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw broken();
    if (!isObject(d) || !KINDS.includes(d.kind as PartKind)) throw broken();
    if (!Number.isInteger(d.width) || (d.width as number) < 1 || (d.width as number) > 32)
      throw broken();
    seen.add(n.id);
    nodes.push({
      id: n.id,
      type: 'part',
      position: { x: p.x as number, y: p.y as number },
      data: structuredClone(d) as DocNode['data'],
    });
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: DocEdge[] = [];
  for (const e of data.edges as unknown[]) {
    if (
      !isObject(e) ||
      typeof e.id !== 'string' ||
      typeof e.sourceHandle !== 'string' ||
      typeof e.targetHandle !== 'string'
    )
      throw broken();
    const s = byId.get(e.source as string);
    const tg = byId.get(e.target as string);
    if (!s || !tg) throw broken();
    if (!pinsOf(s.data).outputs.some((x) => x.id === e.sourceHandle)) throw broken();
    if (!pinsOf(tg.data).inputs.some((x) => x.id === e.targetHandle)) throw broken();
    edges.push({
      id: e.id,
      source: s.id,
      sourceHandle: e.sourceHandle,
      target: tg.id,
      targetHandle: e.targetHandle,
    });
  }
  return { nodes, edges };
}

/**
 * The document to load from a code. In a puzzle (`pins` is the current doc's locked pins), the
 * code's pins must have the same names, kinds and widths; they keep their puzzle lock. Returns
 * a problem text instead when the code does not fit.
 */
export function codeDoc(
  code: Doc,
  current: Doc,
  offers: (n: DocNode) => boolean,
): { doc: Doc } | { problem: string } {
  const locked = current.nodes.filter((n) => n.data.locked);
  const key = (n: DocNode) => `${n.data.kind}:${n.data.label ?? ''}:${n.data.width}`;
  if (locked.length > 0) {
    const pins = code.nodes.filter((n) => n.data.kind === 'IN' || n.data.kind === 'OUT');
    const want = locked.map(key).sort().join();
    if (pins.map(key).sort().join() !== want)
      return { problem: 'The pins of this circuit are not the pins of this puzzle.' };
  }
  const bad = code.nodes.find((n) => n.data.kind !== 'IN' && n.data.kind !== 'OUT' && !offers(n));
  if (bad)
    return {
      problem:
        bad.data.kind === 'CHIP'
          ? `The circuit uses chip ${bad.data.chip ?? ''}, which is not in your parts bin here.`
          : `The circuit uses ${bad.data.kind} parts, which this puzzle does not allow.`,
    };
  const lock = new Set(locked.map(key));
  return {
    doc: {
      nodes: code.nodes.map((n) =>
        lock.has(key(n)) ? { ...n, data: { ...n.data, locked: true } } : n,
      ),
      edges: code.edges,
    },
  };
}
