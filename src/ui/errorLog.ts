/**
 * The error log: runtime errors on this device, so "Report a problem" can carry them without the
 * player describing them. Kept in localStorage (the last 20), never sent anywhere by the game.
 * It changes no result.
 */
const KEY = 'cpu-tutor.errors';
const LIMIT = 20;

export interface LoggedError {
  at: string;
  message: string;
  /** The first lines of the stack, if any. */
  stack?: string;
  /** Where it happened: the screen, or "worker". */
  where: string;
}

let where = 'start';
/** The screen in use, for the next error. */
export const setErrorContext = (w: string) => {
  where = w;
};

export function loggedErrors(): LoggedError[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as LoggedError[]) : [];
  } catch {
    return [];
  }
}

export function logError(err: unknown, at = new Date().toISOString(), w = where): void {
  const e = err instanceof Error ? err : new Error(String(err));
  const entry: LoggedError = { at, message: e.message.slice(0, 300), where: w };
  const stack = e.stack?.split('\n').slice(0, 4).join('\n');
  if (stack) entry.stack = stack;
  try {
    localStorage.setItem(KEY, JSON.stringify([...loggedErrors(), entry].slice(-LIMIT)));
  } catch {
    // Storage is off or full: the error is still in the console.
  }
}

export function clearErrors(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/** The newest errors as short text for a report. */
export function errorReport(n = 5): string {
  const list = loggedErrors().slice(-n);
  if (list.length === 0) return 'Errors: none logged.';
  return ['Errors (newest last):', ...list.map((e) => `- ${e.at} [${e.where}] ${e.message}`)].join(
    '\n',
  );
}

/** Records uncaught errors and rejected promises of the page. */
export function installErrorLog(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (ev) => logError(ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => logError(ev.reason));
}
