/**
 * The save file: one JSON file with the whole event log and the content version.
 * Written in a canonical form (object keys sorted, 2-space indent, final newline), so
 * export → import → export gives the identical file.
 */
import { EVENT_TYPES, type GameEvent } from '../core/events.ts';

export const SAVE_FORMAT = 'cpu-tutor/save';
export const SAVE_VERSION = 1;

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: typeof SAVE_VERSION;
  content_version: number;
  events: GameEvent[];
}

export class SaveFileError extends Error {
  override name = 'SaveFileError';
}

/** JSON with object keys in sorted order at every level. */
export function canonicalJson(value: unknown): string {
  const sortKeys = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v !== null && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(o)
          .sort()
          .filter((k) => o[k] !== undefined)
          .map((k) => [k, sortKeys(o[k])]),
      );
    }
    return v;
  };
  return JSON.stringify(sortKeys(value), null, 2) + '\n';
}

export function exportSave(events: readonly GameEvent[], contentVersion: number): string {
  const file: SaveFile = {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    content_version: contentVersion,
    events: [...events].sort((a, b) => a.seq - b.seq),
  };
  return canonicalJson(file);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

function checkEvent(e: unknown, index: number): GameEvent {
  const where = `Event ${index + 1}`;
  if (!isObject(e)) throw new SaveFileError(`${where} is not an object.`);
  if (e.seq !== index + 1) throw new SaveFileError(`${where} must have seq ${index + 1}.`);
  if (typeof e.at !== 'string') throw new SaveFileError(`${where} has no time ("at").`);
  if (!EVENT_TYPES.includes(e.type as GameEvent['type']))
    throw new SaveFileError(`${where} has an unknown type "${String(e.type)}".`);
  const need = (ok: boolean, what: string) => {
    if (!ok) throw new SaveFileError(`${where} (${String(e.type)}) ${what}.`);
  };
  const int = (v: unknown) => Number.isInteger(v);
  if (
    !['game_started', 'points', 'card_reviewed', 'daily_attempt', 'note_written'].includes(
      e.type as string,
    )
  )
    need(typeof e.puzzle === 'string', 'has no puzzle id');
  const netlistOk = isObject(e.netlist) && e.netlist.format === 'cpu-tutor/netlist';
  switch (e.type) {
    case 'attempt':
      need(
        netlistOk || typeof e.program === 'string' || isObject(e.answers),
        'has no valid netlist, program or answers',
      );
      need(['pass', 'fail', 'invalid'].includes(e.status as string), 'has an unknown status');
      need(int(e.stars) && int(e.content_version), 'needs integer stars and content_version');
      need(
        e.errors === undefined ||
          (Array.isArray(e.errors) && (e.errors as unknown[]).every((x) => typeof x === 'string')),
        'needs errors as a list of error types',
      );
      break;
    case 'note_written':
      need(
        typeof e.key === 'string' && typeof e.text === 'string' && e.text.length <= 4000,
        'needs a key and a text of at most 4,000 characters',
      );
      break;
    case 'daily_attempt':
      need(
        netlistOk ||
          (typeof e.kind === 'string' &&
            Array.isArray(e.answers) &&
            e.answers.every((a) => int(a) && (a as number) >= 0)),
        'has no valid netlist or quiz answers',
      );
      need(
        typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date),
        'needs a date as YYYY-MM-DD',
      );
      need(['pass', 'fail', 'invalid'].includes(e.status as string), 'has an unknown status');
      need(
        (e.gate_count === null || int(e.gate_count)) && (e.depth === null || int(e.depth)),
        'needs gate_count and depth as integers or null',
      );
      break;
    case 'chip_packed':
    case 'chip_loaned':
      need(netlistOk, 'has no valid netlist');
      need(typeof e.name === 'string', 'has no chip name');
      break;
    case 'mastery_answered':
      need(
        Array.isArray(e.answers) && (e.answers as unknown[]).every(int),
        'needs a list of answer indexes',
      );
      need(
        e.variants === undefined ||
          (Array.isArray(e.variants) && (e.variants as unknown[]).every(int)),
        'needs variants as a list of integers',
      );
      break;
    case 'card_reviewed':
      need(typeof e.card === 'string', 'has no card id');
      need(e.points_rule === undefined || e.points_rule === 2, 'has an unknown points rule');
      need([1, 2, 3, 4].includes(e.rating as number), 'needs a rating from 1 to 4');
      need(
        e.confidence === undefined || [1, 2, 3, 4, 5].includes(e.confidence as number),
        'needs a confidence from 1 to 5',
      );
      need(
        e.answer === undefined || (int(e.answer) && (e.answer as number) >= 0),
        'needs an answer index',
      );
      break;
    case 'hint_opened':
      need(int(e.hint) && (e.hint as number) >= 0, 'needs a hint index');
      need(e.cost === undefined || (int(e.cost) && (e.cost as number) >= 0), 'needs a whole cost');
      break;
    case 'points': {
      const hex = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
      need(
        int(e.amount) && int(e.cause) && typeof e.reason === 'string',
        'needs amount, cause and reason',
      );
      need(hex(e.prev) && hex(e.hash), 'needs prev and hash');
      break;
    }
  }
  return e as unknown as GameEvent;
}

/**
 * Reads a save file. Rejects files from a newer content version than the app has: their
 * puzzle ids may not exist yet.
 */
export function parseSave(text: string, appContentVersion: number): SaveFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SaveFileError('The file is not JSON.');
  }
  if (!isObject(data) || data.format !== SAVE_FORMAT)
    throw new SaveFileError('The file is not a CPU Tutor save file.');
  if (data.version !== SAVE_VERSION)
    throw new SaveFileError(`Save file version ${String(data.version)} is not supported.`);
  const cv = data.content_version;
  if (!Number.isInteger(cv) || (cv as number) < 0)
    throw new SaveFileError('The save file has no content version.');
  if ((cv as number) > appContentVersion)
    throw new SaveFileError(
      `The save file is from content version ${String(cv)}. This app has version ${appContentVersion}. Update the app first.`,
    );
  if (!Array.isArray(data.events)) throw new SaveFileError('The save file has no event list.');
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    content_version: cv as number,
    events: data.events.map(checkEvent),
  };
}
