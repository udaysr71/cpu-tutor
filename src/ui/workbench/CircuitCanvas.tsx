/**
 * The Canvas 2D circuit editor (chosen over React Flow by the renderer benchmark, 2026-12-05).
 * One <canvas> draws the whole circuit; pointer events edit the document in the store.
 *
 * - Drag empty space: pan. Wheel: zoom at the pointer. Shift + drag on empty space: box select.
 * - Click a part or wire: select it (Shift or Ctrl adds). Drag a part: move the selection.
 * - Drag from a pin to a pin: draw a wire. Click an input's value: toggle it (or type a bus value).
 * - Double-click an input or output name: rename it.
 * A hidden list of parts and wires mirrors the canvas for screen readers and UI tests.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { connectProblem, labelProblem, type ConnectRequest, type DocNode } from './doc.ts';
import { criticalMarks, type CriticalMarks } from './critical.ts';
import { drawScene } from './draw.ts';
import { parseValue } from './format.ts';
import { useTheme } from '../theme/theme.ts';
import { canvasColors, useSettings } from '../theme/settings.ts';
import {
  controlRect,
  fitView,
  hitTest,
  nodesInRect,
  pinPoint,
  snap,
  toScreen,
  toWorld,
  zoomAt,
  type Point,
  type Rect,
  type View,
} from './layout.ts';
import { useWorkbench } from './store.ts';

export interface CanvasApi {
  /** Screen point (client coordinates) to world point. */
  toWorld: (client: Point) => Point;
  /** Shows the whole circuit, not larger than maxZoom. */
  fit: (maxZoom?: number) => void;
  zoomBy: (factor: number) => void;
}

type Drag =
  | { type: 'pan'; start: Point; view: View; moved: boolean }
  | {
      type: 'move';
      start: Point;
      origins: Record<string, Point>;
      moved: boolean;
      /** Clicked part, to select it alone on a click without a move. */
      clicked: string;
      additive: boolean;
    }
  | { type: 'wire'; node: DocNode; pin: string; side: 'in' | 'out'; to: Point; ok: boolean }
  | { type: 'box'; start: Point; to: Point; additive: boolean };

/** An open text box over the canvas: rename a pin, or type a bus input value. */
interface Overlay {
  node: string;
  mode: 'label' | 'value';
  at: Rect;
  draft: string;
}

const CLICK_SLOP = 3;

export const CircuitCanvas = forwardRef<CanvasApi>(function CircuitCanvas(_, ref) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ k: 1, tx: 40, ty: 40 });
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const drag = useRef<Drag | null>(null);
  const frame = useRef(0);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const doc = useWorkbench((s) => s.doc);
  const s = useWorkbench.getState;
  /** The slowest path marks, cached for one (path, doc) pair. */
  const marks = useRef<{ key: unknown[]; value: CriticalMarks } | null>(null);

  const draw = useCallback(() => {
    frame.current = 0;
    const cv = canvas.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const st = s();
    const d = drag.current;
    let critical: CriticalMarks | null = null;
    if (st.showCritical && st.critical && st.critical.report === st.report) {
      const key = [st.critical, st.doc];
      if (!marks.current || marks.current.key.some((x, i) => x !== key[i]))
        marks.current = { key, value: criticalMarks(st.doc, st.critical.path) };
      critical = marks.current.value;
    }
    drawScene(ctx, {
      critical,
      format: st.numberFormat,
      doc: st.doc,
      live: st.live,
      inputValues: st.inputValues,
      view: view.current,
      width: size.current.w,
      height: size.current.h,
      dpr: size.current.dpr,
      colors: canvasColors(useTheme.getState().theme),
      preview:
        d?.type === 'wire' ? { from: pinPoint(d.node, d.pin, d.side)!, to: d.to, ok: d.ok } : null,
      box:
        d?.type === 'box'
          ? { x: d.start.x, y: d.start.y, w: d.to.x - d.start.x, h: d.to.y - d.start.y }
          : null,
    });
    // The view as "k,tx,ty", so UI tests can find a part on the screen.
    const v = view.current;
    cv.dataset.view = `${v.k},${v.tx},${v.ty}`;
    // The parts on the marked slowest path, for UI tests.
    cv.dataset.critical = critical ? [...critical.nodes].sort().join(' ') : '';
  }, [s]);
  const request = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  // Redraw on every store change that is drawn, at most once per frame.
  useEffect(
    () =>
      useWorkbench.subscribe((st, prev) => {
        if (
          st.doc !== prev.doc ||
          st.live !== prev.live ||
          st.inputValues !== prev.inputValues ||
          st.report !== prev.report ||
          st.critical !== prev.critical ||
          st.showCritical !== prev.showCritical ||
          st.numberFormat !== prev.numberFormat
        )
          request();
      }),
    [request],
  );

  // Redraw when the theme changes.
  useEffect(() => useTheme.subscribe(() => request()), [request]);
  useEffect(() => useSettings.subscribe(() => request()), [request]);
  // Redraw once the bundled fonts have loaded, so labels use them.
  useEffect(() => {
    void document.fonts?.ready.then(request);
  }, [request]);

  // Keep the canvas the size of its box, in device pixels.
  useEffect(() => {
    const el = host.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const resize = () => {
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: r.width, h: r.height, dpr };
      cv.width = Math.max(1, Math.round(r.width * dpr));
      cv.height = Math.max(1, Math.round(r.height * dpr));
      request();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    return () => ro.disconnect();
  }, [request]);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  const clientToWorld = useCallback((client: Point): Point => {
    const r = canvas.current!.getBoundingClientRect();
    return toWorld(view.current, { x: client.x - r.left, y: client.y - r.top });
  }, []);
  const setView = useCallback(
    (v: View) => {
      view.current = v;
      request();
    },
    [request],
  );
  const fit = useCallback(
    (maxZoom = 1) => setView(fitView(s().doc, size.current.w, size.current.h, 0.3, maxZoom)),
    [s, setView],
  );
  useImperativeHandle(
    ref,
    () => ({
      toWorld: clientToWorld,
      fit,
      zoomBy: (f) =>
        setView(zoomAt(view.current, { x: size.current.w / 2, y: size.current.h / 2 }, f)),
    }),
    [clientToWorld, fit, setView],
  );

  // A new puzzle or a restored canvas: show the whole circuit once, not larger than 100 %.
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || doc.nodes.length === 0 || size.current.w === 0) return;
    fitted.current = true;
    fit(1);
  }, [doc.nodes.length, fit]);

  // Wheel zoom needs a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      setView(zoomAt(view.current, { x: e.clientX - r.left, y: e.clientY - r.top }, factor));
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, [setView]);

  const wireRequest = (
    a: { node: DocNode; pin: string; side: 'in' | 'out' },
    b: { node: DocNode; pin: string; side: 'in' | 'out' },
  ): ConnectRequest | null => {
    if (a.side === b.side) return null;
    const [out, inp] = a.side === 'out' ? [a, b] : [b, a];
    return {
      source: out.node.id,
      sourceHandle: out.pin,
      target: inp.node.id,
      targetHandle: inp.pin,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    setOverlay(null);
    canvas.current!.setPointerCapture(e.pointerId);
    const p = clientToWorld({ x: e.clientX, y: e.clientY });
    const st = s();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const hit = hitTest(st.doc, p, view.current.k);
    if (hit.type === 'pin') {
      drag.current = {
        type: 'wire',
        node: hit.node,
        pin: hit.pin,
        side: hit.side,
        to: p,
        ok: false,
      };
      request();
      return;
    }
    if (hit.type === 'control') {
      const n = hit.node;
      if (n.data.width === 1) st.toggleInput(n.id);
      else
        setOverlay({
          node: n.id,
          mode: 'value',
          at: controlRect(n)!,
          draft: String(st.inputValues[n.id] ?? 0),
        });
      return;
    }
    if (hit.type === 'node') {
      const id = hit.node.id;
      const selected = st.doc.nodes.filter((n) => n.selected).map((n) => n.id);
      let moving = selected;
      if (additive) {
        const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
        st.setSelection(next, []);
        moving = next.includes(id) ? next : [];
      } else if (!selected.includes(id)) {
        st.setSelection([id], []);
        moving = [id];
      }
      const origins: Record<string, Point> = {};
      for (const n of s().doc.nodes) if (moving.includes(n.id)) origins[n.id] = { ...n.position };
      drag.current = { type: 'move', start: p, origins, moved: false, clicked: id, additive };
      return;
    }
    if (hit.type === 'edge') {
      const sel = st.doc.edges.filter((x) => x.selected).map((x) => x.id);
      const id = hit.edge.id;
      if (additive)
        st.setSelection(
          st.doc.nodes.filter((n) => n.selected).map((n) => n.id),
          sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id],
        );
      else st.setSelection([], [id]);
      return;
    }
    if (additive) drag.current = { type: 'box', start: p, to: p, additive };
    else
      drag.current = {
        type: 'pan',
        start: { x: e.clientX, y: e.clientY },
        view: view.current,
        moved: false,
      };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    const cv = canvas.current!;
    if (!d) {
      // Cursor feedback only.
      const hit = hitTest(s().doc, clientToWorld({ x: e.clientX, y: e.clientY }), view.current.k);
      cv.style.cursor =
        hit.type === 'pin'
          ? 'crosshair'
          : hit.type === 'control'
            ? 'pointer'
            : hit.type === 'none'
              ? 'grab'
              : 'move';
      return;
    }
    const p = clientToWorld({ x: e.clientX, y: e.clientY });
    if (d.type === 'pan') {
      const dx = e.clientX - d.start.x;
      const dy = e.clientY - d.start.y;
      if (Math.abs(dx) + Math.abs(dy) > CLICK_SLOP) d.moved = true;
      setView({ ...d.view, tx: d.view.tx + dx, ty: d.view.ty + dy });
    } else if (d.type === 'move') {
      const dx = p.x - d.start.x;
      const dy = p.y - d.start.y;
      if (!d.moved && Math.hypot(dx, dy) * view.current.k <= CLICK_SLOP) return;
      if (!d.moved) {
        d.moved = true;
        s().beginDrag();
      }
      const next: Record<string, Point> = {};
      for (const [id, o] of Object.entries(d.origins))
        next[id] = { x: snap(o.x + dx), y: snap(o.y + dy) };
      s().moveNodes(next);
    } else if (d.type === 'wire') {
      d.to = p;
      const hit = hitTest(s().doc, p, view.current.k);
      const req = hit.type === 'pin' ? wireRequest(d, hit) : null;
      d.ok = req !== null && connectProblem(s().doc, req) === null;
      request();
    } else {
      d.to = p;
      request();
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const st = s();
    if (d.type === 'pan' && !d.moved) st.setSelection([], []);
    else if (d.type === 'move' && !d.moved && !d.additive) st.setSelection([d.clicked], []);
    else if (d.type === 'wire') {
      const p = clientToWorld({ x: e.clientX, y: e.clientY });
      const hit = hitTest(st.doc, p, view.current.k);
      const req = hit.type === 'pin' ? wireRequest(d, hit) : null;
      if (req) {
        const problem = connectProblem(st.doc, req);
        if (problem) st.setMessage(problem);
        else st.wire(req);
      } else if (hit.type === 'pin')
        st.setMessage('A wire goes from an output pin to an input pin.');
    } else if (d.type === 'box') {
      const ids = nodesInRect(st.doc, {
        x: d.start.x,
        y: d.start.y,
        w: d.to.x - d.start.x,
        h: d.to.y - d.start.y,
      });
      const keep = st.doc.nodes.filter((n) => n.selected).map((n) => n.id);
      st.setSelection([...new Set([...keep, ...ids])], []);
    }
    request();
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = clientToWorld({ x: e.clientX, y: e.clientY });
    const hit = hitTest(s().doc, p, view.current.k);
    if (hit.type !== 'node' || !hit.label) return;
    const n = hit.node;
    if ((n.data.kind !== 'IN' && n.data.kind !== 'OUT') || n.data.locked) return;
    const r = { x: n.position.x, y: n.position.y, w: 120, h: 24 };
    setOverlay({ node: n.id, mode: 'label', at: r, draft: n.data.label ?? n.id });
  };

  const closeOverlay = (commit: boolean) => {
    const o = overlay;
    setOverlay(null);
    if (!o || !commit) return;
    const st = s();
    const node = st.doc.nodes.find((n) => n.id === o.node);
    if (!node) return;
    if (o.mode === 'label') {
      if (o.draft !== (node.data.label ?? node.id) && !labelProblem(st.doc, node.id, o.draft))
        st.updateData(node.id, { label: o.draft });
    } else {
      const v = parseValue(o.draft, node.data.width);
      if (v !== null) st.setInputValue(node.id, v);
    }
  };

  const overlayProblem =
    overlay?.mode === 'label'
      ? labelProblem(s().doc, overlay.node, overlay.draft) &&
        overlay.draft !== (s().doc.nodes.find((n) => n.id === overlay.node)?.data.label ?? '')
        ? labelProblem(s().doc, overlay.node, overlay.draft)
        : null
      : null;
  const overlayBox = overlay ? toScreen(view.current, { x: overlay.at.x, y: overlay.at.y }) : null;
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));

  return (
    <div className="flow" ref={host}>
      <canvas
        ref={canvas}
        className="circuit-canvas"
        role="img"
        tabIndex={0}
        aria-label={`Circuit: ${doc.nodes.length} parts, ${doc.edges.length} wires`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={onDoubleClick}
      />
      {overlay && overlayBox && (
        <input
          className={`canvas-input ${overlayProblem ? 'bad' : ''}`}
          style={{
            left: overlayBox.x,
            top: overlayBox.y,
            width: Math.max(60, overlay.at.w * view.current.k),
          }}
          title={overlayProblem ?? ''}
          autoFocus
          type={overlay.mode === 'value' ? 'number' : 'text'}
          value={overlay.draft}
          onChange={(e) =>
            setOverlay({
              ...overlay,
              draft: overlay.mode === 'label' ? e.target.value.trim() : e.target.value,
            })
          }
          onBlur={() => closeOverlay(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') closeOverlay(true);
            if (e.key === 'Escape') closeOverlay(false);
            e.stopPropagation();
          }}
        />
      )}
      <div className="zoom-controls">
        <button
          title="Zoom in"
          onClick={() =>
            setView(zoomAt(view.current, { x: size.current.w / 2, y: size.current.h / 2 }, 1.25))
          }
        >
          +
        </button>
        <button
          title="Zoom out"
          onClick={() =>
            setView(zoomAt(view.current, { x: size.current.w / 2, y: size.current.h / 2 }, 0.8))
          }
        >
          −
        </button>
        <button title="Fit the circuit in view (F)" onClick={() => fit(1)}>
          ⤢
        </button>
      </div>
      {/* The circuit as text, for screen readers and UI tests. Positions are world units. */}
      <ul className="sr-only" aria-label="Parts on the canvas">
        {doc.nodes.map((n) => (
          <li
            key={n.id}
            className="part-item"
            data-id={n.id}
            data-kind={n.data.kind}
            data-x={n.position.x}
            data-y={n.position.y}
            data-selected={n.selected ? 'true' : undefined}
          >
            {n.data.kind === 'CHIP' ? `${n.data.chip} chip` : n.data.kind} {n.data.label ?? n.id}
          </li>
        ))}
      </ul>
      <ul className="sr-only" aria-label="Wires on the canvas">
        {doc.edges.map((e) => {
          const name = (id: string, pin: string) => {
            const n = byId.get(id);
            return n?.data.kind === 'IN' || n?.data.kind === 'OUT'
              ? (n.data.label ?? id)
              : `${id}.${pin}`;
          };
          return (
            <li
              key={e.id}
              className="wire-item"
              data-id={e.id}
              data-selected={e.selected ? 'true' : undefined}
            >
              {name(e.source, e.sourceHandle)} → {name(e.target, e.targetHandle)}
            </li>
          );
        })}
      </ul>
    </div>
  );
});
