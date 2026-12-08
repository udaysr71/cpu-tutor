/** The circuit as editable text, for keyboard and screen-reader use (src/ui/workbench/netText.ts). */
import { useRef, useState } from 'react';
import { compile } from '../../engine/index.ts';
import { toNetlist } from './doc.ts';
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
      className="text-mode"
      onToggle={(e) => {
        if (!(e.target as HTMLDetailsElement).open) edited.current = false;
        else if (!edited.current) setText(netlistToText(current()));
      }}
    >
      <summary>Edit as text</summary>
      <p className="note">
        One line per part (NAND n1, CHIP x AND), then one line per wire (A -&gt; n1.a).
      </p>
      <textarea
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
      {errors.map((m, i) => (
        <p key={i} className="bad">
          {m}
        </p>
      ))}
    </details>
  );
}
