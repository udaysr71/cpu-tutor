/**
 * The switch lab of L00 (game designer review #2): two switches that the player clicks, a lamp
 * in series and a lamp in parallel. Each try fills the two truth-table rows it shows, so the player
 * learns the habit the whole game needs: try every row. Display only: the worksheet's Check grades.
 */
import { useState } from 'react';

function Lamp({ on, label }: { on: boolean; label: string }) {
  return (
    <figure className={`lab-lamp ${on ? 'on' : ''}`}>
      <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
        <circle cx="20" cy="18" r="12" />
        <rect x="14" y="31" width="12" height="6" rx="1" />
      </svg>
      <figcaption>
        {label}: {on ? 'lit (1)' : 'dark (0)'}
      </figcaption>
    </figure>
  );
}

export function SwitchLab({ onTry }: { onTry: (a: 0 | 1, b: 0 | 1) => void }) {
  const [a, setA] = useState<0 | 1>(0);
  const [b, setB] = useState<0 | 1>(0);
  const [tried, setTried] = useState<string[]>([]);
  const flip = (which: 'a' | 'b') => {
    const na = which === 'a' ? ((1 - a) as 0 | 1) : a;
    const nb = which === 'b' ? ((1 - b) as 0 | 1) : b;
    setA(na);
    setB(nb);
    const key = `${na}${nb}`;
    setTried((t) => (t.includes(key) ? t : [...t, key]));
    onTry(na, nb);
  };
  return (
    <section className="switch-lab" aria-label="Try the switches">
      <h2>Try it</h2>
      <p className="note">
        Click the switches. Each combination you try fills its row in this table and its answers
        below. Tried {tried.length} of 4.
      </p>
      <div className="lab-row">
        <button aria-pressed={a === 1} onClick={() => flip('a')}>
          Switch A: {a ? 'closed (1)' : 'open (0)'}
        </button>
        <button aria-pressed={b === 1} onClick={() => flip('b')}>
          Switch B: {b ? 'closed (1)' : 'open (0)'}
        </button>
      </div>
      <div className="lab-row" role="status">
        <Lamp on={a === 1 && b === 1} label="Series lamp" />
        <Lamp on={a === 1 || b === 1} label="Parallel lamp" />
      </div>
      <table className="lab-table">
        <caption className="sr-only">What you have seen so far</caption>
        <thead>
          <tr>
            <th scope="col">A</th>
            <th scope="col">B</th>
            <th scope="col">Series</th>
            <th scope="col">Parallel</th>
          </tr>
        </thead>
        <tbody>
          {(['00', '01', '10', '11'] as const).map((k) => {
            const seen = tried.includes(k);
            const [x, y] = [Number(k[0]), Number(k[1])];
            return (
              <tr key={k} className={k === `${a}${b}` ? 'current' : undefined}>
                <td>{x}</td>
                <td>{y}</td>
                <td>{seen ? x & y : '?'}</td>
                <td>{seen ? x | y : '?'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
