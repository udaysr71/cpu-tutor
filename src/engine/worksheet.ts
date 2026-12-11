/**
 * Worksheets (puzzle type "trace"): fill fields of a table, for example a symbol table,
 * a pipeline diagram or a cache trace. Each field is checked exactly against its answer key.
 *
 * The bundle keeps a hash of each accepted answer, not the answer (as with mastery questions).
 * Answers are compared after normalizing: numbers by value (decimal, 0x hex, 0b binary, or bare
 * hex digits in a base-16 field); text in upper case with single spaces and no spaces around
 * commas and brackets.
 */
import { sha256 } from '../core/sha256.ts';

export type FieldKind = 'number' | 'text';

/** One field as authored. */
export interface WorksheetField {
  id: string;
  label: string;
  kind: FieldKind;
  /** Numbers: 16 reads bare digits as hex (the field shows "hex"). Default 10. */
  base?: 10 | 16;
  /** The concept this field checks (learning review #26). One of the puzzle's concepts. */
  concept?: string;
  /** A lesson's warm-up question on an earlier level: shown above the lesson text. */
  warmup?: boolean;
  answer: string | number;
  /** Other accepted answers, for example "LDI R0, 5" and "LDI R0, 0x05". */
  accept?: (string | number)[];
}

/** A drawn figure (a circuit, a bit field): an SVG file in content/diagrams/, with a text alternative. */
export interface DiagramRef {
  file: string;
  alt: string;
}

/** A diagram as shipped: the checked SVG markup itself. */
export interface PublicDiagram {
  svg: string;
  alt: string;
}

export interface Worksheet {
  /** A drawn figure, shown above the text figure. Circuits and diagrams are drawn, never text art. */
  diagram?: DiagramRef;
  /** A fixed block shown above the fields: a program listing, a trace or a table. */
  figure?: string;
  /** A hands-on panel above the fields (game designer review #2). */
  lab?: 'switches';
  fields: WorksheetField[];
}

/** One field as shipped: the accepted answers are hashes. */
export interface PublicField {
  id: string;
  label: string;
  kind: FieldKind;
  base?: 10 | 16;
  concept?: string;
  warmup?: boolean;
  hashes: string[];
}

export interface PublicWorksheet {
  diagram?: PublicDiagram;
  figure?: string;
  lab?: 'switches';
  fields: PublicField[];
}

/** A known mistake on a worksheet: a field holds this wrong value. */
export interface FieldMistake {
  field: string;
  value: string | number;
}

/** As shipped: the wrong value as a hash. */
export interface PublicFieldMistake {
  field: string;
  hash: string;
}

export interface WorksheetReport {
  status: 'pass' | 'fail';
  results: { id: string; correct: boolean; empty: boolean }[];
  stars: number;
  misconceptions: { error_type: string; hint: string }[];
}

/** The answer in its compared form, or null if it is not a valid answer for the field. */
export function normalizeAnswer(
  field: Pick<WorksheetField, 'kind' | 'base'>,
  raw: string | number,
): string | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? String(raw) : null;
  const t = raw.trim();
  if (t === '') return null;
  if (field.kind === 'number') {
    const s = t.replace(/_/g, '');
    let n: number;
    if (/^-?0x[0-9a-f]+$/i.test(s))
      n = parseInt(s.replace(/0x/i, ''), 16) * (s.startsWith('-') ? -1 : 1);
    else if (/^0b[01]+$/i.test(s)) n = parseInt(s.slice(2), 2);
    else if (field.base === 16 && /^[0-9a-f]+$/i.test(s)) n = parseInt(s, 16);
    else if (/^-?\d+(\.\d+)?$/.test(s)) n = Number(s);
    else return null;
    return Number.isFinite(n) ? String(n) : null;
  }
  return t
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*([,[\]+])\s*/g, '$1')
    .replace(/,/g, ', ');
}

export function fieldHash(salt: string, unit: string, field: string, normalized: string): string {
  return sha256(`sheet|${salt}|${unit}|${field}|${normalized}`).slice(0, 32);
}

/** The shipped form of a worksheet. */
export function publicWorksheet(
  salt: string,
  unit: string,
  w: Worksheet,
  svgOf: (file: string) => string = () => '',
): PublicWorksheet {
  const out: PublicWorksheet = {
    fields: w.fields.map((f) => {
      const hashes = [f.answer, ...(f.accept ?? [])].map((a) =>
        fieldHash(salt, unit, f.id, normalizeAnswer(f, a) ?? ''),
      );
      const p: PublicField = { id: f.id, label: f.label, kind: f.kind, hashes };
      if (f.base) p.base = f.base;
      if (f.concept) p.concept = f.concept;
      if (f.warmup) p.warmup = true;
      return p;
    }),
  };
  if (w.diagram) out.diagram = { svg: svgOf(w.diagram.file), alt: w.diagram.alt };
  if (w.figure !== undefined) out.figure = w.figure;
  if (w.lab) out.lab = w.lab;
  return out;
}

export function publicMistake(salt: string, unit: string, w: Worksheet, m: FieldMistake) {
  const f = w.fields.find((x) => x.id === m.field);
  return {
    field: m.field,
    hash: fieldHash(salt, unit, m.field, f ? (normalizeAnswer(f, m.value) ?? '') : ''),
  };
}

/** Grades the answers of a worksheet. `unit` is the puzzle id, or "id--section". */
export function gradeWorksheet(
  sheet: PublicWorksheet,
  answers: Readonly<Record<string, string>>,
  salt: string,
  unit: string,
  mistakes: readonly {
    match: { field_equals?: PublicFieldMistake };
    hint: string;
    error_type: string;
  }[] = [],
): WorksheetReport {
  const hashOf = (id: string) => {
    const f = sheet.fields.find((x) => x.id === id);
    const raw = answers[id] ?? '';
    const n = f ? normalizeAnswer(f, raw) : null;
    return n === null ? null : fieldHash(salt, unit, id, n);
  };
  const results = sheet.fields.map((f) => {
    const h = hashOf(f.id);
    return {
      id: f.id,
      correct: h !== null && f.hashes.includes(h),
      empty: (answers[f.id] ?? '').trim() === '',
    };
  });
  const pass = results.every((r) => r.correct);
  const misconceptions = pass
    ? []
    : mistakes
        .filter(
          (m) =>
            m.match.field_equals &&
            hashOf(m.match.field_equals.field) === m.match.field_equals.hash,
        )
        .map((m) => ({ error_type: m.error_type, hint: m.hint }));
  return { status: pass ? 'pass' : 'fail', results, stars: pass ? 1 : 0, misconceptions };
}

/** An answer as a player types it: hex digits in a base-16 field. */
export function displayAnswer(f: Pick<WorksheetField, 'kind' | 'base' | 'answer'>): string {
  if (typeof f.answer === 'number' && f.base === 16)
    return f.answer.toString(16).toUpperCase().padStart(2, '0');
  return String(f.answer);
}
