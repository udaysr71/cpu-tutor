/** The parts bin: click a part to place it at the centre of the view, or use its key. */
import { binOffers, type PartKind } from './doc.ts';
import { useWorkbench } from './store.ts';

export const BIN: { kind: PartKind; label: string; key: string; value?: number }[] = [
  { kind: 'IN', label: 'Input', key: 'I' },
  { kind: 'OUT', label: 'Output', key: 'O' },
  { kind: 'NAND', label: 'NAND', key: 'N' },
  { kind: 'CONST', label: 'Const 0', key: '0', value: 0 },
  { kind: 'CONST', label: 'Const 1', key: '1', value: 1 },
  { kind: 'SPLIT', label: 'Split', key: 'S' },
  { kind: 'MERGE', label: 'Merge', key: 'M' },
];

const WIDTHS = [1, 2, 4, 8, 16];

export { binOffers };

export function PartsBin({
  onPlace,
  onPlaceChip,
}: {
  onPlace: (kind: PartKind, value?: number) => void;
  onPlaceChip: (name: string) => void;
}) {
  const placeWidth = useWorkbench((s) => s.placeWidth);
  const setPlaceWidth = useWorkbench((s) => s.setPlaceWidth);
  const allowed = useWorkbench((s) => s.allowed);
  const puzzle = useWorkbench((s) => s.spec !== null);
  const chips = useWorkbench((s) => s.chips);
  const items = BIN.filter((b) => binOffers(b.kind, allowed, puzzle));
  const busParts = items.some((b) => b.kind === 'SPLIT' || b.kind === 'MERGE');
  const offeredChips = chips.filter((c) => allowed === null || allowed.includes(c.name));
  return (
    <aside className="bin">
      <h2>Parts</h2>
      {items.map((b) => (
        <button
          key={b.label}
          className="bin-item"
          onClick={() => onPlace(b.kind, b.value)}
          title={`Place ${b.label} (${b.key})`}
        >
          <span>{b.label}</span>
          <kbd>{b.key}</kbd>
        </button>
      ))}
      {offeredChips.length > 0 && <h2>Your chips</h2>}
      {offeredChips.map((c) => (
        <button
          key={c.name}
          className="bin-item chip"
          onClick={() => onPlaceChip(c.name)}
          title={`Place your ${c.name} chip`}
        >
          <span>{c.name}</span>
        </button>
      ))}
      {(!puzzle || busParts) && (
        <>
          <label className="bin-width">
            Width
            <select value={placeWidth} onChange={(e) => setPlaceWidth(Number(e.target.value))}>
              {WIDTHS.map((w) => (
                <option key={w} value={w}>
                  {w} bit
                </option>
              ))}
            </select>
          </label>
          <p className="bin-note">Split and Merge use at least 2 bits.</p>
        </>
      )}
    </aside>
  );
}
