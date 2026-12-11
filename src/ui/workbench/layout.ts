/**
 * Geometry of the Canvas 2D editor: part sizes, pin positions, wire curves, the view transform
 * and hit testing. Pure functions in world units (1 unit = 1 CSS pixel at zoom 1), so they are
 * testable in Node and shared by the renderer, the pointer handling and the UI tests.
 */
import { pinsOf, type Doc, type DocEdge, type DocNode } from './doc.ts';

export const GRID = 20;
export const HEAD = 24;
export const ROW = 20;
export const PAD = 6;
export const PIN_R = 5;
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 4;

/** Screen = world × k + (tx, ty). */
export interface View {
  k: number;
  tx: number;
  ty: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Width of a part in world units. */
export function partWidth(node: DocNode): number {
  switch (node.data.kind) {
    case 'SPLIT':
    case 'MERGE':
      return 80;
    case 'CHIP': {
      const pins = pinsOf(node.data);
      const name = (p: { id: string }) => p.id.length;
      const longest =
        Math.max(0, ...pins.inputs.map(name)) + Math.max(0, ...pins.outputs.map(name));
      return Math.max(120, 40 + longest * 8, 30 + (node.data.chip ?? '').length * 9);
    }
    default:
      return 120;
  }
}

export function partRect(node: DocNode): Rect {
  const pins = pinsOf(node.data);
  const rows = Math.max(1, pins.inputs.length, pins.outputs.length);
  return {
    x: node.position.x,
    y: node.position.y,
    w: partWidth(node),
    h: HEAD + rows * ROW + PAD,
  };
}

/** Centre of a pin in world units. */
export function pinPoint(node: DocNode, pin: string, side: 'in' | 'out'): Point | null {
  const pins = pinsOf(node.data);
  const list = side === 'in' ? pins.inputs : pins.outputs;
  const i = list.findIndex((p) => p.id === pin);
  if (i < 0) return null;
  const r = partRect(node);
  // A single pin sits in the middle of the body, like a gate's output.
  const rows = Math.max(1, pins.inputs.length, pins.outputs.length);
  const y =
    list.length === 1
      ? r.y + HEAD + (rows * ROW) / 2
      : r.y + HEAD + i * ROW + ROW / 2 + ((rows - list.length) * ROW) / 2;
  return { x: side === 'in' ? r.x : r.x + r.w, y };
}

/** The click area of a 1-bit input's toggle, or of a wider input's value box. */
export function controlRect(node: DocNode): Rect | null {
  if (node.data.kind !== 'IN') return null;
  const r = partRect(node);
  const w = node.data.width === 1 ? 28 : 64;
  return { x: r.x + (r.w - w) / 2 - 8, y: r.y + HEAD + 2, w, h: ROW - 4 };
}

/** The label area of an IN or OUT part (double-click to rename). */
export function labelRect(node: DocNode): Rect {
  const r = partRect(node);
  return { x: r.x, y: r.y, w: r.w, h: HEAD };
}

/** Cubic Bézier control points of a wire: [x0, y0, c1x, c1y, c2x, c2y, x1, y1]. */
export function wireCurve(a: Point, b: Point): number[] {
  const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
  return [a.x, a.y, a.x + dx, a.y, b.x - dx, b.y, b.x, b.y];
}

export function edgeEnds(byId: Map<string, DocNode>, e: DocEdge): [Point, Point] | null {
  const s = byId.get(e.source);
  const t = byId.get(e.target);
  if (!s || !t) return null;
  const a = pinPoint(s, e.sourceHandle, 'out');
  const b = pinPoint(t, e.targetHandle, 'in');
  return a && b ? [a, b] : null;
}

export function bezierAt(c: number[], t: number): Point {
  const u = 1 - t;
  const w0 = u * u * u;
  const w1 = 3 * u * u * t;
  const w2 = 3 * u * t * t;
  const w3 = t * t * t;
  return {
    x: w0 * c[0]! + w1 * c[2]! + w2 * c[4]! + w3 * c[6]!,
    y: w0 * c[1]! + w1 * c[3]! + w2 * c[5]! + w3 * c[7]!,
  };
}

export const toScreen = (v: View, p: Point): Point => ({
  x: p.x * v.k + v.tx,
  y: p.y * v.k + v.ty,
});
export const toWorld = (v: View, p: Point): Point => ({
  x: (p.x - v.tx) / v.k,
  y: (p.y - v.ty) / v.k,
});

/** Zoom by `factor` around a screen point, so the world point under it stays put. */
export function zoomAt(v: View, screen: Point, factor: number): View {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * factor));
  const w = toWorld(v, screen);
  return { k, tx: screen.x - w.x * k, ty: screen.y - w.y * k };
}

/** The view that shows every part inside a box of the given size, not larger than maxZoom. */
export function fitView(doc: Doc, width: number, height: number, padding = 0.2, maxZoom = 1): View {
  if (doc.nodes.length === 0) return { k: 1, tx: 40, ty: 40 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of doc.nodes) {
    const r = partRect(n);
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  const w = x1 - x0;
  const h = y1 - y0;
  const k = Math.max(
    MIN_ZOOM,
    Math.min(maxZoom, (width * (1 - padding)) / w, (height * (1 - padding)) / h),
  );
  return { k, tx: (width - w * k) / 2 - x0 * k, ty: (height - h * k) / 2 - y0 * k };
}

export const inRect = (r: Rect, p: Point): boolean =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export type Hit =
  | { type: 'pin'; node: DocNode; pin: string; side: 'in' | 'out' }
  | { type: 'control'; node: DocNode }
  | { type: 'node'; node: DocNode; label: boolean }
  | { type: 'edge'; edge: DocEdge }
  | { type: 'none' };

function segDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distance from a point to a wire curve (sampled in 16 segments). */
export function wireDistance(c: number[], p: Point): number {
  let best = Infinity;
  let prev = bezierAt(c, 0);
  for (let i = 1; i <= 16; i++) {
    const cur = bezierAt(c, i / 16);
    best = Math.min(best, segDist(p, prev, cur));
    prev = cur;
  }
  return best;
}

/**
 * What is under a world point: pins first (they sit on the part edge), then the input
 * control, then parts (topmost = last), then wires. `k` is the zoom, so the pin and wire
 * pick areas stay about the same size on screen.
 */
export function hitTest(doc: Doc, p: Point, k: number, minPinSlop = 0): Hit {
  const pinSlop = Math.max(PIN_R + 3, 9 / k, minPinSlop);
  for (let i = doc.nodes.length - 1; i >= 0; i--) {
    const node = doc.nodes[i]!;
    const r = partRect(node);
    if (p.x < r.x - pinSlop || p.x > r.x + r.w + pinSlop || p.y < r.y || p.y > r.y + r.h) continue;
    const pins = pinsOf(node.data);
    for (const side of ['in', 'out'] as const) {
      for (const pin of side === 'in' ? pins.inputs : pins.outputs) {
        const c = pinPoint(node, pin.id, side)!;
        if (Math.hypot(p.x - c.x, p.y - c.y) <= pinSlop)
          return { type: 'pin', node, pin: pin.id, side };
      }
    }
  }
  for (let i = doc.nodes.length - 1; i >= 0; i--) {
    const node = doc.nodes[i]!;
    const ctl = controlRect(node);
    if (ctl && inRect(ctl, p)) return { type: 'control', node };
    if (inRect(partRect(node), p)) return { type: 'node', node, label: inRect(labelRect(node), p) };
  }
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const slop = Math.max(4, 6 / k);
  for (let i = doc.edges.length - 1; i >= 0; i--) {
    const e = doc.edges[i]!;
    const ends = edgeEnds(byId, e);
    if (!ends) continue;
    const [a, b] = ends;
    if (p.x < Math.min(a.x, b.x) - 60 || p.x > Math.max(a.x, b.x) + 60) continue;
    if (p.y < Math.min(a.y, b.y) - slop || p.y > Math.max(a.y, b.y) + slop) continue;
    if (wireDistance(wireCurve(a, b), p) <= slop) return { type: 'edge', edge: e };
  }
  return { type: 'none' };
}

/** Parts whose box overlaps a world rectangle (box selection). */
export function nodesInRect(doc: Doc, r: Rect): string[] {
  const x0 = Math.min(r.x, r.x + r.w);
  const y0 = Math.min(r.y, r.y + r.h);
  const x1 = Math.max(r.x, r.x + r.w);
  const y1 = Math.max(r.y, r.y + r.h);
  return doc.nodes
    .filter((n) => {
      const b = partRect(n);
      return b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;
    })
    .map((n) => n.id);
}

export const snap = (v: number): number => Math.round(v / GRID) * GRID;
