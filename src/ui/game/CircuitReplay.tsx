/**
 * A milestone replay (game designer review #6): after a boss is cleared, the player's own passed
 * circuit runs its clocked test again on screen, two steps a second, so "your CPU runs a
 * program" is something the player watches. The values come from grading the stored circuit
 * again, not from the expected table. Reduced motion shows every step at once.
 */
import { useEffect, useMemo, useState } from 'react';
import { puzzleProgress } from '../../core/progress.ts';
import { grade, type PublicPuzzle } from '../../engine/index.ts';
import { reducedMotion } from '../theme/theme.ts';
import { useGame } from './store.ts';
import { unitOf, unitSpec } from './unit.ts';

const STEP_MS = 500;

export function CircuitReplay({ boss }: { boss: PublicPuzzle }) {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const section = boss.sections?.find((s) => s.replay);
  const netlist = section
    ? puzzleProgress(progress, boss.id, section.id).lastPass?.netlist
    : undefined;
  const rows = useMemo(() => {
    if (!section?.replay || !netlist) return null;
    const unit = unitOf(boss, section.id);
    const spec = unit && unitSpec(unit);
    if (!spec) return null;
    try {
      const r = grade(spec, netlist, { netlists: bundle.netlists });
      return r.tests?.results.map((v) => v.actual) ?? null;
    } catch {
      return null;
    }
  }, [boss, section, netlist, bundle]);
  const all = rows?.length ?? 0;
  const [shown, setShown] = useState(() => (reducedMotion() ? all : 1));
  useEffect(() => {
    if (shown >= all) return;
    const t = setTimeout(() => setShown((n) => n + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [shown, all]);
  if (!section?.replay || !rows || all === 0) return null;
  const pins = section.replay.pins;
  const label = (pin: string, value: number | undefined) =>
    section.replay!.labels?.find((l) => l.pin === pin && l.value === value)?.text;
  const show = (pin: string, value: number | undefined) => {
    if (value === undefined) return '–';
    const width = section.pins?.outputs.find((o) => o.name === pin)?.width ?? 1;
    const text =
      width > 4 ? `${value} (0x${value.toString(16).toUpperCase().padStart(2, '0')})` : `${value}`;
    const name = label(pin, value);
    return name ? `${text} ${name}` : text;
  };
  return (
    <section className="circuit-replay" aria-label="Your circuit runs">
      <h3>{section.replay.title}</h3>
      <p className="note">
        Your own circuit, run again one clock step at a time. Step {Math.min(shown, all)} of {all}.
      </p>
      <table className="truth-table replay-table">
        <thead>
          <tr>
            <th scope="col">Step</th>
            {pins.map((p) => (
              <th scope="col" key={p}>
                {p}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, shown).map((r, i) => (
            <tr key={i} className={i === shown - 1 ? 'current' : undefined}>
              <td>{i + 1}</td>
              {pins.map((p) => (
                <td key={p}>{show(p, r[p])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {shown >= all && !reducedMotion() && (
        <button className="link" onClick={() => setShown(reducedMotion() ? all : 1)}>
          Run it again
        </button>
      )}
    </section>
  );
}
