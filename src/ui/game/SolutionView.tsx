/** The worked solution, read-only: build steps, why it works, common wrong answers, the circuit. */
import { useEffect, useRef, useState } from 'react';
import type { LockedSolution, Netlist } from '../../engine/index.ts';
import { loadSolution } from './contentSource.ts';
import { RichText } from './RichText.tsx';
import { useGame } from './store.ts';

function partName(p: Netlist['parts'][number]): string {
  if (p.type === 'CHIP') return `${p.chip} chip`;
  if (p.type === 'CONST') return `constant ${p.value}`;
  return p.type;
}

/** The reference circuit as text: its parts and its wires. */
function CircuitText({ netlist }: { netlist: Netlist }) {
  return (
    <div className="circuit-text">
      <p>
        <strong>Parts:</strong>{' '}
        {netlist.parts.map((p) => `${p.id} (${partName(p)})`).join(', ') || 'none'}
      </p>
      <p>
        <strong>Wires:</strong>
      </p>
      <ul>
        {netlist.wires.map((w, i) => (
          <li key={i}>
            <code>
              {w.from} → {w.to}
            </code>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SolutionView({
  lockId,
  title,
  onClose,
}: {
  /** Puzzle id, or "<puzzle id>--<section id>" for a boss section. */
  lockId: string;
  title: string;
  onClose: () => void;
}) {
  const bundle = useGame((s) => s.bundle)!;
  const [solution, setSolution] = useState<LockedSolution | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadSolution(bundle, lockId).then(
      (s) => live && setSolution(s),
      (e: unknown) => live && setError((e as Error).message),
    );
    return () => {
      live = false;
    };
  }, [bundle, lockId]);

  // A native modal dialog: focus moves in and stays in, Esc closes it, the page behind is inert,
  // and focus goes back to the button that opened it (DESIGN.md section 12, rule 3).
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current;
    const opener = document.activeElement as HTMLElement | null;
    if (d && typeof d.showModal === 'function' && !d.open) d.showModal();
    return () => opener?.focus?.();
  }, []);

  return (
    <dialog
      ref={box}
      className="modal"
      aria-label="Worked solution"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="modal-box">
        <header className="modal-head">
          <h2>Solution: {title}</h2>
          <button onClick={onClose}>Close</button>
        </header>
        {error && <p className="misconception">{error}</p>}
        {!solution && !error && <p className="note">Loading…</p>}
        {solution && (
          <>
            <h3>Steps</h3>
            <ol>
              {solution.steps.map((s, i) => (
                <li key={i}>
                  <RichText text={s} />
                </li>
              ))}
            </ol>
            <h3>Why it works</h3>
            <p>
              <RichText text={solution.why} />
            </p>
            {solution.gate_count_note && (
              <p>
                <strong>Gate count:</strong> {solution.gate_count_note}
              </p>
            )}
            <h3>Common wrong answers</h3>
            <ul>
              {solution.wrong_answers.map((w, i) => (
                <li key={i}>
                  {w.answers !== undefined ? (
                    <code>
                      {Object.entries(w.answers)
                        .map(([k, v]) => `${k} = ${v}`)
                        .join(', ')}
                    </code>
                  ) : w.program !== undefined ? (
                    <pre className="program-text">{w.program}</pre>
                  ) : (
                    <code>{w.expression ?? w.circuit?.name ?? 'circuit'}</code>
                  )}
                  : {w.why_wrong}
                </li>
              ))}
            </ul>
            {solution.circuit && (
              <>
                <h3>The circuit</h3>
                <CircuitText netlist={solution.circuit} />
                <p className="note">Close this view and build the circuit yourself.</p>
              </>
            )}
            {solution.answers !== undefined && (
              <>
                <h3>The answers</h3>
                <ul>
                  {Object.entries(solution.answers).map(([k, v]) => (
                    <li key={k}>
                      {k}: <code>{v}</code>
                    </li>
                  ))}
                </ul>
                <p className="note">Close this view and fill the worksheet yourself.</p>
              </>
            )}
            {solution.program !== undefined && (
              <>
                <h3>The program</h3>
                <pre className="program-text">{solution.program}</pre>
                <p className="note">Close this view and write the program yourself.</p>
              </>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
