/** The workbench: parts bin, canvas and status panel. */
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { compile, criticalPath, type CriticalPath } from '../../engine/index.ts';
import './workbench.css';
import { CircuitCanvas, type CanvasApi } from './CircuitCanvas.tsx';
import { benchmarkDoc, sandboxSpec, type Doc, type PartKind } from './doc.ts';
import { GRID, snap } from './layout.ts';
import { binOffers, PartsBin } from './PartsBin.tsx';
import { StatusPanel } from './StatusPanel.tsx';
import { useWorkbench } from './store.ts';
import {
  gradeInWorker,
  sendTimeAction,
  useLiveSimulation,
  type GradeResult,
} from './useSimulation.ts';

const KEY_PLACE: Record<string, { kind: PartKind; value?: number }> = {
  i: { kind: 'IN' },
  o: { kind: 'OUT' },
  n: { kind: 'NAND' },
  '0': { kind: 'CONST', value: 0 },
  '1': { kind: 'CONST', value: 1 },
  s: { kind: 'SPLIT' },
  m: { kind: 'MERGE' },
};

/**
 * Shows a test result. After a pass, finds the slowest path to draw. After a fail, sets the
 * switches to the first wrong visible row, so the canvas shows that row.
 */
function showResult(res: GradeResult): void {
  const st = useWorkbench.getState();
  const r = res.report;
  let path: CriticalPath | null = null;
  // A circuit with state has no single slowest path, and one failing row cannot be replayed on
  // its own: its state comes from the rows before it.
  const clocked = st.spec?.tests.mode === 'clocked';
  if (r?.status === 'pass' && !clocked) {
    const c = compile(res.netlist);
    if (c.ok) path = criticalPath(c.circuit);
  }
  st.setReport(r, res.error, path);
  const t = r?.tests;
  if (r && t && !clocked && t.firstFailure !== null && t.firstFailure < r.hiddenFrom)
    st.showInputs(t.results[t.firstFailure]!.inputs);
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
  );
}

export interface WorkbenchProps {
  /** Called after each test run of a puzzle (not in the sandbox), with the document that was tested. */
  onGraded?: (result: GradeResult, doc: Doc) => void;
  /** Extra content at the top of the right-hand panel, for example the puzzle result. */
  panel?: ReactNode;
  /** Help content, below the test block (the hint ladder in a puzzle). */
  help?: ReactNode;
  /** Netlist name for grading, for example the puzzle id. */
  name?: string;
}

export function Workbench({ onGraded, panel, help, name }: WorkbenchProps) {
  const canvas = useRef<CanvasApi>(null);
  const s = useWorkbench.getState;
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  useLiveSimulation();

  // Dev builds only: let a script drive the canvas for the frame-rate check.
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __canvas: canvas, __workbench: useWorkbench });
  }, []);

  // Dev builds only, for the performance check: ?bench=2000 loads 2,000 NAND gates.
  useEffect(() => {
    const n = Number(new URLSearchParams(window.location.search).get('bench'));
    if (import.meta.env.DEV && Number.isInteger(n) && n > 0)
      useWorkbench.getState().loadDoc(benchmarkDoc(Math.min(n, 10000)));
  }, []);

  /** Where a new part goes: at the pointer if it is over the canvas, else the centre of the view. */
  const placeAt = useCallback(
    (kind: PartKind, value?: number) => {
      let screen = pointer.current;
      if (!screen) {
        const r = wrapper.current?.getBoundingClientRect();
        screen = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 };
      }
      const pos = canvas.current?.toWorld(screen) ?? { x: 0, y: 0 };
      const at = { x: snap(pos.x), y: snap(pos.y) };
      if (kind === 'CHIP') return at;
      s().place(kind, at, value);
      return at;
    },
    [s],
  );
  const placeChipAt = useCallback(
    (chip: string) => s().placeChip(chip, placeAt('CHIP')),
    [placeAt, s],
  );

  const runTests = useCallback(async () => {
    const { doc: d, expected, setReport, spec } = s();
    if (spec) {
      const res = await gradeInWorker(d, spec, name);
      showResult(res);
      onGraded?.(res, d);
      return;
    }
    if (!expected.trim()) {
      setReport(null, 'Type the expected outputs first, for example "OUT = A NOR B".');
      return;
    }
    showResult(await gradeInWorker(d, sandboxSpec(d, expected)));
  }, [s, onGraded, name]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && key === 'z' && !e.shiftKey) s().undo();
      else if (ctrl && key === 'c') {
        // With no part selected, leave Ctrl+C to the browser (copying page text).
        if (!s().doc.nodes.some((n) => n.selected)) return;
        s().copy();
      } else if (ctrl && key === 'v') s().paste(placeAt('CHIP'));
      else if (ctrl && key === 'd') s().duplicate();
      else if (ctrl && (key === 'y' || (key === 'z' && e.shiftKey))) s().redo();
      else if (ctrl || e.altKey) return;
      else if (key === 'delete' || key === 'backspace') s().deleteSelected();
      else if (key === 'w' && e.shiftKey) s().wireAllSelected();
      else if (key === 'w') s().quickWireSelected();
      else if (key === 't') void runTests();
      else if (
        key === 'tab' &&
        (e.target === document.body || (e.target as Element).tagName === 'CANVAS')
      ) {
        // Keyboard selection: Tab selects the next part; Shift+Tab
        // adds the next part to the selection, so W can wire two parts with no mouse.
        const nodes = s().doc.nodes;
        if (nodes.length === 0) return;
        const sel = nodes.filter((n) => n.selected).map((n) => n.id);
        const last = sel.length > 0 ? nodes.findIndex((n) => n.id === sel[sel.length - 1]) : -1;
        const next = nodes[(last + 1) % nodes.length]!.id;
        s().setSelection(e.shiftKey ? [...sel.filter((x) => x !== next), next] : [next], []);
        s().setMessage(`Selected: ${nodes.find((n) => n.id === next)!.data.label ?? next}`);
      } else if (key.startsWith('arrow') && s().doc.nodes.some((n) => n.selected)) {
        // Arrow keys move the selected parts by one grid step (Shift: five steps).
        const step = GRID * (e.shiftKey ? 5 : 1);
        const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
        const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
        s().beginDrag();
        s().moveNodes(
          Object.fromEntries(
            s()
              .doc.nodes.filter((n) => n.selected)
              .map((n) => [n.id, { x: n.position.x + dx, y: n.position.y + dy }]),
          ),
        );
      } else if (key === 'f') canvas.current?.fit(2);
      else if ((key === 'b' || key === 'r' || key === 'k') && s().live?.time)
        sendTimeAction(key === 'b' ? 'back' : key === 'r' ? 'reset' : 'tick');
      else if (KEY_PLACE[key] && binOffers(KEY_PLACE[key].kind, s().allowed, s().spec !== null))
        placeAt(KEY_PLACE[key].kind, KEY_PLACE[key].value);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [placeAt, runTests, s]);

  return (
    <div
      className="canvas"
      ref={wrapper}
      onMouseMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })}
      onMouseLeave={() => (pointer.current = null)}
    >
      <PartsBin onPlace={placeAt} onPlaceChip={placeChipAt} />
      <CircuitCanvas ref={canvas} />
      <StatusPanel onRunTests={() => void runTests()} panel={panel} help={help} />
    </div>
  );
}
