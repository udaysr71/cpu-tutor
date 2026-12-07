/**
 * The Guide (a learning companion): readable chapters that follow the levels, with the sources
 * each chapter is based on. Terms show their Codex definition; puzzle links open the puzzle when
 * it is open. Content lives in content/guide/*.md.
 */
import { Fragment, useState, type ReactNode } from 'react';
import { isOpen } from '../../core/progress.ts';
import type { GuideChapter } from '../../engine/index.ts';
import { levelLabel } from './phases.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { useGame, type Screen } from './store.ts';

/** The chapter that goes with a level, if any. */
export function chapterOf(guide: readonly GuideChapter[], level: string): GuideChapter | undefined {
  return guide.find((c) => c.levels.includes(level));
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

/** The small Markdown of a chapter: "## " headings, paragraphs and "- " lists. */
function Body({ body, onTerm }: { body: string; onTerm: (t: string) => void }) {
  const blocks = body.split(/\n\s*\n/);
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (b.startsWith('## ')) return <h2 key={i}>{b.slice(3)}</h2>;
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

export function GuideScreen({
  chapter,
  from,
}: {
  chapter?: string | undefined;
  from?: Screen | undefined;
}) {
  const bundle = useGame((s) => s.bundle)!;
  const open = useGame((s) => s.open);
  const guide = bundle.guide;
  const current = guide.find((c) => c.id === chapter) ?? guide[0];
  const [term, setTerm] = useState<string | null>(null);
  const def = term
    ? bundle.codex.find((t) => t.term.toLowerCase() === term.toLowerCase())
    : undefined;
  const i = current ? guide.indexOf(current) : -1;
  const go = (c: GuideChapter) => {
    setTerm(null);
    open({ kind: 'guide', chapter: c.id, ...(from ? { from } : {}) });
    window.scrollTo(0, 0);
  };
  return (
    <main className="map guide-screen">
      <ScreenHeader
        title="Guide"
        {...(from && from.kind !== 'map'
          ? { back: { label: from.kind === 'puzzle' ? 'Puzzle' : 'Level summary', to: from } }
          : {})}
      />
      <div className="guide-layout">
        <nav className="guide-toc" aria-label="Chapters">
          <ol>
            {guide.map((c) => (
              <li key={c.id} className={c === current ? 'now' : ''}>
                <button
                  className="link"
                  onClick={() => go(c)}
                  aria-current={c === current ? 'page' : undefined}
                >
                  {c.title}
                </button>
                <span className="note">
                  {' '}
                  {c.levels.length > 1 ? `${c.levels[0]}–${c.levels.at(-1)}` : c.levels[0]}
                </span>
              </li>
            ))}
          </ol>
        </nav>
        {current && (
          <article className="guide-chapter" aria-label={current.title}>
            <h1>{current.title}</h1>
            <p className="note">Goes with {current.levels.map((l) => levelLabel(l)).join('; ')}.</p>
            {def && (
              <aside className="term-box" role="status">
                <b>{def.term}:</b> {def.definition}{' '}
                <button className="link" onClick={() => setTerm(null)}>
                  Close
                </button>
              </aside>
            )}
            <Body body={current.body} onTerm={setTerm} />
            <h2>Sources</h2>
            <ol className="guide-sources">
              {current.sources.map((s, k) => (
                <li key={k}>{s}</li>
              ))}
            </ol>
            <div className="row guide-nav">
              {i > 0 && <button onClick={() => go(guide[i - 1]!)}>← {guide[i - 1]!.title}</button>}
              {i >= 0 && i + 1 < guide.length && (
                <button onClick={() => go(guide[i + 1]!)}>{guide[i + 1]!.title} →</button>
              )}
            </div>
          </article>
        )}
      </div>
    </main>
  );
}

/** A link to the chapter of a level, for puzzle and level screens. */
export function GuideLink({ level, from }: { level: string; from: Screen }) {
  const bundle = useGame((s) => s.bundle)!;
  const open = useGame((s) => s.open);
  const c = chapterOf(bundle.guide, level);
  if (!c) return null;
  return (
    <Fragment>
      <button className="link" onClick={() => open({ kind: 'guide', chapter: c.id, from })}>
        Read in the Guide: {c.title}
      </button>
    </Fragment>
  );
}
