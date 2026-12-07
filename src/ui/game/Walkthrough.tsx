/**
 * The walkthrough of a worked example (backlog item 15): one step at a time, each step sets the
 * input switches and highlights the parts it talks about. The circuit stays the player's to run.
 */
import { useState } from 'react';
import type { WalkStep } from '../../engine/index.ts';
import { useWorkbench } from '../workbench/store.ts';
import { RichText } from './RichText.tsx';

export function Walkthrough({ steps }: { steps: WalkStep[] }) {
  // -1: not started yet.
  const [at, setAt] = useState(-1);
  const go = (i: number) => {
    setAt(i);
    const step = steps[i];
    if (!step) return;
    const wb = useWorkbench.getState();
    if (step.inputs) wb.showInputs(step.inputs);
    const ids = new Set(step.parts ?? []);
    wb.setSelection(
      wb.doc.nodes.filter((n) => ids.has(n.id)).map((n) => n.id),
      [],
    );
  };
  const step = steps[at];
  return (
    <section className="result walkthrough" aria-label="Worked example">
      <h2>Worked example</h2>
      {step ? (
        <>
          <p className="walk-count">
            Step {at + 1} of {steps.length}
          </p>
          <p>
            <RichText text={step.text} />
          </p>
        </>
      ) : (
        <p>Go through the example one step at a time. Each step sets the inputs for you.</p>
      )}
      <div className="walk-buttons">
        {at > 0 && <button onClick={() => go(at - 1)}>Back</button>}
        {at < steps.length - 1 ? (
          <button className="primary" onClick={() => go(at + 1)}>
            {at < 0 ? 'Start' : 'Next step'}
          </button>
        ) : (
          <p className="note">Press Run tests (T) to finish.</p>
        )}
      </div>
    </section>
  );
}
