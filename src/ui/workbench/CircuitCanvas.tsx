/**
 * The Canvas 2D circuit editor (chosen over React Flow by the renderer benchmark, 2026-12-05).
 * One <canvas> draws the whole circuit; pointer events edit the document in the store.
 *
 * - Drag empty space: pan. Wheel: zoom at the pointer. Shift + drag on empty space: box select.
 * - Click a part or wire: select it (Shift or Ctrl adds). Drag a part: move the selection.
 * - Drag from a pin to a pin: draw a wire. Or tap a pin, then tap another pin (touch, tremor).
 * - Click an input's value: toggle it (or type a bus value).
 * - Double-click an input or output name: rename it.
 * - Keyboard (Workbench.tsx): Space or Enter on a selected input toggles it or opens its value
 *   field; F2 renames it.
 * A hidden list of parts and wires mirrors the canvas for screen readers and UI tests.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  connectProblem,
  endpointOf,
  labelProblem,
  pinsOf,
  type ConnectRequest,
  type Doc,
  type DocNode,
} from './doc.ts';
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
  /** Space or Enter: toggles the selected 1-bit input, or opens the value field of a bus input. */
  activateSelected: () => boolean;
  /** F2: opens the name field of the selected input or output. */
  renameSelected: () => boolean;
  /** Esc: drops a pin chosen by a tap. Returns true when there was one. */
  cancelPending: () => boolean;
}

/** A coarse pointer (touch) gets a larger pin hit area: at least 12 screen px of radius. */
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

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
  /** Where it shows: screen point and zoom, from the view when it opened (a pan closes it). */
  screen: { x: number; y: number; k: number };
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
  /** A pin chosen by a tap with no drag: the next tapped pin gets the wire. */
  const pending = useRef<{ node: DocNode; pin: string; side: 'in' | 'out' } | null>(null);
  /** The same choice as text over the canvas: on a phone the message line is off screen (N3). */
  const [pendingHint, setPendingHint] = useState<string | null>(null);
  // Pinch zoom (accessibility review): the touch points that are down, and the pinch start.
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ dist: number; mid: Point; view: View } | null>(null);
  // Touch select mode: each tap adds a part to the selection, like Shift+click.
  const [multi, setMulti] = useState(false);
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinchState = () => {
    const [a, b] = [...touches.current.values()] as [Point, Point];
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  };
  const doc = useWorkbench((s) => s.doc);
  const live = useWorkbench((s) => s.live);
  const canUndo = useWorkbench((s) => s.past.length > 0);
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
      textScale: useSettings.getState().settings.textSize / 100,
      pending: pending.current
        ? pinPoint(
            st.doc.nodes.find((n) => n.id === pending.current!.node.id) ?? pending.current.node,
            pending.current.pin,
            pending.current.side,
          )
        : null,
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
  const pick = (d: typeof doc, p: Point) =>
    hitTest(d, p, view.current.k, coarse() ? 12 / view.current.k : 0);

  const placeOverlay = (at: Rect) => ({
    ...toScreen(view.current, { x: at.x, y: at.y }),
    k: view.current.k,
  });
  const openValue = (n: DocNode) => {
    const at = controlRect(n)!;
    setOverlay({
      node: n.id,
      mode: 'value',
      at,
      screen: placeOverlay(at),
      draft: String(s().inputValues[n.id] ?? 0),
    });
  };
  const openLabel = (n: DocNode) => {
    const at = { x: n.position.x, y: n.position.y, w: 120, h: 24 };
    setOverlay({
      node: n.id,
      mode: 'label',
      at,
      screen: placeOverlay(at),
      draft: n.data.label ?? n.id,
    });
  };
  const selectedOne = () => {
    const sel = s().doc.nodes.filter((n) => n.selected);
    return sel.length === 1 ? sel[0]! : null;
  };

  useImperativeHandle(
    ref,
    () => ({
      toWorld: clientToWorld,
      fit,
      zoomBy: (f) =>
        setView(zoomAt(view.current, { x: size.current.w / 2, y: size.current.h / 2 }, f)),
      activateSelected: () => {
        const n = selectedOne();
        if (!n || n.data.kind !== 'IN') return false;
        if (n.data.width === 1) s().toggleInput(n.id);
        else openValue(n);
        return true;
      },
      renameSelected: () => {
        const n = selectedOne();
        if (!n || (n.data.kind !== 'IN' && n.data.kind !== 'OUT') || n.data.locked) return false;
        openLabel(n);
        return true;
      },
      cancelPending: () => {
        if (!pending.current) return false;
        pending.current = null;
        setPendingHint(null);
        s().setMessage('Pin choice dropped.');
        request();
        return true;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, local(e));
      if (touches.current.size === 2) {
        // A second finger: stop what the first one started and zoom instead.
        drag.current = null;
        pinch.current = { ...pinchState(), view: view.current };
        request();
        return;
      }
      if (touches.current.size > 2) return;
    }
    const p = clientToWorld({ x: e.clientX, y: e.clientY });
    const st = s();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey || multi;
    const hit = pick(st.doc, p);
    if (pending.current && hit.type !== 'pin') {
      // A tap away from the pins drops the chosen pin.
      pending.current = null;
      setPendingHint(null);
      st.setMessage(null);
      request();
    }
    if (hit.type === 'pin' && pending.current) {
      // Second tap of a tap-tap wire.
      const from = pending.current;
      pending.current = null;
      setPendingHint(null);
      const req = wireRequest(from, hit);
      if (req) {
        const problem = connectProblem(st.doc, req);
        if (problem) st.setMessage(problem);
        else st.wire(req);
      } else if (from.node.id !== hit.node.id || from.pin !== hit.pin)
        st.setMessage('A wire goes from an output pin to an input pin.');
      else st.setMessage(null);
      request();
      return;
    }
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
      else openValue(n);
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
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, local(e));
      const pc = pinch.current;
      if (pc && touches.current.size === 2) {
        const now = pinchState();
        const z = zoomAt(pc.view, pc.mid, now.dist / Math.max(1, pc.dist));
        setView({ ...z, tx: z.tx + now.mid.x - pc.mid.x, ty: z.ty + now.mid.y - pc.mid.y });
        return;
      }
    }
    const d = drag.current;
    const cv = canvas.current!;
    if (!d) {
      // Cursor feedback only.
      const hit = pick(s().doc, clientToWorld({ x: e.clientX, y: e.clientY }));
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
      const hit = pick(s().doc, p);
      const req = hit.type === 'pin' ? wireRequest(d, hit) : null;
      d.ok = req !== null && connectProblem(s().doc, req) === null;
      request();
    } else {
      d.to = p;
      request();
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    touches.current.delete(e.pointerId);
    if (pinch.current) {
      // The pinch ends when its fingers lift; the last finger does nothing more.
      if (touches.current.size === 0) pinch.current = null;
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const st = s();
    if (d.type === 'pan' && !d.moved) st.setSelection([], []);
    else if (d.type === 'move' && !d.moved && !d.additive) st.setSelection([d.clicked], []);
    else if (d.type === 'wire') {
      const p = clientToWorld({ x: e.clientX, y: e.clientY });
      const hit = pick(st.doc, p);
      const req = hit.type === 'pin' ? wireRequest(d, hit) : null;
      if (hit.type === 'pin' && hit.node.id === d.node.id && hit.pin === d.pin) {
        // A tap on a pin with no drag: wait for a tap on the other end.
        pending.current = { node: d.node, pin: d.pin, side: d.side };
        const text = `Pin ${d.node.data.label ?? d.node.id}.${d.pin} chosen. Tap another pin to wire it, or press Esc.`;
        st.setMessage(text);
        setPendingHint(text);
        request();
      } else if (req) {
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
    const hit = pick(s().doc, p);
    if (hit.type !== 'node' || !hit.label) return;
    const n = hit.node;
    if ((n.data.kind !== 'IN' && n.data.kind !== 'OUT') || n.data.locked) return;
    openLabel(n);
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
  const overlayBox = overlay?.screen ?? null;
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));

  return (
    <div className="flow" ref={host}>
      <canvas
        ref={canvas}
        className="circuit-canvas"
        role="application"
        aria-roledescription="circuit editor"
        tabIndex={0}
        aria-label={`Circuit: ${doc.nodes.length} parts, ${doc.edges.length} wires`}
        aria-describedby="canvas-keys"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(e) => {
          drag.current = null;
          touches.current.delete(e.pointerId);
          if (touches.current.size === 0) pinch.current = null;
        }}
        onDoubleClick={onDoubleClick}
      />
      {overlay && overlayBox && (
        <input
          className={`canvas-input ${overlayProblem ? 'bad' : ''}`}
          style={{
            left: overlayBox.x,
            top: overlayBox.y,
            width: Math.max(60, overlay.at.w * overlay.screen.k),
          }}
          title={overlayProblem ?? ''}
          aria-label={`${overlay.mode === 'label' ? 'Name' : 'Value'} of ${
            byId.get(overlay.node)?.data.kind === 'OUT' ? 'output' : 'input'
          } ${byId.get(overlay.node)?.data.label ?? overlay.node}`}
          aria-invalid={overlayProblem ? true : undefined}
          aria-describedby={overlayProblem ? 'canvas-input-problem' : undefined}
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
      {overlay && overlayProblem && overlayBox && (
        <p
          id="canvas-input-problem"
          className="canvas-input-problem"
          style={{ left: overlayBox.x, top: overlayBox.y + 30 }}
        >
          {overlayProblem}
        </p>
      )}
      <p id="canvas-keys" className="sr-only">
        Keys: bracket right and bracket left select the next and the previous part, Shift with
        bracket right adds the next part to the selection. W wires two selected parts. Space or
        Enter toggles a selected input. F2 renames it. Escape clears the selection. Tab leaves the
        canvas. To delete one wire or wire a chosen pin, edit the circuit as text with Alt+Shift+E.
      </p>
      <SelectedPart doc={doc} values={live?.ok ? live.values : null} />
      {pendingHint && (
        <p className="canvas-hint" aria-hidden="true">
          {pendingHint}
        </p>
      )}
      {coarse() && (
        <div className="edit-bar" role="toolbar" aria-label="Edit">
          {/* Undo here too: on a phone the panel with Undo is below the canvas (N4). */}
          <button disabled={!canUndo} onClick={() => s().undo()}>
            Undo
          </button>
          <button aria-pressed={multi} onClick={() => setMulti(!multi)}>
            Select many
          </button>
          {doc.nodes.filter((n) => n.selected).length === 2 && (
            <button onClick={() => s().quickWireSelected()}>Wire</button>
          )}
          <button disabled={!doc.nodes.some((n) => n.selected)} onClick={() => s().duplicate()}>
            Copy
          </button>
          <button
            disabled={!doc.nodes.some((n) => n.selected) && !doc.edges.some((x) => x.selected)}
            onClick={() => s().deleteSelected()}
          >
            Delete
          </button>
        </div>
      )}
      <div className="zoom-controls">
        <button
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() =>
            setView(zoomAt(view.current, { x: size.current.w / 2, y: size.current.h / 2 }, 1.25))
          }
        >
          <span aria-hidden="true">+</span>
        </button>
        <button
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() =>
            setView(zoomAt(view.current, { x: size.current.w / 2, y: size.current.h / 2 }, 0.8))
          }
        >
          <span aria-hidden="true">−</span>
        </button>
        <button
          aria-label="Fit the circuit in view (F)"
          title="Fit the circuit in view (F)"
          onClick={() => fit(1)}
        >
          <span aria-hidden="true">⤢</span>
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
              {live?.ok && byId.get(e.source)
                ? `, ${valueText(live.values[endpointOf(byId.get(e.source)!, e.sourceHandle)])}`
                : ''}
            </li>
          );
        })}
      </ul>
    </div>
  );
});

const valueText = (v: number | undefined) => (v === undefined ? 'no value' : String(v));

/**
 * The selected part, pin by pin: what each pin connects to and its value. For screen reader and
 * keyboard users, and for sighted beginners who ask "what is this pin connected to?".
 */
function SelectedPart({ doc, values }: { doc: Doc; values: Record<string, number> | null }) {
  const sel = doc.nodes.filter((n) => n.selected);
  if (sel.length !== 1) return null;
  const n = sel[0]!;
  const byId = new Map(doc.nodes.map((x) => [x.id, x]));
  const name = (id: string, pin: string) => {
    const x = byId.get(id);
    return x?.data.kind === 'IN' || x?.data.kind === 'OUT' ? (x.data.label ?? id) : `${id}.${pin}`;
  };
  const value = (pin: string) => (values ? valueText(values[endpointOf(n, pin)]) : 'no value');
  const pins = pinsOf(n.data);
  const title =
    n.data.kind === 'CHIP'
      ? `${n.data.label ?? n.id}, ${n.data.chip} chip`
      : `${n.data.label ?? n.id}, ${n.data.kind}`;
  return (
    <section className="selected-part" aria-label="Selected part">
      <h3>{title}</h3>
      <ul>
        {pins.inputs.map((p) => {
          const from = doc.edges.find((e) => e.target === n.id && e.targetHandle === p.id);
          return (
            <li key={`in-${p.id}`}>
              In {p.id}: {from ? `from ${name(from.source, from.sourceHandle)}` : 'not connected'},{' '}
              {value(p.id)}
            </li>
          );
        })}
        {pins.outputs.map((p) => {
          const to = doc.edges.filter((e) => e.source === n.id && e.sourceHandle === p.id);
          return (
            <li key={`out-${p.id}`}>
              Out {p.id}: {value(p.id)},{' '}
              {to.length
                ? `to ${to.map((e) => name(e.target, e.targetHandle)).join(', ')}`
                : 'not connected'}
            </li>
          );
        })}
      </ul>
      {n.data.kind !== 'IN' && n.data.kind !== 'OUT' && (
        <button onClick={() => useWorkbench.getState().repeatSelected()}>
          Repeat for all bits
        </button>
      )}
    </section>
  );
}
