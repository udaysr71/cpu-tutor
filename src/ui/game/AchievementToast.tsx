/**
 * The achievement toast: it slides up at the bottom left, names the
 * achievement and stays 4 s. Several new ones show one after the other. The timer only hides
 * the toast; it decides nothing (CLAUDE.md rule 3).
 */
import { useEffect } from 'react';
import { useGame } from './store.ts';

const SHOW_MS = 4000;

export function AchievementToast() {
  const id = useGame((s) => s.toasts[0]);
  const bundle = useGame((s) => s.bundle);
  const dismiss = useGame((s) => s.dismissToast);
  useEffect(() => {
    if (id === undefined) return;
    const t = setTimeout(dismiss, SHOW_MS);
    return () => clearTimeout(t);
  }, [id, dismiss]);
  const a = bundle?.achievements.find((x) => x.id === id);
  if (!a || !bundle) return null;
  return (
    <div className="achievement-toast" role="status" key={a.id}>
      <strong>Achievement: {a.name}</strong>
      <p>{a.text}</p>
      <button className="link" onClick={dismiss} title="Close">
        Close
      </button>
    </div>
  );
}
