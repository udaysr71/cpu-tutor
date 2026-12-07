import { describe, expect, it } from 'vitest';
import { addPart, connect, EMPTY_DOC, type Doc } from '../../src/ui/workbench/doc.ts';
import { drawScene } from '../../src/ui/workbench/draw.ts';
import {
  fitView,
  hitTest,
  nodesInRect,
  partRect,
  pinPoint,
  toScreen,
  toWorld,
  wireCurve,
  wireDistance,
  zoomAt,
} from '../../src/ui/workbench/layout.ts';

function nandDoc(): Doc {
  let d = EMPTY_DOC;
  d = addPart(d, 'IN', { x: 0, y: 0 }).doc;
  d = addPart(d, 'IN', { x: 0, y: 100 }).doc;
  d = addPart(d, 'NAND', { x: 200, y: 40 }).doc;
  d = addPart(d, 'OUT', { x: 400, y: 40 }).doc;
  d = connect(d, { source: 'in1', sourceHandle: 'out', target: 'n1', targetHandle: 'a' });
  d = connect(d, { source: 'in2', sourceHandle: 'out', target: 'n1', targetHandle: 'b' });
  d = connect(d, { source: 'n1', sourceHandle: 'out', target: 'out1', targetHandle: 'in' });
  return d;
}
const node = (d: Doc, id: string) => d.nodes.find((n) => n.id === id)!;

describe('canvas layout', () => {
  it('puts input pins on the left edge and output pins on the right, inside the part', () => {
    const d = nandDoc();
    const n = node(d, 'n1');
    const r = partRect(n);
    const a = pinPoint(n, 'a', 'in')!;
    const b = pinPoint(n, 'b', 'in')!;
    const out = pinPoint(n, 'out', 'out')!;
    expect(a.x).toBe(r.x);
    expect(out.x).toBe(r.x + r.w);
    expect(a.y).toBeLessThan(b.y);
    expect(out.y).toBe((a.y + b.y) / 2);
    for (const p of [a, b, out]) expect(p.y > r.y && p.y < r.y + r.h).toBe(true);
    expect(pinPoint(n, 'zz', 'in')).toBeNull();
  });

  it('hits pins first, then the input toggle, then parts, then wires', () => {
    const d = nandDoc();
    const a = pinPoint(node(d, 'n1'), 'a', 'in')!;
    expect(hitTest(d, { x: a.x + 2, y: a.y }, 1)).toMatchObject({
      type: 'pin',
      pin: 'a',
      side: 'in',
    });
    const r = partRect(node(d, 'in1'));
    expect(hitTest(d, { x: r.x + r.w / 2 - 8, y: r.y + 34 }, 1)).toMatchObject({ type: 'control' });
    const n = partRect(node(d, 'n1'));
    expect(hitTest(d, { x: n.x + 30, y: n.y + 10 }, 1)).toMatchObject({
      type: 'node',
      label: true,
    });
    const from = pinPoint(node(d, 'n1'), 'out', 'out')!;
    const to = pinPoint(node(d, 'out1'), 'in', 'in')!;
    expect(hitTest(d, { x: (from.x + to.x) / 2, y: from.y }, 1)).toMatchObject({
      type: 'edge',
      edge: { id: 'w3' },
    });
    expect(hitTest(d, { x: -500, y: -500 }, 1)).toEqual({ type: 'none' });
  });

  it('measures the distance to a wire curve', () => {
    const c = wireCurve({ x: 0, y: 0 }, { x: 200, y: 100 });
    expect(wireDistance(c, { x: 0, y: 0 })).toBeCloseTo(0);
    expect(wireDistance(c, { x: 100, y: 50 })).toBeLessThan(1);
    expect(wireDistance(c, { x: 100, y: 0 })).toBeGreaterThan(10);
  });

  it('zooms around a point and converts screen and world points both ways', () => {
    const v = { k: 1, tx: 10, ty: 20 };
    const p = { x: 300, y: 200 };
    const z = zoomAt(v, p, 2);
    expect(z.k).toBe(2);
    expect(toScreen(z, toWorld(v, p))).toEqual(p);
    expect(zoomAt(v, p, 1e9).k).toBe(4);
    expect(zoomAt(v, p, 1e-9).k).toBe(0.05);
  });

  it('fits every part in view, at most at 100 %', () => {
    const d = nandDoc();
    const v = fitView(d, 1000, 600);
    expect(v.k).toBe(1);
    for (const n of d.nodes) {
      const r = partRect(n);
      const tl = toScreen(v, { x: r.x, y: r.y });
      const br = toScreen(v, { x: r.x + r.w, y: r.y + r.h });
      expect(tl.x >= 0 && tl.y >= 0 && br.x <= 1000 && br.y <= 600).toBe(true);
    }
    expect(fitView(d, 100, 60).k).toBeLessThan(1);
  });

  it('box selection finds parts that overlap the box, in any drag direction', () => {
    const d = nandDoc();
    expect(nodesInRect(d, { x: -10, y: -10, w: 150, h: 80 })).toEqual(['in1']);
    expect(nodesInRect(d, { x: 140, y: 70, w: -150, h: -80 })).toEqual(['in1']);
    expect(nodesInRect(d, { x: 190, y: 0, w: 400, h: 200 })).toEqual(['n1', 'out1']);
  });

  it('draws a scene without errors on a recording context', () => {
    const calls: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_, k) =>
          k === 'measureText'
            ? () => ({ width: 10 })
            : (...args: unknown[]) => {
                calls.push(String(k));
                return args;
              },
        set: () => true,
      },
    ) as unknown as CanvasRenderingContext2D;
    const d = nandDoc();
    const live = {
      ok: true,
      errors: [],
      warnings: [],
      values: { A: 1, B: 1, 'n1.out': 0 },
      gateCount: 1,
      depth: 1,
      lint: [],
    };
    drawScene(ctx, {
      doc: d,
      live,
      inputValues: { in1: 1 },
      view: { k: 1, tx: 0, ty: 0 },
      width: 800,
      height: 600,
      dpr: 1,
    });
    // 3 wires; the 2 wires with value 1 get one more stroke for their glow.
    expect(calls.filter((c) => c === 'bezierCurveTo')).toHaveLength(5);
    // Far out: parts are plain boxes, no text.
    calls.length = 0;
    drawScene(ctx, {
      doc: d,
      live,
      inputValues: {},
      view: { k: 0.2, tx: 0, ty: 0 },
      width: 800,
      height: 600,
      dpr: 1,
    });
    expect(calls).not.toContain('fillText');
  });
});
