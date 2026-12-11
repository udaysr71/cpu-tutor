/** The circuit as editable text, for keyboard and screen-reader use (src/ui/workbench/netText.ts). */
import { useEffect, useRef, useState } from 'react';
import { compile } from '../../engine/index.ts';
import { endpointOf, toNetlist } from './doc.ts';
import { netlistToText, textToNetlist } from './netText.ts';
import { netlistDoc } from './startDoc.ts';
import { useWorkbench } from './store.ts';

export function TextMode() {
  const [text, setText] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  // True once the player types. The toggle event of <details> fires a task after the click, so it
  // can come after the first keystrokes: it must not overwrite them.
  const edited = useRef(false);
  const current = () =>
    toNetlist(useWorkbench.getState().doc, 'workbench', useWorkbench.getState().library);
  const box = useRef<HTMLDetailsElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const live = useWorkbench((st) => st.live);
  const doc = useWorkbench((st) => st.doc);
  const running = useWorkbench((st) => st.running);
  const outputs = doc.nodes.filter((n) => n.data.kind === 'OUT');
  // Alt+Shift+E (Workbench.tsx) opens the text mode and moves focus into it.
  useEffect(() => {
    const open = () => {
      if (!box.current) return;
      if (!box.current.open) {
        box.current.open = true;
        setText(netlistToText(current()));
      }
      area.current?.focus();
    };
    window.addEventListener('open-text-mode', open);
    return () => window.removeEventListener('open-text-mode', open);
  });
  const apply = () => {
    if (text === null) return;
    const n0 = current();
    const r = textToNetlist(text, { inputs: n0.inputs, outputs: n0.outputs });
    if (!r.ok) {
      setErrors(r.errors.map((e) => `Line ${e.line}: ${e.message}`));
      return;
    }
    const lib = useWorkbench.getState().library;
    const used = new Set(r.netlist.parts.flatMap((p) => (p.type === 'CHIP' ? [p.chip] : [])));
    const n = { ...r.netlist, ...(used.size > 0 ? { chips: lib } : {}) };
    const c = compile(n, { sequential: true });
    // A circuit that is not complete yet is fine: only errors that the canvas cannot show stop it.
    const fatal = c.ok
      ? []
      : c.errors.filter((e) => !['unconnected-input', 'unconnected-output'].includes(e.code));
    if (fatal.length > 0) {
      setErrors(fatal.map((e) => e.message));
      return;
    }
    setErrors([]);
    edited.current = false;
    useWorkbench.getState().commit(netlistDoc(n, { inputs: n.inputs, outputs: n.outputs }));
  };
  return (
    <details
      ref={box}
      className="text-mode"
      onToggle={(e) => {
        if (!(e.target as HTMLDetailsElement).open) edited.current = false;
        else if (!edited.current) setText(netlistToText(current()));
      }}
    >
      <summary>Edit as text (Alt+Shift+E)</summary>
      <p className="note">
        One line per part (NAND n1, CHIP x AND), then one line per wire (A -&gt; n1.a).
      </p>
      <textarea
        ref={area}
        aria-label="Circuit as text"
        rows={10}
        spellCheck={false}
        value={text ?? ''}
        onChange={(e) => {
          edited.current = true;
          setText(e.target.value);
        }}
      />
      <button onClick={apply}>Apply to the canvas</button>
      <p className="note" aria-live={running ? 'off' : 'polite'}>
        {outputs.length === 0
          ? 'No outputs yet.'
          : `Outputs now: ${outputs
              .map((n) => {
                const v = live?.ok ? live.values[endpointOf(n, 'in')] : undefined;
                return `${n.data.label ?? n.id} = ${v === undefined ? 'no value' : v}`;
              })
              .join(', ')}.`}
      </p>
      {errors.map((m, i) => (
        <p key={i} className="bad">
          {m}
        </p>
      ))}
    </details>
  );
}
