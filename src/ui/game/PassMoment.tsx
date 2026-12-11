/**
 * The pass moment: "It works." in huge type over the canvas, the
 * test-report slip prints row by row, the PASSED stamp lands, bits burst out, Bit cheers.
 * It does not take clicks (the result panel keeps the actions), closes after a few seconds,
 * with Esc, or with its Close button. The bit positions come from the seeded generator.
 */
import { useEffect, useMemo, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { createRng } from '../../core/rng.ts';
import type { GradeReport } from '../../engine/index.ts';
import { Bit } from '../theme/Bit.tsx';
import { Decode } from '../theme/useDecode.tsx';

const SHOW_MS = 5200;
const MAX_ROWS = 8;

function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The slip of a circuit report: the first test rows, and the NAND count and depth. */
export function circuitSlip(report: GradeReport): { rows: string[]; foot: string } {
  const line = (v: Record<string, number>) =>
    Object.entries(v)
      .map(([k, x]) => `${k} ${x}`)
      .join(' ');
  const rows = (report.tests?.results ?? [])
    .slice(0, Math.min(report.hiddenFrom, MAX_ROWS))
    .map((r) => `${line(r.inputs)} → ${line(r.actual)}`);
  return { rows, foot: `${report.gateCount} NAND · depth ${report.depth}` };
}

export function PassMoment({
  stars,
  slip,
  title,
  lockId,
  assisted,
  onClose,
  heading = 'It works.',
  verb = 'You built',
}: {
  /** Stars of this run, or 0 for a unit without stars (no star row). */
  stars: number;
  /** Rows of the test-report slip, and its foot line. */
  slip: { rows: string[]; foot: string };
  /** What the player built, for "You built …". */
  title: string;
  lockId: string;
  assisted: boolean;
  onClose: () => void;
  /** The big line. "It works." is kept for things that run; a worksheet says "Checked." */
  heading?: string;
  /** The line under it: "You built …" or, for a worksheet, "You worked out …". */
  verb?: string;
}) {
  useEffect(() => {
    const t = setTimeout(onClose, SHOW_MS);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const bits = useMemo(() => {
    const rng = createRng(seedOf(lockId));
    return Array.from({ length: 28 }, (_, i) => ({
      text: rng.int(0, 1).toString(),
      dx: rng.int(-260, 260),
      dy: rng.int(-240, -40),
      rot: rng.int(-80, 80),
      delay: 1500 + rng.int(0, 300),
      key: i,
    }));
  }, [lockId]);

  const rows = slip.rows.slice(0, MAX_ROWS);
  // Over the canvas (or the program editor) only: the side panels stay free for the next action.
  const host = document.querySelector('.canvas .flow') ?? document.querySelector('.program-editor');
  const content = (
    <div className={`pass-moment ${host ? 'in-canvas' : ''}`} role="status">
      <div className="pm-dim" />
      <div className="pm-head">
        <h2 className="pm-title" aria-label={heading}>
          <Decode text={heading} />
        </h2>
        <p className="pm-sub">
          {verb} {title}.
        </p>
        {stars > 0 && (
          <p className="pm-stars" aria-label={`${stars} of 3 stars`}>
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={i < stars ? 'lit' : ''}
                style={{ animationDelay: `${900 + i * 140}ms` }}
              >
                ★
              </span>
            ))}
          </p>
        )}
      </div>
      <div className="pm-slip">
        <div className="slip-head">Test report · {lockId}</div>
        <ol>
          {rows.map((r, i) => (
            <li key={i} style={{ animationDelay: `${300 + i * 110}ms` }}>
              <span>{r}</span>
              <b>OK</b>
            </li>
          ))}
        </ol>
        <div className="slip-foot">
          {slip.foot}
          {assisted ? ' · assisted' : ''}
        </div>
        <div className="pm-stamp" aria-hidden="true">
          PASSED
        </div>
        {!assisted && (
          <div className="pm-bits" aria-hidden="true">
            {bits.map((b) => (
              <span
                key={b.key}
                style={
                  {
                    '--dx': `${b.dx}px`,
                    '--dy': `${b.dy}px`,
                    '--rot': `${b.rot}deg`,
                    animationDelay: `${b.delay}ms`,
                  } as CSSProperties
                }
              >
                {b.text}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="pm-bit">
        <Bit mood="cheer" size={110} />
      </div>
      <button className="pm-close" onClick={onClose} title="Close (Esc)">
        Close
      </button>
    </div>
  );
  return host ? createPortal(content, host) : content;
}
