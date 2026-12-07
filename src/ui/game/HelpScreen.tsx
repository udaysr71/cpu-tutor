/**
 * Offline help pages: a searchable reference of the built-in parts,
 * the keyboard shortcuts, the instruction set of the course CPU and its memory map. It ships with
 * the app, so it works with no network. Terms are in the Codex.
 */
import { useState } from 'react';
import { INSTRUCTIONS, hex2 } from '../../engine/index.ts';
import { SHORTCUTS } from '../workbench/StatusPanel.tsx';
import { ScreenHeader } from './ScreenHeader.tsx';
import { useGame } from './store.ts';

const PARTS: [string, string][] = [
  [
    'NAND',
    'Inputs a and b, output out. out = 0 only when a and b are both 1. It can be up to 32 bits wide: each bit is its own NAND.',
  ],
  ['CONST', 'A fixed value of 0 or 1 (or a bus value) on its output.'],
  ['SPLIT', 'One bus input; one 1-bit output per bit. o0 is the lowest bit.'],
  ['MERGE', 'One 1-bit input per bit; one bus output. i0 is the lowest bit.'],
  ['IN / OUT', 'The pins of the puzzle. Click an input to change its value.'],
  ['Chip', 'A circuit that you passed and packed. It keeps the pins of its puzzle.'],
];

const PROGRAM_KEYS: [string, string][] = [
  ['S', 'Run one instruction'],
  ['C', 'Run one clock cycle'],
  ['B', 'Step back one cycle'],
  ['R', 'Load the program again'],
  ['T', 'Run tests'],
  ['Ctrl+Enter', 'Check a worksheet'],
];

const SHAPE: Record<string, string> = {
  rr: 'rd, rs',
  r: 'rd',
  ri: 'rd, n',
  addr: 'addr',
  ld: 'rd, [rs]',
  st: '[rd], rs',
  none: '',
};

export function HelpScreen() {
  const open = useGame((s) => s.open);
  const [q, setQ] = useState('');
  const match = (...texts: string[]) =>
    q.trim() === '' || texts.some((t) => t.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <main className="map help-screen">
      <ScreenHeader title="Help">
        <button onClick={() => open({ kind: 'codex' })}>Codex</button>
      </ScreenHeader>
      <label className="codex-search">
        Search the help
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="For example: CALL"
        />
      </label>
      <section aria-label="Parts">
        <h2>Parts</h2>
        <dl>
          {PARTS.filter(([n, d]) => match(n, d)).map(([n, d]) => (
            <div key={n}>
              <dt>{n}</dt>
              <dd>{d}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-label="Keyboard">
        <h2>Keyboard: circuits</h2>
        <table className="level-table">
          <tbody>
            {SHORTCUTS.filter(([k, d]) => match(k, d)).map(([k, d]) => (
              <tr key={k}>
                <td>
                  <kbd>{k}</kbd>
                </td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2>Keyboard: programs and worksheets</h2>
        <table className="level-table">
          <tbody>
            {PROGRAM_KEYS.filter(([k, d]) => match(k, d)).map(([k, d]) => (
              <tr key={k}>
                <td>
                  <kbd>{k}</kbd>
                </td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section aria-label="Instruction set">
        <h2>Instruction set of your CPU</h2>
        <p className="note">
          Byte 0: opcode in bits 7–4, rd in bits 3–2, rs in bits 1–0. LDI, the jumps and CALL have a
          second byte. ALU instructions and CMP set Z, N and C.
        </p>
        <table className="level-table">
          <thead>
            <tr>
              <th>Instruction</th>
              <th>First byte</th>
              <th>Bytes</th>
            </tr>
          </thead>
          <tbody>
            {INSTRUCTIONS.filter((i) => match(i.mnemonic, SHAPE[i.shape]!)).map((i) => (
              <tr key={i.mnemonic}>
                <td className="val">
                  {i.mnemonic} {SHAPE[i.shape]}
                </td>
                <td className="val">{hex2(i.byte)}</td>
                <td>{i.shape === 'ri' || i.shape === 'addr' ? 2 : 1}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2>Memory map</h2>
        <p>
          00–EF: RAM (the program starts at 00; the stack grows down from F0). F0: switches (read).
          F1: LEDs (write). F2: display (write).
        </p>
      </section>
    </main>
  );
}
