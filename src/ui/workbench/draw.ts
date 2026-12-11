/**
 * Draws the circuit on a 2D canvas. Wires are drawn in batches (one path per colour and up to
 * 100 wires per stroke), the method that was fastest in the renderer benchmark. Parts outside
 * the view are skipped, and far out the parts are drawn as plain boxes.
 */
import type { LiveResult } from '../../engine/index.ts';
import { endpointOf, pinsOf, pinWidth, type Doc, type DocNode } from './doc.ts';
import { formatValue, type NumberFormat } from './format.ts';
import {
  controlRect,
  edgeEnds,
  GRID,
  HEAD,
  partRect,
  PIN_R,
  pinPoint,
  wireCurve,
  type Point,
  type Rect,
  type View,
} from './layout.ts';
import { CANVAS, type CanvasColors } from '../theme/theme.ts';
import type { CriticalMarks } from './critical.ts';

/** The colours of the current draw; set from Scene.colors (theme.ts) at the start of each frame. */
let COLORS: CanvasColors = CANVAS.dark;

/** Font stacks; the same faces as the UI. */
const FONT_DISPLAY = "'Chakra Petch', 'Segoe UI', system-ui, sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, Consolas, monospace";

const TITLE: Record<DocNode['data']['kind'], string> = {
  IN: 'Input',
  OUT: 'Output',
  NAND: 'NAND',
  CONST: 'Const',
  SPLIT: 'Split',
  MERGE: 'Merge',
  CHIP: 'Chip',
};

export interface Scene {
  doc: Doc;
  live: LiveResult | null;
  inputValues: Record<string, number>;
  view: View;
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
  dpr: number;
  /** A wire being drawn: from a pin to the pointer (world units). */
  preview?: { from: Point; to: Point; ok: boolean } | null;
  /** A pin chosen by a tap, waiting for the tap on the other end: drawn with a ring (N3). */
  pending?: Point | null;
  /** A box selection in world units. */
  box?: Rect | null;
  /** The theme colours (theme.ts). Default: the dark board. */
  colors?: CanvasColors;
  /** The slowest path to mark, after a pass. */
  critical?: CriticalMarks | null;
  /** How bus values show. Default: hex. */
  format?: NumberFormat;
  /** Text size from the settings, 1 = 100 % (accessibility review): canvas labels follow it. */
  textScale?: number;
}

/** A canvas font with its size scaled by the text-size setting. */
const font = (s: Scene, size: number, family: string, weight = '') =>
  `${weight ? `${weight} ` : ''}${Math.round(size * (s.textScale ?? 1))}px ${family}`;

const valueAt = (live: LiveResult | null, node: DocNode, pin: string) =>
  live?.ok ? live.values[endpointOf(node, pin)] : undefined;

const wireColor = (v: number | undefined) =>
  v === undefined ? COLORS.unknown : v !== 0 ? COLORS.on : COLORS.off;

export function drawScene(ctx: CanvasRenderingContext2D, s: Scene): void {
  const { doc, live, view: v, dpr } = s;
  COLORS = s.colors ?? CANVAS.dark;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, s.width * dpr, s.height * dpr);
  ctx.setTransform(v.k * dpr, 0, 0, v.k * dpr, v.tx * dpr, v.ty * dpr);

  // The visible world rectangle, with a margin for wires that leave it.
  const vx0 = -v.tx / v.k;
  const vy0 = -v.ty / v.k;
  const vx1 = vx0 + s.width / v.k;
  const vy1 = vy0 + s.height / v.k;
  const visible = (r: Rect, m = 0) =>
    r.x + r.w >= vx0 - m && r.x <= vx1 + m && r.y + r.h >= vy0 - m && r.y <= vy1 + m;

  // Grid dots, only when they are far enough apart to help.
  if (v.k >= 0.5 && COLORS.gridStyle === 'lines') {
    // The cutting mat: thin lines on every grid step.
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1 / v.k;
    ctx.beginPath();
    for (let x = Math.floor(vx0 / GRID) * GRID; x <= vx1; x += GRID) {
      ctx.moveTo(x, vy0);
      ctx.lineTo(x, vy1);
    }
    for (let y = Math.floor(vy0 / GRID) * GRID; y <= vy1; y += GRID) {
      ctx.moveTo(vx0, y);
      ctx.lineTo(vx1, y);
    }
    ctx.stroke();
  } else if (v.k >= 0.5) {
    ctx.fillStyle = COLORS.grid;
    const r = 1.4 / v.k;
    ctx.beginPath();
    for (let x = Math.floor(vx0 / GRID) * GRID; x <= vx1; x += GRID)
      for (let y = Math.floor(vy0 / GRID) * GRID; y <= vy1; y += GRID)
        ctx.rect(x - r, y - r, 2 * r, 2 * r);
    ctx.fill();
  }

  // Wires, grouped by style.
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  type Group = { color: string; width: number; dash: 'solid' | 'dash' | 'dot'; curves: number[][] };
  const halo: number[][] = [];
  const groups = new Map<string, Group>();
  const labels: { at: Point; text: string; color: string }[] = [];
  const slow: number[][] = [];
  for (const e of doc.edges) {
    const ends = edgeEnds(byId, e);
    if (!ends) continue;
    const [a, b] = ends;
    const box = {
      x: Math.min(a.x, b.x) - 60,
      y: Math.min(a.y, b.y),
      w: Math.abs(b.x - a.x) + 120,
      h: Math.abs(b.y - a.y),
    };
    if (!visible(box, 20)) continue;
    const src = byId.get(e.source)!;
    const value = valueAt(live, src, e.sourceHandle);
    const width = pinWidth(src, e.sourceHandle, 'out') ?? 1;
    // The value keeps its colour on a selected wire; the selection is a halo under it.
    const color = wireColor(value);
    const lw = (width > 1 ? 4 : color === COLORS.on ? 4 : 3) / Math.max(v.k, 0.5);
    // A second cue that does not depend on colour (WCAG 1.4.1): a 1-bit wire at 0 is dashed,
    // a wire with no value is dotted, a 1 (and every bus) is solid.
    const dash: 'solid' | 'dash' | 'dot' =
      value === undefined ? 'dot' : width === 1 && value === 0 ? 'dash' : 'solid';
    const key = `${color}|${lw}|${dash}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { color, width: lw, dash, curves: [] }));
    const c = wireCurve(a, b);
    g.curves.push(c);
    if (e.selected) halo.push(c);
    if (s.critical?.edges.has(e.id)) slow.push(c);
    if (width > 1 && v.k >= 0.5)
      labels.push({
        at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        text: formatValue(value, width, s.format),
        color,
      });
  }
  ctx.lineCap = 'round';
  if (slow.length > 0) {
    // The slowest path: a wide band under its wires.
    ctx.strokeStyle = COLORS.critical;
    ctx.lineWidth = 12 / Math.max(v.k, 0.5);
    ctx.beginPath();
    for (const c of slow) {
      ctx.moveTo(c[0]!, c[1]!);
      ctx.bezierCurveTo(c[2]!, c[3]!, c[4]!, c[5]!, c[6]!, c[7]!);
    }
    ctx.stroke();
  }
  if (halo.length > 0) {
    // Selected wires: an accent band under them, so the value colour stays visible.
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 10 / Math.max(v.k, 0.5);
    ctx.beginPath();
    for (const c of halo) {
      ctx.moveTo(c[0]!, c[1]!);
      ctx.bezierCurveTo(c[2]!, c[3]!, c[4]!, c[5]!, c[6]!, c[7]!);
    }
    ctx.stroke();
  }
  const unit = 1 / Math.max(v.k, 0.5);
  for (const g of groups.values()) {
    // A 1 wire glows: one wide soft stroke under it (one batch per group, not per wire).
    const glow = g.color === COLORS.on;
    for (const pass of glow ? [0, 1] : [1]) {
      ctx.strokeStyle = pass === 0 ? COLORS.onGlow : g.color;
      ctx.lineWidth = pass === 0 ? g.width * 3 : g.width;
      ctx.setLineDash(
        pass === 0 || g.dash === 'solid'
          ? []
          : g.dash === 'dash'
            ? [10 * unit, 7 * unit]
            : [1 * unit, 7 * unit],
      );
      for (let i = 0; i < g.curves.length; i += 100) {
        ctx.beginPath();
        for (const c of g.curves.slice(i, i + 100)) {
          ctx.moveTo(c[0]!, c[1]!);
          ctx.bezierCurveTo(c[2]!, c[3]!, c[4]!, c[5]!, c[6]!, c[7]!);
        }
        ctx.stroke();
      }
    }
  }
  ctx.setLineDash([]);
  ctx.font = font(s, 11, FONT_MONO);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const l of labels) {
    const w = ctx.measureText(l.text).width + 8;
    ctx.fillStyle = COLORS.part;
    ctx.fillRect(l.at.x - w / 2, l.at.y - 8, w, 16);
    ctx.fillStyle = l.color === COLORS.unknown ? COLORS.muted : COLORS.ink;
    ctx.fillText(l.text, l.at.x, l.at.y);
  }

  // Parts.
  const shown = doc.nodes.filter((n) => visible(partRect(n), 10));
  if (v.k < 0.35) {
    // Far out: plain boxes, one path, no text.
    ctx.beginPath();
    for (const n of shown) {
      const r = partRect(n);
      ctx.rect(r.x, r.y, r.w, r.h);
    }
    ctx.fillStyle = COLORS.part;
    ctx.fill();
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1 / v.k;
    ctx.stroke();
    const sel = shown.filter((n) => n.selected);
    if (sel.length > 0) {
      ctx.beginPath();
      for (const n of sel) {
        const r = partRect(n);
        ctx.rect(r.x, r.y, r.w, r.h);
      }
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 3 / v.k;
      ctx.stroke();
    }
  } else {
    for (const n of shown) drawPart(ctx, n, s);
  }

  if (s.preview) {
    const c = wireCurve(s.preview.from, s.preview.to);
    ctx.strokeStyle = s.preview.ok ? COLORS.accent : COLORS.bad;
    ctx.lineWidth = 2 / v.k;
    ctx.setLineDash([6 / v.k, 4 / v.k]);
    ctx.beginPath();
    ctx.moveTo(c[0]!, c[1]!);
    ctx.bezierCurveTo(c[2]!, c[3]!, c[4]!, c[5]!, c[6]!, c[7]!);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (s.pending) {
    // Two rings, so the chosen pin shows on any wire colour; no motion.
    const r = PIN_R + 7;
    ctx.lineWidth = 3 / Math.max(v.k, 0.5);
    ctx.strokeStyle = COLORS.accent;
    ctx.beginPath();
    ctx.arc(s.pending.x, s.pending.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.5 / Math.max(v.k, 0.5);
    ctx.strokeStyle = COLORS.ink;
    ctx.beginPath();
    ctx.arc(s.pending.x, s.pending.y, r + 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (s.box) {
    ctx.fillStyle = COLORS.onGlow;
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1 / v.k;
    ctx.fillRect(s.box.x, s.box.y, s.box.w, s.box.h);
    ctx.strokeRect(s.box.x, s.box.y, s.box.w, s.box.h);
  }
}

function drawPart(ctx: CanvasRenderingContext2D, n: DocNode, s: Scene): void {
  const r = partRect(n);
  const k = s.view.k;
  const kind = n.data.kind;
  if (s.critical?.nodes.has(n.id)) {
    // The slowest path: a dashed ring outside the selection halo.
    ctx.beginPath();
    ctx.roundRect(r.x - 9, r.y - 9, r.w + 18, r.h + 18, 14);
    ctx.lineWidth = 3 / Math.max(k, 0.5);
    ctx.strokeStyle = COLORS.critical;
    ctx.setLineDash([8 / Math.max(k, 0.5), 5 / Math.max(k, 0.5)]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // A solid printed shadow, then the box and header.
  const sh = 5;
  ctx.beginPath();
  ctx.roundRect(r.x + sh, r.y + sh, r.w, r.h, 8);
  ctx.fillStyle = COLORS.shadow;
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, 8);
  ctx.fillStyle = COLORS.part;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = COLORS.head;
  ctx.fillRect(r.x, r.y, r.w, HEAD);
  ctx.restore();
  ctx.lineWidth = (n.selected ? 3 : 2) / Math.max(k, 0.5);
  ctx.strokeStyle = COLORS.border;
  ctx.stroke();
  if (n.selected) {
    // Selection halo.
    ctx.beginPath();
    ctx.roundRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8, 11);
    ctx.lineWidth = 4 / Math.max(k, 0.5);
    ctx.strokeStyle = COLORS.accent;
    ctx.stroke();
  }

  ctx.textBaseline = 'middle';
  ctx.font = font(s, 12, FONT_DISPLAY, '700');
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.ink;
  const title =
    kind === 'IN' || kind === 'OUT'
      ? (n.data.label ?? n.id)
      : kind === 'CHIP'
        ? (n.data.chip ?? TITLE.CHIP)
        : TITLE[kind];
  ctx.fillText(title, r.x + 8, r.y + HEAD / 2);
  ctx.font = font(s, 11, FONT_MONO);
  ctx.textAlign = 'right';
  if (kind !== 'IN' && kind !== 'OUT') {
    // Error messages and the solution view name parts by this id ("n1.a").
    ctx.fillStyle = COLORS.muted;
    const extra = kind === 'CONST' ? `${formatValue(n.data.value, n.data.width, s.format)}  ` : '';
    ctx.fillText(`${extra}${n.id}`, r.x + r.w - 8, r.y + HEAD / 2);
  } else if (n.data.width > 1) {
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(`/${n.data.width}`, r.x + r.w - 8, r.y + HEAD / 2);
  }

  // Pins.
  const pins = pinsOf(n.data);
  const showNames = kind !== 'IN' && kind !== 'OUT';
  for (const side of ['in', 'out'] as const) {
    for (const p of side === 'in' ? pins.inputs : pins.outputs) {
      const c = pinPoint(n, p.id, side)!;
      const v = valueAt(s.live, n, p.id);
      ctx.beginPath();
      ctx.arc(c.x, c.y, p.width > 1 ? PIN_R + 1 : PIN_R, 0, Math.PI * 2);
      ctx.fillStyle = wireColor(v);
      ctx.fill();
      ctx.lineWidth = 1 / Math.max(k, 0.5);
      ctx.strokeStyle = COLORS.border;
      ctx.stroke();
      if (showNames && k >= 0.6) {
        ctx.fillStyle = COLORS.muted;
        ctx.textAlign = side === 'in' ? 'left' : 'right';
        const name = p.width > 1 ? `${p.id}/${p.width}` : p.id;
        ctx.fillText(name, side === 'in' ? c.x + 9 : c.x - 9, c.y);
      }
    }
  }

  // Input control and output value.
  if (kind === 'IN') {
    const ctl = controlRect(n)!;
    const value = s.inputValues[n.id] ?? 0;
    ctx.beginPath();
    ctx.roundRect(ctl.x, ctl.y, ctl.w, ctl.h, 4);
    ctx.fillStyle = n.data.width === 1 && value ? COLORS.on : COLORS.part;
    ctx.fill();
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1 / Math.max(k, 0.5);
    ctx.stroke();
    ctx.fillStyle = n.data.width === 1 && value ? COLORS.onInk : COLORS.ink;
    ctx.textAlign = 'center';
    ctx.font = font(s, 12, FONT_DISPLAY, '700');
    ctx.fillText(formatValue(value, n.data.width, s.format), ctl.x + ctl.w / 2, ctl.y + ctl.h / 2);
  } else if (kind === 'OUT') {
    // The value as a large digit; a 1 sits on a lit lamp.
    const v = valueAt(s.live, n, 'in');
    const cx = r.x + r.w / 2 + 6;
    const cy = r.y + HEAD + (r.h - HEAD) / 2 - 1;
    if (n.data.width === 1 && v) {
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.on;
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.font = font(s, 18, FONT_MONO, '700');
    ctx.fillStyle = n.data.width === 1 && v ? COLORS.onInk : v ? COLORS.ink : COLORS.muted;
    ctx.fillText(formatValue(v, n.data.width, s.format), cx, cy + 1);
  }
}
