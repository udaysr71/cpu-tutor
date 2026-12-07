/**
 * Keeps the live simulation in step with the document: after each change (at most once per
 * animation frame) the worker evaluates the circuit and the store gets the new values.
 */
import { useEffect, useRef } from 'react';
import type {
  GradeReport,
  GradeSpec,
  Netlist,
  PinValues,
  ProgramReport,
  ProgramSpec,
} from '../../engine/index.ts';
import { toNetlist, type Doc } from './doc.ts';
import type { SimRequest, SimResponse } from './simProtocol.ts';
import { createSimWorker } from './simWorker.ts';
import { useWorkbench } from './store.ts';
import { logError } from '../errorLog.ts';

let worker: Worker | null = null;
let nextId = 1;
let latestLive = 0;
const gradeWaiters = new Map<number, (r: Extract<SimResponse, { type: 'grade' }>) => void>();
const programWaiters = new Map<
  number,
  (r: Extract<SimResponse, { type: 'gradeProgram' }>) => void
>();

function getWorker(): Worker {
  if (!worker) {
    worker = createSimWorker();
    // An error inside the engine worker goes to the error log too.
    worker.onerror = (ev) => logError(ev.message || 'Simulation worker error', undefined, 'worker');
    worker.onmessage = (event: MessageEvent<SimResponse>) => {
      const res = event.data;
      if (res.type === 'live') {
        if (res.id === latestLive) useWorkbench.getState().setLive(res.result);
      } else if (res.type === 'gradeProgram') {
        programWaiters.get(res.id)?.(res);
        programWaiters.delete(res.id);
      } else {
        gradeWaiters.get(res.id)?.(res);
        gradeWaiters.delete(res.id);
      }
    };
  }
  return worker;
}

function send(req: SimRequest): void {
  getWorker().postMessage(req);
}

/** Input values by pin name, from IN node values by node id. */
export function inputsByName(doc: Doc, values: Record<string, number>): PinValues {
  const out: PinValues = {};
  for (const n of doc.nodes)
    if (n.data.kind === 'IN') out[n.data.label ?? n.id] = values[n.id] ?? 0;
  return out;
}

/**
 * True if the circuit (not just the layout) differs: other wires, or a part added, removed or edited.
 * Moving a part keeps every node's data object, so a drag is not a circuit change.
 */
export function circuitChanged(prev: Doc | null, next: Doc): boolean {
  if (!prev || prev.edges !== next.edges || prev.nodes.length !== next.nodes.length) return true;
  return next.nodes.some((n, i) => {
    const p = prev.nodes[i]!;
    return p.id !== n.id || p.data !== n.data;
  });
}

/** True if the workbench simulates with state: a clocked puzzle, or the sandbox. */
export function isSequentialBench(): boolean {
  const { spec } = useWorkbench.getState();
  return spec === null || spec.tests.mode === 'clocked';
}

/**
 * The clock input of the workbench: the puzzle's clock pin, else an input labelled CLK.
 * Null if there is none.
 */
export function clockPin(): string | null {
  const { spec, doc } = useWorkbench.getState();
  const name = spec?.tests.clock ?? 'CLK';
  return doc.nodes.some(
    (n) => n.data.kind === 'IN' && n.data.label === name && (n.data.width ?? 1) === 1,
  )
    ? name
    : null;
}

/** Steps back one step, powers the circuit up again, or ticks the clock (sequential mode). */
export function sendTimeAction(action: 'back' | 'reset' | 'tick'): void {
  const clock = action === 'tick' ? clockPin() : null;
  if (action === 'tick' && !clock) return;
  const { doc, inputValues, library } = useWorkbench.getState();
  latestLive = nextId++;
  send({
    type: 'live',
    id: latestLive,
    netlist: toNetlist(doc, 'workbench', library),
    inputs: inputsByName(doc, inputValues),
    sequential: isSequentialBench(),
    action,
    ...(clock ? { clock } : {}),
  });
}

export function useLiveSimulation(): void {
  const doc = useWorkbench((s) => s.doc);
  const inputValues = useWorkbench((s) => s.inputValues);
  const library = useWorkbench((s) => s.library);
  const sent = useRef<{
    doc: Doc;
    inputs: Record<string, number>;
    library: WorkbenchLibrary;
  } | null>(null);
  useEffect(() => {
    const last = sent.current;
    if (
      last &&
      last.inputs === inputValues &&
      last.library === library &&
      !circuitChanged(last.doc, doc)
    ) {
      last.doc = doc;
      return;
    }
    const frame = requestAnimationFrame(() => {
      sent.current = { doc, inputs: inputValues, library };
      latestLive = nextId++;
      send({
        type: 'live',
        id: latestLive,
        netlist: toNetlist(doc, 'workbench', library),
        inputs: inputsByName(doc, inputValues),
        sequential: isSequentialBench(),
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [doc, inputValues, library]);
}

type WorkbenchLibrary = ReturnType<typeof useWorkbench.getState>['library'];

export interface GradeResult {
  report: GradeReport | null;
  error: string | null;
  /** The netlist that was graded, with the chips it uses. */
  netlist: Netlist;
}

/** Grades a document against a spec in the worker, with the workbench's chips and content netlists. */
export function gradeInWorker(doc: Doc, spec: GradeSpec, name = 'workbench'): Promise<GradeResult> {
  const id = nextId++;
  const { library, netlists } = useWorkbench.getState();
  const netlist = toNetlist(doc, name, library);
  return new Promise((resolve) => {
    gradeWaiters.set(id, (r) => resolve({ report: r.report, error: r.error, netlist }));
    send({ type: 'grade', id, netlist, spec, netlists });
  });
}

/** Grades a program off the UI thread (a program runs thousands of clock cycles). */
export function gradeProgramInWorker(
  source: string,
  spec: ProgramSpec,
  netlists: Record<string, Netlist>,
  programs: Record<string, string>,
): Promise<{ report: ProgramReport | null; error: string | null }> {
  const id = nextId++;
  return new Promise((resolve) => {
    programWaiters.set(id, (r) => resolve({ report: r.report, error: r.error }));
    send({ type: 'gradeProgram', id, source, spec, netlists, programs });
  });
}
