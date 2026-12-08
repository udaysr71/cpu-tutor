/**
 * Teaching-order checks on a built bundle: a worked example comes first in its level, a boss comes
 * after every puzzle on the main path (side quests may follow it), a brief bolds no term that a later puzzle introduces, and each lesson names puzzles in play
 * order and no term that a later puzzle teaches.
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
    const all = b.puzzles.filter((p) => p.level === l);
    if (all.some((p) => p.type === 'lesson') && all[0]!.type !== 'lesson')
      issues.push(`${l}: the lesson is not first in its level`);
    const ps = all.filter((p) => p.type !== 'lesson');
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
  // Lessons: puzzle links in play order, and no [[term]] that a later puzzle introduces.
  for (const l of b.puzzles) {
    if (!l.lesson) continue;
    const ids = [...l.lesson.body.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]!);
    for (let i = 1; i < ids.length; i++)
      if (order.get(ids[i]!)! < order.get(ids[i - 1]!)!)
        issues.push(`${l.id}: ${ids[i]} is named after ${ids[i - 1]}, but comes before it`);
    for (const [, t] of l.lesson.body.matchAll(/\[\[([^\]]+)\]\]/g)) {
      const intro = termIntro.get(t!.toLowerCase());
      if (intro && order.get(intro)! > order.get(l.id)!)
        issues.push(`${l.id}: [[${t}]] is taught later, by ${intro}`);
    }
  }
  return issues;
}
