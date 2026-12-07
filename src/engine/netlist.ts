/**
 * Netlist format, version 1.
 *
 * A netlist is a circuit as data: named pins, parts and wires.
 * The JSON schema for this format is schemas/netlist.schema.json.
 *
 * Endpoints in wires are strings:
 *   - "A"        a pin of the circuit itself (an input or an output pin)
 *   - "n1.out"   pin "out" of the part with id "n1"
 *
 * Built-in parts and their pins:
 *   - NAND  (width w, default 1): inputs a, b; output out. Bitwise NAND.
 *   - CONST (width w, value v):   output out.
 *   - SPLIT (width w):            input in (w bits); outputs o0 … o(w-1) (1 bit each). o0 is the low bit.
 *   - MERGE (width w):            inputs i0 … i(w-1) (1 bit each); output out (w bits). i0 is the low bit.
 *   - CHIP  (chip name):          the pins of the packed chip from the `chips` library.
 *
 * Packed chips live in the top-level `chips` library. A chip body can use other chips
 * from the same library, but a chip must never contain itself.
 */

export const NETLIST_FORMAT = 'cpu-tutor/netlist';
export const NETLIST_VERSION = 1;

/** Widest bus the engine supports. Values are held in 32-bit unsigned numbers. */
export const MAX_WIDTH = 32;

/** Identifier rule for pin names, part ids and chip names. */
export const IDENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface PinDef {
  name: string;
  width: number;
}

export interface NandPart {
  id: string;
  type: 'NAND';
  width?: number;
}

export interface ConstPart {
  id: string;
  type: 'CONST';
  width?: number;
  value: number;
}

export interface SplitPart {
  id: string;
  type: 'SPLIT';
  width: number;
}

export interface MergePart {
  id: string;
  type: 'MERGE';
  width: number;
}

export interface ChipPart {
  id: string;
  type: 'CHIP';
  chip: string;
}

export type Part = NandPart | ConstPart | SplitPart | MergePart | ChipPart;
export type PartType = Part['type'];

export interface Wire {
  from: string;
  to: string;
}

/** The body of a circuit: used for the top-level netlist and for each packed chip. */
export interface CircuitDef {
  inputs: PinDef[];
  outputs: PinDef[];
  parts: Part[];
  wires: Wire[];
}

export interface Netlist extends CircuitDef {
  format: typeof NETLIST_FORMAT;
  version: typeof NETLIST_VERSION;
  name: string;
  /** Packed chips that parts of type CHIP can use, by chip name. */
  chips?: Record<string, CircuitDef>;
}

export type NetlistErrorCode =
  | 'bad-format'
  | 'bad-name'
  | 'bad-width'
  | 'bad-const'
  | 'duplicate-name'
  | 'unknown-part-type'
  | 'unknown-chip'
  | 'recursive-chip'
  | 'bad-endpoint'
  | 'wrong-direction'
  | 'width-mismatch'
  | 'multiple-drivers'
  | 'unconnected-input'
  | 'unconnected-output'
  | 'combinational-loop';

export interface NetlistError {
  code: NetlistErrorCode;
  /** The circuit the error is in: the netlist name, or the chip name. */
  circuit: string;
  message: string;
  /** Part ids, endpoints or part paths that the error is about. */
  refs: string[];
}

export function isValidWidth(width: unknown): width is number {
  return typeof width === 'number' && Number.isInteger(width) && width >= 1 && width <= MAX_WIDTH;
}

/** Width of a part, with the default of 1 where the type allows it. */
export function partWidth(part: NandPart | ConstPart | SplitPart | MergePart): number {
  return part.width ?? 1;
}
