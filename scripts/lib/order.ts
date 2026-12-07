/**
 * Teaching-order checks on a built bundle: a worked example comes first in its level, a boss comes
 * after every puzzle on the main path (side quests may follow it), a brief bolds no term that a later puzzle introduces, and each Guide chapter names puzzles
 * in play order and no term from a later chapter.
 */
import type { Bundle } from '../../src/engine/bundle.ts';

export function orderIssues(b: Bundle): string[] {
  const issues: string[] = [];
  const termIntro = new Map<string, string>(); // term -> first puzzle that names it
  for (const p of b.puzzles)
    for (const t of p.terms)
      if (!termIntro.has(t.toLowerCase())) termIntro.set(t.toLowerCase(), p.id);
  const order = new Map(b.puzzles.map((p, i) => [p.id, i]));
  const levels = [...new Set(b.puzzles.map((p) => p.level))];
  for (const l of levels) {
    const ps = b.puzzles.filter((p) => p.level === l);
    const types = ps.map((p) => p.type);
    const w = types.lastIndexOf('worked');
    if (w > 0 && types.slice(0, w).some((t) => t !== 'worked'))
      issues.push(`${l}: a worked example comes after a non-worked puzzle`);
    const boss = types.indexOf('boss');
    if (boss >= 0 && ps.slice(boss + 1).some((p) => !p.side_quest))
      issues.push(`${l}: a puzzle on the main path comes after the boss`);
  }
  for (const p of b.puzzles) {
    const texts = [p.brief, ...(p.sections ?? []).map((s) => s.brief)];
    for (const tx of texts)
      for (const [, t] of tx.matchAll(/\*\*(.+?)\*\*/g)) {
        const intro = termIntro.get(t!.toLowerCase());
        if (intro && order.get(intro)! > order.get(p.id)!)
          issues.push(`${p.id}: bolds "${t}", introduced later by ${intro}`);
      }
  }
  for (const c of b.guide) {
    const ids = [...c.body.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]!);
    for (let i = 1; i < ids.length; i++)
      if (order.get(ids[i]!)! < order.get(ids[i - 1]!)!)
        issues.push(`Guide ${c.id}: ${ids[i]} is named after ${ids[i - 1]}, but comes before it`);
    const last = Math.max(...c.levels.map((l) => b.puzzles.map((p) => p.level).lastIndexOf(l)));
    for (const [, t] of c.body.matchAll(/\[\[([^\]]+)\]\]/g)) {
      const intro = termIntro.get(t!.toLowerCase());
      if (intro && order.get(intro)! > last)
        issues.push(`Guide ${c.id}: [[${t}]] is introduced later, by ${intro}`);
    }
  }
  return issues;
}
