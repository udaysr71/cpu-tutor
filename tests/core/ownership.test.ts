import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { packChip } from '../../src/core/chips.ts';
import { cpuOwnership } from '../../src/core/ownership.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';
import type { Netlist } from '../../src/engine/index.ts';

const bundle = buildContent(
  loadContent(fileURLToPath(new URL('../../content', import.meta.url))),
).bundle;
const cpu = bundle.netlists['references/cpu.json']!;
const asChip = (name: string): Netlist => ({
  format: 'cpu-tutor/netlist',
  version: 1,
  name,
  ...cpu.chips![name]!,
  chips: cpu.chips!,
});

describe('running on your CPU', () => {
  it('counts no part before the player builds a chip', () => {
    const o = cpuOwnership(cpu, {});
    expect(o.yours).toBe(0);
    expect(o.total).toBeGreaterThan(50);
  });

  it('counts the parts whose chip the player built, when it behaves the same', () => {
    const chips = {
      OR: packChip('OR', 'L01-or', asChip('OR')),
      MUX: packChip('MUX', 'L03-mux2', asChip('MUX')),
    };
    const o = cpuOwnership(cpu, chips);
    const count = (n: string) => cpu.parts.filter((p) => p.type === 'CHIP' && p.chip === n).length;
    expect(o.yours).toBe(count('OR') + count('MUX'));
    expect(o.names).toEqual(['MUX', 'OR']);
    // A chip with the name but other behaviour does not count.
    const wrong = { OR: packChip('OR', 'L01-or', { ...asChip('AND'), name: 'OR' }) };
    expect(cpuOwnership(cpu, wrong).yours).toBe(0);
    // A loaner does not count.
    expect(cpuOwnership(cpu, { OR: { ...chips.OR, loaner: true } }).yours).toBe(0);
  });
});
