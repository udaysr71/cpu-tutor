/**
 * A computer: a CPU circuit, 256 bytes of memory and three I/O ports, run one clock cycle at a
 * time by the sequential engine. Programs (World 6) run here; the grader, the step debugger and
 * the content checks all use this one runner.
 *
 * The CPU circuit has these pins:
 *   inputs  CLK, RST, DIN (8)
 *   outputs ADDR (8), DOUT (8), MWE, HALT, and for the viewer PC, IR, SP (8), R0–R3 (8), Z, N, C,
 *           V (optional: the course CPU has it),
 *           T (2: the step of the instruction; 0 = fetch),
 *           ASEL (2) and APUSH (optional: the address select; ASEL = 0 and APUSH = 0 put the PC on
 *           ADDR, anything else is a data access, which the data cache model counts)
 *
 * One cycle: the clock falls; DIN takes the byte at ADDR (the memory answers in the same cycle);
 * the clock rises; then, if MWE was 1, the byte DOUT is written at ADDR.
 *
 * Memory map: 0x00–0xEF RAM (the program starts at 0). 0xF0 reads the switches, 0xF1 writes the
 * LEDs, 0xF2 writes the display. 0xF4–0xF7 are a MAC unit, like the one built in L21-mac but 8
 * bits wide (game designer review #4): a write to F4 sets A; a write to F5 sets B and adds A × B
 * to ACC (wrapping at 256, so signed bytes work too); F6 reads ACC; a write to F7 sets ACC = 0.
 * Other addresses from 0xF0 read 0 and ignore writes.
 */
import type { CompiledCircuit } from './compile.ts';
import { outputsOf, powerUp, settle } from './sequential.ts';
import type { PinValues } from './evaluate.ts';
import { MEMORY_SIZE } from './isa.ts';
import { DataCache, type CacheConfig, type CacheView } from './cache.ts';

export const IO_BASE = 0xf0;

/** From this cycle on, the switches read this value (a test case's input over time). */
export interface SwitchChange {
  cycle: number;
  value: number;
}
export const PORT_SWITCHES = 0xf0;
export const PORT_LEDS = 0xf1;
export const PORT_DISPLAY = 0xf2;
export const PORT_MAC_A = 0xf4;
export const PORT_MAC_B = 0xf5;
export const PORT_MAC_ACC = 0xf6;
export const PORT_MAC_CLR = 0xf7;

/** Pins every CPU circuit must have. */
export const CPU_INPUTS = [
  { name: 'CLK', width: 1 },
  { name: 'RST', width: 1 },
  { name: 'DIN', width: 8 },
];
export const CPU_OUTPUTS = [
  { name: 'ADDR', width: 8 },
  { name: 'DOUT', width: 8 },
  { name: 'MWE', width: 1 },
  { name: 'HALT', width: 1 },
  { name: 'PC', width: 8 },
  { name: 'IR', width: 8 },
  { name: 'SP', width: 8 },
  { name: 'R0', width: 8 },
  { name: 'R1', width: 8 },
  { name: 'R2', width: 8 },
  { name: 'R3', width: 8 },
  { name: 'Z', width: 1 },
  { name: 'N', width: 1 },
  { name: 'C', width: 1 },
  { name: 'T', width: 2 },
];

/** What the viewer shows after a cycle. */
export interface MachineView {
  cycle: number;
  halted: boolean;
  pc: number;
  ir: number;
  sp: number;
  regs: [number, number, number, number];
  flags: { Z: number; N: number; C: number; V: number };
  memory: number[];
  leds: number;
  switches: number;
  display: number | null;
  /** Every value written to the display, in order. */
  shown: number[];
  /** The ACC of the MAC unit (ports F4–F7). */
  mac: number;
  /** The A register of the MAC unit (port F4). */
  macA: number;
  /** The MAC port of the last access in this cycle, or null (architect review 2026-12-10 #10). */
  macPort: number | null;
  /** The data cache model, when the puzzle has one: hits, misses and the line tags. */
  cache: CacheView | null;
  /** Set when the circuit does not settle in a cycle; the machine then stops. */
  fault: string | null;
}

export class Computer {
  private values: Uint8Array;
  private din = 0;
  readonly memory: number[];
  private cycleCount = 0;
  private leds = 0;
  private display: number | null = null;
  private shown: number[] = [];
  private macA = 0;
  private macAcc = 0;
  private macPort: number | null = null;
  private fault: string | null = null;
  private out: PinValues = {};
  /** Snapshots for step back: one per cycle. */
  private history: {
    values: Uint8Array;
    memory: number[];
    din: number;
    leds: number;
    display: number | null;
    shown: number[];
    macA: number;
    macAcc: number;
    macPort: number | null;
    cache: CacheView | null;
  }[] = [];
  private readonly dcache: DataCache | null;

  private readonly cpu: CompiledCircuit;
  /** The switch value and its changes: from each cycle on, the switches read that value. */
  private switches: number;
  private changes: SwitchChange[];

  constructor(
    cpu: CompiledCircuit,
    image: readonly number[],
    switches = 0,
    changes: readonly SwitchChange[] = [],
    cache?: CacheConfig,
  ) {
    this.dcache = cache ? new DataCache(cache) : null;
    this.cpu = cpu;
    this.switches = switches;
    this.changes = [...changes].sort((a, b) => a.cycle - b.cycle);
    this.memory = Array.from({ length: MEMORY_SIZE }, (_, i) =>
      i < IO_BASE ? (image[i] ?? 0) : 0,
    );
    const p = powerUp(cpu, { CLK: 0, RST: 1, DIN: 0 });
    this.values = p.values;
    if (!p.stable) this.fault = 'The CPU does not settle at power-up.';
    this.out = outputsOf(cpu, this.values);
    // One cycle with RST = 1 puts the CPU in its start state.
    this.cycle(1);
    this.cycleCount = 0;
    this.history = [];
  }

  private read(addr: number): number {
    if (addr === PORT_SWITCHES) return this.switchesNow();
    if (addr === PORT_MAC_ACC) return this.macAcc;
    if (addr >= IO_BASE) return 0;
    return this.memory[addr]!;
  }

  private settleTo(inputs: PinValues): boolean {
    const r = settle(this.cpu, this.values, inputs);
    this.out = outputsOf(this.cpu, this.values);
    return r.stable;
  }

  /** One clock cycle. Returns false if the machine is halted or faulted. */
  private cycle(rst: 0 | 1): boolean {
    if (this.fault) return false;
    const fail = (msg: string) => {
      this.fault = msg;
      return false;
    };
    // Clock low: the address settles, then the memory answers.
    if (!this.settleTo({ CLK: 0, RST: rst, DIN: this.din }))
      return fail('The CPU does not settle.');
    const addr = this.out.ADDR!;
    this.din = this.read(addr);
    if (!this.settleTo({ CLK: 0, RST: rst, DIN: this.din }))
      return fail('The CPU does not settle.');
    if (this.out.ADDR !== addr)
      return fail('ADDR changes when DIN changes: the address must not depend on the data read.');
    const write = this.out.MWE === 1 ? { addr, data: this.out.DOUT! } : null;
    // A data access: the CPU's address select picks a register or SP, not the PC (outputs ASEL
    // and APUSH; architect review 2026-12-10 #6). A CPU without them falls back to "ADDR is not
    // the PC". Only RAM goes through the cache.
    const data =
      this.out.ASEL !== undefined
        ? this.out.ASEL !== 0 || this.out.APUSH === 1
        : addr !== this.out.PC;
    if (this.dcache && rst === 0 && data && addr < IO_BASE)
      this.dcache.access(addr, write !== null);
    this.macPort =
      rst === 0 &&
      data &&
      addr >= PORT_MAC_A &&
      addr <= PORT_MAC_CLR &&
      (write || addr === PORT_MAC_ACC)
        ? addr
        : null;
    // Rising edge.
    if (!this.settleTo({ CLK: 1, RST: rst, DIN: this.din }))
      return fail('The CPU does not settle.');
    if (write) {
      if (write.addr === PORT_LEDS) this.leds = write.data;
      else if (write.addr === PORT_MAC_A) this.macA = write.data;
      else if (write.addr === PORT_MAC_B)
        this.macAcc = (this.macAcc + this.macA * write.data) & 0xff;
      else if (write.addr === PORT_MAC_CLR) this.macAcc = 0;
      else if (write.addr === PORT_DISPLAY) {
        this.display = write.data;
        this.shown.push(write.data);
      } else if (write.addr < IO_BASE) this.memory[write.addr] = write.data;
    }
    this.cycleCount++;
    return true;
  }

  /** The switch value in the current cycle. */
  switchesNow(): number {
    let v = this.switches;
    for (const c of this.changes) if (c.cycle <= this.cycleCount) v = c.value;
    return v;
  }

  /** The player flips a switch in the viewer: from now on the switches read this value. */
  setSwitches(value: number): void {
    this.switches = value & 0xff;
    this.changes = this.changes.filter((c) => c.cycle > this.cycleCount);
    this.changes.unshift({ cycle: this.cycleCount, value: this.switches });
  }

  get halted(): boolean {
    return this.out.HALT === 1;
  }

  get cycles(): number {
    return this.cycleCount;
  }

  /** Runs one cycle (keeps a snapshot for back()). */
  step(): void {
    if (this.halted || this.fault) return;
    this.history.push({
      values: this.values.slice(),
      memory: this.memory.slice(),
      din: this.din,
      leds: this.leds,
      display: this.display,
      shown: this.shown.slice(),
      macA: this.macA,
      macAcc: this.macAcc,
      macPort: this.macPort,
      cache: this.dcache?.snapshot() ?? null,
    });
    if (this.history.length > 2000) this.history.shift();
    this.cycle(0);
  }

  /** Runs one instruction: cycles until the CPU is back in its fetch step (IR changes or HALT). */
  stepInstruction(limit = 16): void {
    const start = this.cycleCount;
    do this.step();
    while (!this.halted && !this.fault && this.cycleCount - start < limit && !this.atFetch());
  }

  /** True when the next cycle is a fetch: the address is PC and IR will load. */
  private atFetch(): boolean {
    return this.out.T === 0 || (this.out.T === undefined && this.out.ADDR === this.out.PC);
  }

  /** Steps back one cycle, if a snapshot is left. */
  back(): void {
    const h = this.history.pop();
    if (!h) return;
    this.values = h.values;
    this.memory.splice(0, this.memory.length, ...h.memory);
    this.din = h.din;
    this.leds = h.leds;
    this.display = h.display;
    this.shown = h.shown;
    this.macA = h.macA;
    this.macAcc = h.macAcc;
    this.macPort = h.macPort;
    if (this.dcache && h.cache) this.dcache.restore(h.cache);
    this.fault = null;
    this.cycleCount--;
    this.out = outputsOf(this.cpu, this.values);
  }

  /** Runs until HALT, a fault, or the cycle limit. */
  run(maxCycles: number): void {
    while (!this.halted && !this.fault && this.cycleCount < maxCycles) this.cycle(0);
  }

  view(): MachineView {
    const o = this.out;
    return {
      cycle: this.cycleCount,
      halted: this.halted,
      pc: o.PC ?? 0,
      ir: o.IR ?? 0,
      sp: o.SP ?? 0,
      regs: [o.R0 ?? 0, o.R1 ?? 0, o.R2 ?? 0, o.R3 ?? 0],
      flags: { Z: o.Z ?? 0, N: o.N ?? 0, C: o.C ?? 0, V: o.V ?? 0 },
      memory: this.memory.slice(),
      leds: this.leds,
      switches: this.switchesNow(),
      display: this.display,
      shown: this.shown.slice(),
      mac: this.macAcc,
      macA: this.macA,
      macPort: this.macPort,
      cache: this.dcache?.snapshot() ?? null,
      fault: this.fault,
    };
  }
}
