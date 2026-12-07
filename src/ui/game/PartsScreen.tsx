/**
 * The parts bin: every chip you built, with
 * its NAND count and depth, the puzzle's star targets, and tools to save it as a .chip.json file
 * or open it in the sandbox. A chip file opens in the sandbox too; it never adds a chip to the
 * parts bin (chips come only from passed puzzles).
 */
import { useRef, useState } from 'react';
import { chipNetlist } from '../../core/chips.ts';
import { compile, type Netlist } from '../../engine/index.ts';
import { download } from './download.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { useGame } from './store.ts';

export function PartsScreen() {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  const file = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const chips = Object.values(progress.chips).sort((a, b) => (a.name < b.name ? -1 : 1));
  const openFile = async (f: File) => {
    try {
      const n = JSON.parse(await f.text()) as Netlist;
      if (n.format !== 'cpu-tutor/netlist') throw new Error('This is not a chip file.');
      const c = compile(n, { sequential: true });
      if (!c.ok) throw new Error(c.errors[0]?.message ?? 'The circuit has errors.');
      open({ kind: 'sandbox', netlist: n });
    } catch (e) {
      setNote(`The file did not open: ${(e as Error).message}`);
    }
  };
  return (
    <main className="map parts-screen">
      <ScreenHeader title="Parts bin">
        <button onClick={() => file.current?.click()}>Open a chip file</button>
      </ScreenHeader>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void openFile(f);
        }}
      />
      {note && <p className="bad">{note}</p>}
      {chips.length === 0 && (
        <p className="note">Pass a puzzle and pack its chip to fill the bin.</p>
      )}
      <table className="level-table parts-table" aria-label="Your chips">
        <thead>
          <tr>
            <th>Chip</th>
            <th>NAND</th>
            <th>Depth</th>
            <th>Targets (1, 2, 3 stars)</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {chips.map((chip) => {
            const n = chipNetlist(chip);
            const c = compile(n, { sequential: true });
            const p = bundle.puzzles.find((x) => x.id === chip.puzzle);
            const gates = p?.stars?.gates;
            return (
              <tr key={chip.name}>
                <td>
                  <b>{chip.name}</b>
                  {chip.loaner ? ' (loaner)' : ''}
                  <br />
                  <span className="note">{p?.title ?? chip.puzzle}</span>
                </td>
                <td className="val">{c.ok ? c.circuit.gateCount : '?'}</td>
                <td className="val">{c.ok && c.circuit.loopGates === 0 ? c.circuit.depth : '–'}</td>
                <td>{gates ? `≤ ${gates.join(', ')} NAND` : 'none'}</td>
                <td>
                  <button
                    onClick={() => download(`${chip.name}.chip.json`, JSON.stringify(n, null, 2))}
                  >
                    Save file
                  </button>{' '}
                  <button onClick={() => open({ kind: 'sandbox', netlist: n })}>
                    Open in sandbox
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </main>
  );
}
