import { useEffect, useRef, useState } from 'react';
import { useGame } from './store.ts';

/** The points balance, with a warning if the ledger check fails. A change rises as "+N" for 1 s. */
export function Balance() {
  const balance = useGame((s) => s.progress.balance);
  const problems = useGame((s) => s.progress.ledgerProblems.length);
  const prev = useRef(balance);
  const [delta, setDelta] = useState<{ n: number; key: number } | null>(null);
  useEffect(() => {
    const d = balance - prev.current;
    prev.current = balance;
    if (d === 0) return;
    setDelta((old) => ({ n: d, key: (old?.key ?? 0) + 1 }));
    const t = setTimeout(() => setDelta(null), 1100);
    return () => clearTimeout(t);
  }, [balance]);
  return (
    <div className="balance-wrap">
      <div
        className="balance"
        title={problems > 0 ? 'The points check found a problem. See Stats.' : 'Your points'}
      >
        <svg className="bolt" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M9 1 3 9h4l-1 6 6-8H8l1-6Z" />
        </svg>
        {balance} points
        {problems > 0 && <span className="balance-problem">· check Stats</span>}
      </div>
      {delta && (
        <span key={delta.key} className={`delta ${delta.n < 0 ? 'minus' : ''}`} aria-hidden="true">
          {delta.n > 0 ? `+${delta.n}` : delta.n}
        </span>
      )}
    </div>
  );
}
