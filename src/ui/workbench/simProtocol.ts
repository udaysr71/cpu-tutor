/** Messages between the workbench and the simulation worker. */
import type {
  GradeReport,
  GradeSpec,
  LiveResult,
  Netlist,
  PinValues,
  ProgramReport,
  ProgramSpec,
} from '../../engine/index.ts';

export type SimRequest =
  | {
      type: 'live';
      id: number;
      netlist: Netlist;
      inputs: PinValues;
      /** Keep a state between runs (clocked puzzles and the sandbox). */
      sequential: boolean;
      action?: 'back' | 'reset' | 'tick';
      clock?: string;
    }
  | {
      type: 'grade';
      id: number;
      netlist: Netlist;
      spec: GradeSpec;
      /** Content netlists the spec names (references, misconception circuits). */
      netlists: Record<string, Netlist>;
    }
  | {
      type: 'gradeProgram';
      id: number;
      source: string;
      spec: ProgramSpec;
      netlists: Record<string, Netlist>;
      programs: Record<string, string>;
    };

export type SimResponse =
  | { type: 'live'; id: number; result: LiveResult }
  | { type: 'grade'; id: number; report: GradeReport | null; error: string | null }
  | { type: 'gradeProgram'; id: number; report: ProgramReport | null; error: string | null };
