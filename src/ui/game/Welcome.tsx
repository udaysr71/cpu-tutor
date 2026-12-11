/**
 * Welcome: three short questions, then the first puzzle,
 * a lamp with two switches. The answers are display settings: the session length sets the
 * review session, and the background shows where to start. Shown on the map until answered or
 * skipped, so it never blocks the game.
 */
import { useState } from 'react';
import { useSettings, type Settings } from '../theme/settings.ts';
import { useGame } from './store.ts';

const BACKGROUNDS = [
  { value: 'new', text: 'New to electronics and code' },
  { value: 'code', text: 'I can program' },
  { value: 'logic', text: 'I know logic gates' },
];
const GOALS = [
  { value: 'understand', text: 'Understand how a CPU works' },
  { value: 'course', text: 'Prepare for a course or a job' },
  { value: 'fun', text: 'For fun' },
];

export function Welcome() {
  const open = useGame((s) => s.open);
  const { settings, update } = useSettings();
  const [bg, setBg] = useState(settings.background);
  const [goal, setGoal] = useState(settings.goal);
  const [session, setSession] = useState<Settings['session']>(settings.session);
  if (settings.onboarded) return null;
  const start = () => {
    update({ onboarded: true, background: bg, goal, session });
    // The true first unit: the first lesson, so the next Play press does not send the player back.
    open({ kind: 'puzzle', id: 'L00-lesson' });
  };
  return (
    <section className="welcome" aria-label="Welcome">
      <h2>Three questions before you start</h2>
      <fieldset className="choice">
        <legend>What do you know now?</legend>
        {BACKGROUNDS.map((o) => (
          <label key={o.value}>
            <input
              type="radio"
              name="bg"
              checked={bg === o.value}
              onChange={() => setBg(o.value)}
            />
            {o.text}
          </label>
        ))}
      </fieldset>
      <fieldset className="choice">
        <legend>Why are you here?</legend>
        {GOALS.map((o) => (
          <label key={o.value}>
            <input
              type="radio"
              name="goal"
              checked={goal === o.value}
              onChange={() => setGoal(o.value)}
            />
            {o.text}
          </label>
        ))}
      </fieldset>
      <fieldset className="choice">
        <legend>How long is a session?</legend>
        {([5, 10, 20] as const).map((m) => (
          <label key={m}>
            <input
              type="radio"
              name="session"
              checked={session === m}
              onChange={() => setSession(m)}
            />
            {m} minutes
          </label>
        ))}
      </fieldset>
      {bg === 'logic' && (
        <p className="note">
          You can open a level's boss early as a skip test. Pass it, and you skip the puzzles of
          that level.
        </p>
      )}
      <div className="row">
        <button className="primary" onClick={start}>
          Start: switches and bits
        </button>
        <button onClick={() => update({ onboarded: true })}>Skip</button>
      </div>
    </section>
  );
}
