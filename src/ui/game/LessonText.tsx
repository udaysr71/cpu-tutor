/**
 * Lessons: the readable page at the start of each level. It teaches every term and idea that the
 * level's puzzles use, with drawn diagrams, before the player needs them. Terms show their Codex
 * definition; puzzle links open the puzzle when it is open. Pages live in content/lessons/*.md.
 */
import { useState, type ReactNode } from 'react';
import { isOpen } from '../../core/progress.ts';
import type { PublicLesson } from '../../engine/index.ts';
import { useGame, type Screen } from './store.ts';

/** The lesson puzzle of a level ("L05" → "L05-lesson"), if the content has one. */
export const lessonIdOf = (level: string) => `${level}-lesson`;

/** The lesson that first teaches a term, by its puzzle id. */
export function lessonOfTerm(
  puzzles: readonly { id: string; type: string; terms: string[] }[],
  term: string,
): string | undefined {
  const k = term.toLowerCase();
  return puzzles.find((p) => p.type === 'lesson' && p.terms.some((t) => t.toLowerCase() === k))?.id;
}

function Inline({ text, onTerm }: { text: string; onTerm: (t: string) => void }) {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`|\[\[([^\]]+)\]\]|\{\{([^}]+)\}\}/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = m.index;
    if (m[1] !== undefined) out.push(<strong key={key}>{m[1]}</strong>);
    else if (m[2] !== undefined) out.push(<code key={key}>{m[2]}</code>);
    else if (m[3] !== undefined) {
      const term = m[3];
      out.push(
        <button
          key={key}
          className="term-link"
          onClick={() => onTerm(term)}
          title="Show the definition"
        >
          {term}
        </button>,
      );
    } else if (m[4] !== undefined) {
      const p = bundle.puzzles.find((x) => x.id === m[4]);
      out.push(
        p && isOpen(p, progress) ? (
          <button key={key} className="link" onClick={() => open({ kind: 'puzzle', id: p.id })}>
            {p.title}
          </button>
        ) : (
          <span key={key} className="locked-ref" title="Not open yet">
            {p?.title ?? m[4]}
          </span>
        ),
      );
    }
    last = key + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

/**
 * The small Markdown of a lesson: "## " headings, paragraphs, "- " lists, and a drawn diagram
 * on a line of its own (![alt](diagrams/name.svg)).
 */
function Body({ lesson, onTerm }: { lesson: PublicLesson; onTerm: (t: string) => void }) {
  const blocks = lesson.body.split(/\n\s*\n/);
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        const fig = /^!\[([^\]]+)\]\((diagrams\/[a-z0-9-]+\.svg)\)\s*$/.exec(b.trim());
        if (fig)
          return (
            <figure
              key={i}
              className="diagram"
              role="img"
              aria-label={fig[1]}
              // The SVG comes from content/diagrams, checked at build time (no script, links or styles).
              dangerouslySetInnerHTML={{ __html: lesson.diagrams[fig[2]!] ?? '' }}
            />
          );
        if (b.startsWith('## ')) return <h2 key={i}>{b.slice(3)}</h2>;
        // A block where every line starts with 4 spaces is code or a worked sum, kept as typed.
        if (lines.every((l) => l.startsWith('    ')))
          return (
            <pre key={i} className="figure">
              {lines.map((l) => l.slice(4)).join('\n')}
            </pre>
          );
        if (/^\d+\. /.test(b) && lines.every((l) => /^\d+\. /.test(l) || l.startsWith('   ')))
          return (
            <ol key={i}>
              {b
                .split(/\n?^\d+\. /m)
                .filter((x) => x.trim() !== '')
                .map((item, k) => (
                  <li key={k}>
                    <Inline text={item.replace(/\s*\n\s*/g, ' ')} onTerm={onTerm} />
                  </li>
                ))}
            </ol>
          );
        if (lines.every((l) => l.startsWith('- ') || l.startsWith('  ')))
          return (
            <ul key={i}>
              {b
                .split(/\n- |^- /)
                .filter((x) => x.trim() !== '')
                .map((item, k) => (
                  <li key={k}>
                    <Inline text={item.replace(/\s*\n\s*/g, ' ')} onTerm={onTerm} />
                  </li>
                ))}
            </ul>
          );
        return (
          <p key={i}>
            <Inline text={b.replace(/\s*\n\s*/g, ' ')} onTerm={onTerm} />
          </p>
        );
      })}
    </>
  );
}

/** A lesson page: the text, a term box for the definition of a clicked term, and the sources. */
export function LessonArticle({ title, lesson }: { title: string; lesson: PublicLesson }) {
  const bundle = useGame((s) => s.bundle)!;
  const [term, setTerm] = useState<string | null>(null);
  const def = term
    ? bundle.codex.find((t) => t.term.toLowerCase() === term.toLowerCase())
    : undefined;
  return (
    <article className="lesson-page" aria-label={title}>
      {def && (
        <aside className="term-box" role="status">
          <b>{def.term}:</b> {def.definition}{' '}
          <button className="link" onClick={() => setTerm(null)}>
            Close
          </button>
        </aside>
      )}
      <Body lesson={lesson} onTerm={setTerm} />
      {lesson.sources.length > 0 && (
        <>
          <h2>Sources</h2>
          <ol className="lesson-sources">
            {lesson.sources.map((s, k) => (
              <li key={k}>{s}</li>
            ))}
          </ol>
        </>
      )}
    </article>
  );
}

/** A link to the lesson of a level, for puzzle and level screens. */
export function LessonLink({ level }: { level: string; from?: Screen }) {
  const bundle = useGame((s) => s.bundle)!;
  const open = useGame((s) => s.open);
  const l = bundle.puzzles.find((p) => p.id === lessonIdOf(level));
  if (!l) return null;
  return (
    <button className="link" onClick={() => open({ kind: 'puzzle', id: l.id })}>
      Read the lesson: {l.title}
    </button>
  );
}
