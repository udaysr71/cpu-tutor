/**
 * Time tools for circuits with state (World 3): a step counter, step back, power up again, and
 * a timing strip of the pins over the last steps. Each change of an input switch is one step.
 */
import { motionReduced } from '../theme/settings.ts';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { formatValue } from './format.ts';
import { useWorkbench, type TraceStep } from './store.ts';
import { clockPin, sendTimeAction } from './useSimulation.ts';

/** Chips whose output Q is a stored state; the strip shows it below the pins. */
const STATE_CHIPS = new Set(['SR', 'DLATCH', 'DFF', 'DFFE', 'REG8']);

/** Clock speeds for Run, in ticks per second. */
const SPEEDS = [1, 2, 5, 10];

const CELL = 14;
const ROW = 18;

/** One row of the strip: a wave for a 1-bit pin, value cells for a bus. */
function Wave({
  name,
  width,
  trace,
  clock,
}: {
  name: string;
  width: number;
  trace: TraceStep[];
  clock: boolean;
}) {
  const format = useWorkbench((s) => s.numberFormat);
  const w = trace.length * CELL;
  if (width === 1) {
    const y = (t: TraceStep) => ((t.values[name] ?? 0) === 1 ? 3 : ROW - 3);
    let d = '';
    trace.forEach((t, i) => {
      d += `${i === 0 ? 'M' : 'L'}${i * CELL},${y(t)} L${(i + 1) * CELL},${y(t)} `;
    });
    // A clock row marks each rising edge with a small arrow head.
    const edges = clock
      ? trace.flatMap((t, i) =>
          i > 0 && t.values[name] === 1 && trace[i - 1]!.values[name] === 0 ? [i * CELL] : [],
        )
      : [];
    return (
      <svg className={`wave${clock ? ' clock' : ''}`} width={w} height={ROW} aria-hidden="true">
        <path d={d} />
        {edges.map((x) => (
          <polygon key={x} className="edge" points={`${x - 3},9 ${x + 3},9 ${x},5`} />
        ))}
      </svg>
    );
  }
  return (
    <svg className="wave bus" width={w} height={ROW} aria-hidden="true">
      {trace.map((t, i) => {
        const v = t.values[name];
        const same = i > 0 && trace[i - 1]!.values[name] === v;
        return (
          <g key={t.tick}>
            {!same && <line x1={i * CELL} x2={i * CELL} y1={3} y2={ROW - 3} />}
            {!same && (
              <text x={i * CELL + 2} y={ROW - 5}>
                {formatValue(v, width, format)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Lamps for 1-bit outputs, such as a traffic light, that follow the outputs as time steps. */
function Lamps() {
  const lamps = useWorkbench((s) => s.spec?.lamps);
  const values = useWorkbench((s) => s.live?.values);
  if (!lamps) return null;
  return (
    <div className="lamps" role="group" aria-label="Lamps">
      {lamps.map((l) => {
        const on = values?.[l.pin] === 1;
        return (
          <span
            key={l.pin}
            className={`lamp ${l.color}${on ? ' on' : ''}`}
            role="img"
            aria-label={`${l.pin}: ${on ? 'on' : 'off'}`}
          />
        );
      })}
    </div>
  );
}

export function TimePanel() {
  const time = useWorkbench((s) => s.live?.time);
  const trace = useWorkbench((s) => s.trace);
  const pins = useWorkbench(
    useShallow((s) => [
      ...s.doc.nodes
        .filter((n) => n.data.kind === 'IN' || n.data.kind === 'OUT')
        .map((n) => `${n.data.kind}:${n.data.label ?? n.id}:${n.data.width ?? 1}`),
      // The state of each memory chip (a flip-flop, a latch, a register), as "f0.Q".
      ...s.doc.nodes.flatMap((n) => {
        const chip = n.data.kind === 'CHIP' ? n.data.chip : undefined;
        if (!chip || !STATE_CHIPS.has(chip)) return [];
        const q = s.library[chip]?.outputs.find((p) => p.name === 'Q');
        return q ? [`STATE:${n.id}.Q:${q.width}`] : [];
      }),
    ]),
  );
  // Shared through the store, so the live regions of the editor stay quiet while the clock
  // runs (accessibility review N1).
  const running = useWorkbench((s) => s.running);
  const setRunning = (on: boolean) => {
    const st = useWorkbench.getState();
    st.setRunning(on);
    if (on) return;
    // One summary when Run stops, in place of a stream of announcements.
    const v = st.live?.values ?? {};
    const outs = st.doc.nodes
      .filter((n) => n.data.kind === 'OUT')
      .map((n) => `${n.data.label ?? n.id} = ${v[n.data.label ?? n.id] ?? 'no value'}`);
    st.setMessage(
      `Stopped at step ${st.live?.time?.tick ?? 0}.${outs.length ? ` ${outs.join(', ')}.` : ''}`,
    );
  };
  useEffect(() => () => useWorkbench.getState().setRunning(false), []);
  const [speed, setSpeed] = useState(2);
  const clock = time ? clockPin() : null;
  const stable = time?.stable ?? true;
  // Run: tick the clock at the chosen speed. The timer only paces the view; it decides nothing.
  useEffect(() => {
    if (!running || !clock || !stable) return;
    // With less motion, the clock blinks at most twice a second.
    const timer = setInterval(
      () => sendTimeAction('tick'),
      1000 / (motionReduced() ? Math.min(speed, 2) : speed),
    );
    return () => clearInterval(timer);
  }, [running, clock, stable, speed]);
  if (!time) return null;
  return (
    <section className="time-panel" aria-label="Time">
      <h2>Time</h2>
      <Lamps />
      <div className="row">
        <span className="tick" aria-live={running ? 'off' : 'polite'}>
          Step {time.tick}
        </span>
        <button
          onClick={() => sendTimeAction('back')}
          disabled={time.tick === 0}
          title="Step back (B)"
        >
          Step back
        </button>
        <button onClick={() => sendTimeAction('reset')} title="Power up again (R)">
          Reset
        </button>
      </div>
      {clock && (
        <div className="row clock-row">
          <button
            className="primary"
            onClick={() => sendTimeAction('tick')}
            title={`Tick ${clock}: it rises, then falls (K)`}
          >
            Tick {clock}
          </button>
          <button onClick={() => setRunning(!running)} aria-pressed={running}>
            {running ? 'Stop' : 'Run'}
          </button>
          <label className="speed">
            Speed
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {SPEEDS.map((v) => (
                <option key={v} value={v}>
                  {v} Hz
                </option>
              ))}
            </select>
          </label>
          {motionReduced() && speed > 2 && <span className="note">Less motion: at most 2 Hz.</span>}
        </div>
      )}
      {!time.stable && (
        <p className="bad oscillates" role="status">
          The circuit does not settle: its outputs change all the time (it oscillates).
        </p>
      )}
      <p className="note">
        Each change of an input is one step.{clock ? ` A tick of ${clock} is two steps.` : ''}
      </p>
      {trace.length > 0 && (
        <div className="strip" aria-label="Timing strip">
          {pins.map((p) => {
            const [, name, width] = p.split(':') as [string, string, string];
            return (
              <div className={`strip-row${p.startsWith('STATE:') ? ' state' : ''}`} key={p}>
                <span className="strip-name">{name}</span>
                <Wave name={name} width={Number(width)} trace={trace} clock={name === clock} />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
