/**
 * Workbench state (Zustand). The document and its undo history live here; the canvas
 * renders from it and sends edits back through these actions.
 */
import { create } from 'zustand';
import type {
  CircuitDef,
  CriticalPath,
  GradeReport,
  GradeSpec,
  LiveResult,
  Netlist,
} from '../../engine/index.ts';
import { codeDoc, copySelection, pasteClip, readCode, CodeError, type Clip } from './clip.ts';
import type { NumberFormat } from './format.ts';
import {
  addChip,
  addPart,
  connect,
  EMPTY_DOC,
  freeSpot,
  offersPart,
  quickWire,
  removeElements,
  repeatForBits,
  setNodeData,
  stripView,
  type ChipSpec,
  type ConnectRequest,
  type Doc,
  type PartData,
  type PartKind,
} from './doc.ts';
import { wireAll } from './startDoc.ts';

const HISTORY_LIMIT = 200;

/** What the workbench is for: free building, or one puzzle with its rules. */
export interface WorkbenchSetup {
  doc: Doc;
  /** The puzzle's grade spec; null in the sandbox (tests come from the typed expected outputs). */
  spec: GradeSpec | null;
  /** Parts the bin offers: built-in part types and chip names. null = all built-in parts, no chips. */
  allowed: string[] | null;
  /** Chips in the parts bin. */
  chips: ChipSpec[];
  /** Circuits of the chips, by name. */
  library: Record<string, CircuitDef>;
  /** Content netlists the grader may need (references, misconception circuits). */
  netlists: Record<string, Netlist>;
  /** Names of the known mistakes (content/errors.yaml), by error type. */
  errorNames?: Record<string, string>;
}

/** The slowest path of a passed circuit, with the report it belongs to. */
/** One step of the timing strip. */
export interface TraceStep {
  tick: number;
  values: Record<string, number>;
}

/** Most steps the timing strip keeps. */
export const TRACE_LENGTH = 24;

export interface CriticalMark {
  report: GradeReport;
  path: CriticalPath;
}

export interface WorkbenchState extends Omit<WorkbenchSetup, 'doc' | 'errorNames'> {
  doc: Doc;
  errorNames: Record<string, string>;
  past: Doc[];
  future: Doc[];
  /** Current value of each IN node, by node id. Not part of the undo history. */
  inputValues: Record<string, number>;
  /** Width used for new parts from the parts bin. */
  placeWidth: number;
  live: LiveResult | null;
  /** Sequential mode: the values at each step since power-up (the timing strip). */
  trace: TraceStep[];
  /** Expected outputs for a sandbox test run, for example "OUT = A NOR B". */
  expected: string;
  report: GradeReport | null;
  reportError: string | null;
  /** The slowest path; it counts only while critical.report is the current report. */
  critical: CriticalMark | null;
  /** Draw the slowest path on the canvas. */
  showCritical: boolean;
  /** How bus values show: on the canvas, in the panel and in the report. */
  numberFormat: NumberFormat;
  message: string | null;
  /** The clock runs on its own (Run): live regions stay quiet until it stops. */
  running: boolean;
  /** Parts copied with Ctrl+C. Kept when another puzzle opens. */
  clipboard: Clip | null;

  /** Applies an edit and records the previous document for undo. */
  commit: (next: Doc) => void;
  undo: () => void;
  redo: () => void;
  place: (kind: PartKind, position: { x: number; y: number }, value?: number) => void;
  placeChip: (name: string, position: { x: number; y: number }) => void;
  /** Starts a puzzle or the sandbox. Clears history, input values and results. */
  setup: (setup: WorkbenchSetup) => void;
  wire: (c: ConnectRequest) => void;
  quickWireSelected: () => void;
  /** Shift+W: wire every free output of one selected part to the other, in order. */
  wireAllSelected: () => void;
  deleteSelected: () => void;
  /** Shift+R: copy the one selected part for the next bits of its split and merge. */
  repeatSelected: () => void;
  updateData: (id: string, patch: Partial<PartData>) => void;
  toggleInput: (id: string) => void;
  setInputValue: (id: string, value: number) => void;
  /** Selects exactly these parts and wires (not part of the undo history). */
  setSelection: (nodes: readonly string[], edges: readonly string[]) => void;
  /** Moves parts during a drag. The move is recorded once, by beginDrag at drag start. */
  moveNodes: (positions: Record<string, { x: number; y: number }>) => void;
  beginDrag: () => void;
  loadDoc: (doc: Doc) => void;
  setPlaceWidth: (w: number) => void;
  setLive: (live: LiveResult) => void;
  setExpected: (text: string) => void;
  setReport: (
    report: GradeReport | null,
    error?: string | null,
    critical?: CriticalPath | null,
  ) => void;
  /** Sets the switches to these values, by input label. Keeps the report (test playback). */
  showInputs: (values: Record<string, number>) => void;
  setShowCritical: (show: boolean) => void;
  setNumberFormat: (format: NumberFormat) => void;
  setMessage: (message: string | null) => void;
  setRunning: (running: boolean) => void;
  /** Copies the selected parts (not puzzle pins) and the wires between them. */
  copy: () => void;
  /** Pastes the clipboard with its top-left part at `at` (world units). One undo step. */
  paste: (at: { x: number; y: number }) => void;
  /** Copies and pastes the selection, one grid step below and to the right. */
  duplicate: () => void;
  /** Puts the circuit of a share code on the canvas (one undo step). Returns a problem or null. */
  loadCode: (text: string) => string | null;
}

export const useWorkbench = create<WorkbenchState>()((set, get) => ({
  doc: EMPTY_DOC,
  spec: null,
  allowed: null,
  chips: [],
  library: {},
  netlists: {},
  errorNames: {},
  past: [],
  future: [],
  inputValues: {},
  placeWidth: 1,
  live: null,
  trace: [],
  expected: '',
  report: null,
  reportError: null,
  critical: null,
  showCritical: true,
  numberFormat: 'hex',
  message: null,
  running: false,
  clipboard: null,

  commit: (next) => {
    const { doc, past } = get();
    if (next === doc) return;
    set({
      doc: next,
      past: [...past, stripView(doc)].slice(-HISTORY_LIMIT),
      future: [],
      report: null,
      message: null,
    });
  },
  undo: () => {
    const { doc, past, future } = get();
    const prev = past.at(-1);
    if (!prev) return;
    set({ doc: prev, past: past.slice(0, -1), future: [stripView(doc), ...future], report: null });
  },
  redo: () => {
    const { doc, past, future } = get();
    const next = future[0];
    if (!next) return;
    set({ doc: next, past: [...past, stripView(doc)], future: future.slice(1), report: null });
  },
  place: (kind, position, value) => {
    const { doc, placeWidth } = get();
    const width = kind === 'SPLIT' || kind === 'MERGE' ? Math.max(2, placeWidth) : placeWidth;
    const at = freeSpot(doc, position);
    const r = addPart(doc, kind, at, value === undefined ? { width } : { width, value });
    get().commit(r.doc);
  },
  placeChip: (name, position) => {
    const { doc, chips } = get();
    const chip = chips.find((c) => c.name === name);
    if (!chip) return;
    get().commit(addChip(doc, chip, freeSpot(doc, position)).doc);
  },
  setup: (setup) =>
    set({
      ...setup,
      errorNames: setup.errorNames ?? {},
      past: [],
      future: [],
      inputValues: {},
      placeWidth: 1,
      live: null,
      trace: [],
      report: null,
      reportError: null,
      message: null,
    }),
  wire: (c) => get().commit(connect(get().doc, c)),
  quickWireSelected: () => {
    const { doc } = get();
    const sel = doc.nodes.filter((n) => n.selected).map((n) => n.id);
    if (sel.length !== 2) {
      set({ message: 'Select exactly 2 parts to wire them (W).' });
      return;
    }
    const next = quickWire(doc, sel[0]!, sel[1]!);
    if (next === doc) set({ message: 'No free pins of the same width to wire.' });
    else get().commit(next);
  },
  wireAllSelected: () => {
    const { doc } = get();
    const sel = doc.nodes.filter((n) => n.selected).map((n) => n.id);
    if (sel.length !== 2) {
      set({ message: 'Select exactly 2 parts to wire them (Shift+W).' });
      return;
    }
    const next = wireAll(doc, sel[0]!, sel[1]!);
    if (next === doc) set({ message: 'No free pins of the same width to wire.' });
    else get().commit(next);
  },
  repeatSelected: () => {
    const { doc } = get();
    const sel = doc.nodes.filter((n) => n.selected).map((n) => n.id);
    if (sel.length !== 1) {
      set({ message: 'Select exactly 1 part to repeat it for all bits (Shift+R).' });
      return;
    }
    const r = repeatForBits(doc, sel[0]!);
    if ('problem' in r) {
      set({ message: r.problem });
      return;
    }
    get().commit(r.doc);
    set({ message: `Repeated for ${r.ids.length} more bit(s): ${r.ids.join(', ')}.` });
  },
  deleteSelected: () => {
    const { doc } = get();
    const nodes = doc.nodes.filter((n) => n.selected).map((n) => n.id);
    const edges = doc.edges.filter((e) => e.selected).map((e) => e.id);
    if (nodes.length === 0 && edges.length === 0) return;
    const next = removeElements(doc, nodes, edges);
    get().commit(next);
    if (next.nodes.length + nodes.length > doc.nodes.length)
      set({ message: 'Puzzle pins stay on the canvas.' });
  },
  updateData: (id, patch) => get().commit(setNodeData(get().doc, id, patch)),
  toggleInput: (id) => {
    const node = get().doc.nodes.find((n) => n.id === id);
    if (!node) return;
    const v = get().inputValues[id] ?? 0;
    // 1-bit: flip. Wider: count up and wrap.
    get().setInputValue(id, node.data.width === 1 ? 1 - v : (v + 1) % 2 ** node.data.width);
  },
  setInputValue: (id, value) =>
    set({ inputValues: { ...get().inputValues, [id]: value }, report: null }),
  setSelection: (nodes, edges) => {
    const { doc } = get();
    const ns = new Set(nodes);
    const es = new Set(edges);
    // Keep each unchanged object, so the canvas and the simulation see no circuit change.
    const pick = <T extends { id: string; selected?: boolean }>(x: T, on: boolean): T => {
      if (Boolean(x.selected) === on) return x;
      const copy = { ...x };
      if (on) copy.selected = true;
      else delete copy.selected;
      return copy;
    };
    set({
      doc: {
        nodes: doc.nodes.map((n) => pick(n, ns.has(n.id))),
        edges: doc.edges.some((e) => Boolean(e.selected) !== es.has(e.id))
          ? doc.edges.map((e) => pick(e, es.has(e.id)))
          : doc.edges,
      },
    });
  },
  moveNodes: (positions) => {
    const { doc } = get();
    set({
      doc: {
        ...doc,
        nodes: doc.nodes.map((n) => {
          const p = positions[n.id];
          return p && (p.x !== n.position.x || p.y !== n.position.y) ? { ...n, position: p } : n;
        }),
      },
    });
  },
  beginDrag: () => {
    const { doc, past } = get();
    set({ past: [...past, stripView(doc)].slice(-HISTORY_LIMIT), future: [] });
  },
  loadDoc: (doc) => set({ doc, past: [], future: [], inputValues: {}, report: null }),
  setPlaceWidth: (w) => set({ placeWidth: w }),
  setLive: (live) => {
    const time = live.time;
    if (!time || !live.ok) {
      set({ live, trace: [] });
      return;
    }
    // A step back or a power-up drops the later steps; a new step is added at the end.
    const first = time.frames?.[0]?.tick ?? time.tick;
    const trace = [
      ...get().trace.filter((t) => t.tick < first),
      ...(time.frames ?? []),
      { tick: time.tick, values: live.values },
    ].slice(-TRACE_LENGTH);
    // After a step back, the switches show the inputs of that step.
    const inputValues = { ...get().inputValues };
    let moved = false;
    for (const n of get().doc.nodes) {
      const v = time.inputs[n.data.label ?? n.id];
      if (n.data.kind === 'IN' && v !== undefined && (inputValues[n.id] ?? 0) !== v) {
        inputValues[n.id] = v;
        moved = true;
      }
    }
    set(moved ? { live, trace, inputValues } : { live, trace });
  },
  setExpected: (text) => set({ expected: text, report: null }),
  setReport: (report, error = null, critical = null) =>
    set({
      report,
      reportError: error,
      critical: report && critical ? { report, path: critical } : null,
    }),
  showInputs: (values) => {
    const inputValues = { ...get().inputValues };
    for (const n of get().doc.nodes) {
      const v = values[n.data.label ?? n.id];
      if (n.data.kind === 'IN' && v !== undefined) inputValues[n.id] = v;
    }
    set({ inputValues });
  },
  setShowCritical: (show) => set({ showCritical: show }),
  setNumberFormat: (numberFormat) => set({ numberFormat }),
  setMessage: (message) => set({ message }),
  setRunning: (running) => set({ running }),
  copy: () => {
    const { doc, spec } = get();
    const clip = copySelection(doc, spec === null);
    if (clip) set({ clipboard: clip, message: `Copied ${clip.nodes.length} part(s).` });
    else set({ message: 'Select parts to copy them.' });
  },
  paste: (at) => {
    const { doc, clipboard, allowed, spec, chips } = get();
    if (!clipboard) {
      set({ message: 'Nothing to paste. Select parts and press Ctrl+C.' });
      return;
    }
    const r = pasteClip(doc, clipboard, at, (n) => offersPart(n, allowed, spec !== null, chips));
    if (r.problem) set({ message: r.problem });
    else get().commit(r.doc);
  },
  duplicate: () => {
    const { doc, spec } = get();
    const clip = copySelection(doc, spec === null);
    if (!clip) {
      set({ message: 'Select parts to duplicate them.' });
      return;
    }
    const x = Math.min(...clip.nodes.map((n) => n.position.x)) + 40;
    const y = Math.min(...clip.nodes.map((n) => n.position.y)) + 40;
    set({ clipboard: clip });
    get().paste({ x, y });
  },
  loadCode: (text) => {
    const { doc, allowed, spec, chips } = get();
    let code;
    try {
      code = readCode(text);
    } catch (e) {
      if (e instanceof CodeError) return e.message;
      throw e;
    }
    const r = codeDoc(code, doc, (n) => offersPart(n, allowed, spec !== null, chips));
    if ('problem' in r) return r.problem;
    get().commit(r.doc);
    return null;
  },
}));
