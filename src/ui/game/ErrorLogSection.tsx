/** Settings: the error log of this device (src/ui/errorLog.ts). */
import { useState } from 'react';
import { clearErrors, errorReport, loggedErrors } from '../errorLog.ts';

export function ErrorLogSection() {
  const [list, setList] = useState(loggedErrors);
  const [note, setNote] = useState<string | null>(null);
  return (
    <section aria-label="Error log">
      <h2>Error log</h2>
      {list.length === 0 ? (
        <p className="note">No errors on this device.</p>
      ) : (
        <>
          <p className="note">
            {list.length} error{list.length === 1 ? '' : 's'} on this device. "Report a problem" in
            a puzzle sends the newest five.
          </p>
          <ol className="error-log">
            {list
              .slice(-5)
              .reverse()
              .map((e, i) => (
                <li key={i}>
                  <span className="val">{e.at.slice(0, 19).replace('T', ' ')}</span> · {e.where}:{' '}
                  {e.message}
                </li>
              ))}
          </ol>
          <div className="row">
            <button
              onClick={() =>
                void navigator.clipboard.writeText(errorReport(20)).then(
                  () => setNote('Copied.'),
                  () => setNote('Copy failed.'),
                )
              }
            >
              Copy the log
            </button>
            <button
              onClick={() => {
                clearErrors();
                setList([]);
              }}
            >
              Clear the log
            </button>
          </div>
          {note && <p className="note">{note}</p>}
        </>
      )}
    </section>
  );
}
