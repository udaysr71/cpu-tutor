import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile, type CompiledCircuit, type Netlist } from '../src/engine/index.ts';

export function loadFixture(name: string): Netlist {
  const url = new URL(`./fixtures/netlists/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as Netlist;
}

export function compileOk(netlist: Netlist): CompiledCircuit {
  const result = compile(netlist);
  if (!result.ok) throw new Error(`Compile failed: ${JSON.stringify(result.errors, null, 2)}`);
  return result.circuit;
}

/** Shorthand to build a netlist in tests. */
export function net(
  partial: Omit<Netlist, 'format' | 'version' | 'name'> & { name?: string },
): Netlist {
  return {
    format: 'cpu-tutor/netlist',
    version: 1,
    name: partial.name ?? 'test',
    ...partial,
  } as Netlist;
}

export const bit = (name: string) => ({ name, width: 1 });
