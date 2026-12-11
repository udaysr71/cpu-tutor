/**
 * The goal truth table: always on screen in a puzzle. It shows the
 * visible test rows: inputs, "Want" (from the puzzle) and "You" (from your circuit now), a tick
 * per matching row, and a lit row for the current switch values. Click a row to set the switches.
 * Both columns come from the engine: buildVectors for "Want", compile + evaluate for "You".
 * Only for small tables of pins up to 8 bits; wide puzzles keep the report alone. Bus values
 * show in the chosen number format.
 * A clocked puzzle (World 3) shows its steps in time order, with a step column; "You" runs your
 * circuit through the steps from power-up, as the grader does.
 */
import { useMemo } from 'react';
import {
  buildVectors,
  compile,
  evaluate,
  isSequential,
  sequentialBehavior,
  type PinValues,
} from '../../engine/index.ts';
import { toNetlist } from './doc.ts';
import { formatValue } from './format.ts';
import { useWorkbench } from './store.ts';

const MAX_ROWS = 16;
const MAX_STEPS = 24;

export function GoalTable() {
  const spec = useWorkbench((s) => s.spec);
  const netlists = useWorkbench((s) => s.netlists);
  const doc = useWorkbench((s) => s.doc);
  const library = useWorkbench((s) => s.library);
  const inputValues = useWorkbench((s) => s.inputValues);
  const setInputValue = useWorkbench((s) => s.setInputValue);
  const report = useWorkbench((s) => s.report);
  const format = useWorkbench((s) => s.numberFormat);

  const rows = useMemo(() => {
    if (!spec) return null;
    const pins = [...spec.pins.inputs, ...spec.pins.outputs];
    if (pins.some((p) => p.width > 8)) return null;
    try {
      const { vectors, hiddenFrom } = buildVectors(spec, { netlists });
      const visible = vectors.slice(0, hiddenFrom);
      const max = isSequential(spec) ? MAX_STEPS : MAX_ROWS;
      return visible.length > 0 && visible.length <= max ? visible : null;
    } catch {
      return null;
    }
  }, [spec, netlists]);

  // Your circuit on every row. Null while the circuit does not compile.
  const yours = useMemo(() => {
    if (!rows || !spec) return null;
    try {
      const c = compile(toNetlist(doc, 'goal', library), { sequential: isSequential(spec) });
      if (!c.ok) return null;
      const names = c.circuit.inputs
        .map((p) => p.name)
        .sort()
        .join();
      if (
        names !==
        spec.pins.inputs
          .map((p) => p.name)
          .sort()
          .join()
      )
        return null;
      if (isSequential(spec)) {
        const b = sequentialBehavior(c.circuit, spec.tests.clock);
        return rows.map((r) => b.run(r.inputs));
      }
      return rows.map((r) => evaluate(c.circuit, r.inputs));
    } catch {
      return null;
    }
  }, [rows, spec, doc, library]);

  if (!rows || !spec) return null;
  // A clock pin is not a column: each row is one clock cycle.
  const ins = spec.pins.inputs.map((p) => p.name).filter((n) => n !== spec.tests.clock);
  const outs = spec.pins.outputs.map((p) => p.name);
  // Switch value of each input pin, by pin name.
  const idOf = (name: string) =>
    doc.nodes.find((n) => n.data.kind === 'IN' && n.data.label === name)?.id;
  const now: PinValues = Object.fromEntries(
    ins.map((name) => [name, inputValues[idOf(name) ?? ''] ?? 0]),
  );
  const clocked = isSequential(spec);
  const width = new Map([...spec.pins.inputs, ...spec.pins.outputs].map((p) => [p.name, p.width]));
  const show = (name: string, v: number | undefined) =>
    v === undefined
      ? '·'
      : width.get(name) === 1
        ? String(v)
        : formatValue(v, width.get(name)!, format);
  const matches = yours?.map((y, i) =>
    outs.every((o) => !(o in rows[i]!.expected) || y[o] === rows[i]!.expected[o]),
  );
  const done = matches?.filter(Boolean).length ?? 0;

  return (
    <section className="goal" aria-label="Goal truth table">
      <div className="goal-head">
        <h2>Goal</h2>
        <span className="goal-count">
          {yours
            ? `${done} of ${rows.length} ${clocked ? 'steps' : 'rows'} match`
            : 'Wire your circuit'}
        </span>
      </div>
      <table className="goal-table">
        <thead>
          <tr>
            <th>
              <span className="sr-only">Set inputs</span>
            </th>
            {clocked && (
              <th
                title={
                  spec.tests.clock
                    ? 'Clock cycle: each row ends with a rising edge of the clock'
                    : 'Step: the rows run in this order'
                }
              >
                t
              </th>
            )}
            {ins.map((n) => (
              <th key={n}>{n}</th>
            ))}
            <th className="sep">Want</th>
            <th>You</th>
            <th aria-label="Match" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const lit = !clocked && ins.every((n) => r.inputs[n] === now[n]);
            const ok = matches?.[i];
            // The first wrong row of the last test run (the switches show it).
            const wrong = report?.tests?.firstFailure === i && i < report.hiddenFrom;
            return (
              <tr
                key={i}
                className={`${lit ? 'lit' : ''} ${ok === true ? 'ok' : ok === false ? 'no' : ''} ${wrong ? 'first-wrong' : ''}`}
                aria-current={wrong ? 'true' : undefined}
                onClick={() =>
                  ins.forEach((n) => {
                    const id = idOf(n);
                    if (id) setInputValue(id, r.inputs[n]!);
                  })
                }
                title="Set the inputs to this row"
              >
                <td className="row-set">
                  <button
                    type="button"
                    className={lit ? 'now' : ''}
                    aria-label={`Set the inputs to row ${i + 1}${lit ? ' (the inputs show this row now)' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      ins.forEach((n) => {
                        const id = idOf(n);
                        if (id) setInputValue(id, r.inputs[n]!);
                      });
                    }}
                  >
                    <span aria-hidden="true">{lit ? '▶' : '▷'}</span>
                  </button>
                </td>
                {clocked && <td className="step">{i}</td>}
                {ins.map((n) => (
                  <td key={n}>{show(n, r.inputs[n])}</td>
                ))}
                <td className="sep">{outs.map((o) => show(o, r.expected[o])).join(' ')}</td>
                <td>{yours ? outs.map((o) => show(o, yours[i]![o])).join(' ') : '–'}</td>
                <td className="mark">{ok === true ? '✓' : ok === false ? '✕' : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {outs.length > 1 && <p className="bin-note">Columns: {outs.join(', ')}</p>}
    </section>
  );
}
