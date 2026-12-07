/// <reference lib="webworker" />
/**
 * Runs the engine off the UI thread .
 * Same engine as tests and the content build; this file only passes messages.
 */
import { grade, gradeProgram, GradeSpecError, LiveSimulator } from '../../engine/index.ts';
import type { SimRequest, SimResponse } from './simProtocol.ts';

const live = new LiveSimulator();
const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<SimRequest>) => {
  const req = event.data;
  let res: SimResponse;
  if (req.type === 'live') {
    res = {
      type: 'live',
      id: req.id,
      result: live.run(req.netlist, req.inputs, {
        sequential: req.sequential,
        ...(req.action ? { action: req.action } : {}),
        ...(req.clock ? { clock: req.clock } : {}),
      }),
    };
  } else if (req.type === 'gradeProgram') {
    try {
      res = {
        type: 'gradeProgram',
        id: req.id,
        report: gradeProgram(req.spec, req.source, {
          netlists: req.netlists,
          programs: req.programs,
        }),
        error: null,
      };
    } catch (e) {
      const message =
        e instanceof GradeSpecError ? e.message : `Unexpected error: ${(e as Error).message}`;
      res = { type: 'gradeProgram', id: req.id, report: null, error: message };
    }
  } else {
    try {
      res = {
        type: 'grade',
        id: req.id,
        report: grade(req.spec, req.netlist, { netlists: req.netlists }),
        error: null,
      };
    } catch (e) {
      const message =
        e instanceof GradeSpecError ? e.message : `Unexpected error: ${(e as Error).message}`;
      res = { type: 'grade', id: req.id, report: null, error: message };
    }
  }
  scope.postMessage(res);
};
