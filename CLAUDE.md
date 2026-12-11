# CLAUDE.md — Gamified CPU Tutor

Read this file at the start of every session. It holds the rules that every change must follow.

## What we build

A static, offline web game. The player builds a working 8-bit CPU from NAND gates, then programs it in their own machine code. The game is like Turing Complete, but it teaches: every puzzle has authored hints, a worked solution, and review cards.

- Full plan: `docs/PLAN.md` (source of truth; read it before any large change).
- Course content source: `docs/CURRICULUM.md` (levels L00–L21, terms, boss builds, STE-80 rules).
- Progress log: `docs/PROGRESS.md` (read it first; update it at the end of every session).
- Session prompts: `docs/SESSIONS.md`.
- UI and UX design guide: `docs/DESIGN.md` (look, tone, colour, type, motion, celebrations, components). Read it before any change to a screen, a style, UI text or the canvas renderer.

## Hard rules (version 1)

1. **Static only.** The app is plain HTML, JS and JSON. No server, no backend, no database, no accounts, no network calls at run time.
2. **Out of scope for now:** AI tutor, payments, live content updates, leaderboards, analytics that leave the device. Do not add code for them. Keep the seams (storage interface, separate solution files) so they can come later.
3. **Deterministic.** The same circuit, inputs, content version and save file always give the same grade, points, hints, unlocks and review schedule.
   - Never use `Math.random()`. Use the seeded generator in `src/core/rng.ts` (mulberry32 or similar).
   - Never use the current time to decide a result. Time is stored only. The one exception is the daily-puzzle seed, made from the local date.
   - FSRS (ts-fsrs) runs with fuzz off and fixed parameters.
   - Every score is a pure function of the stored event log and the content version.
4. **The engine is the source of truth.** Grading, misconception detection and content checks all call the same simulation engine. Never grade with a second implementation.
5. **Content is data.** Puzzles, hints, solutions, cards and text live in `content/` as YAML. Code never hard-codes puzzle content.
6. **Every reference solution passes and every listed wrong answer fails, in CI.** A content change that breaks this must not merge.
7. **Points cannot be bought, gifted or reset to farm.** All point changes go through the ledger, with a reason.

## Stack

- TypeScript (strict) everywhere. React + Vite (static build). Zustand for state.
- Simulation engine: pure TypeScript in `src/engine/`, no UI imports, run in a Web Worker in the app and directly in Node for CLI and tests.
- Circuit editor: a custom Canvas 2D renderer (`src/ui/workbench/CircuitCanvas.tsx`, `draw.ts`, `layout.ts`). It replaced React Flow after the renderer benchmark (2026-12-05). PixiJS/WebGL only if 10,000+ gates lag.
- Storage: IndexedDB via Dexie, behind one interface in `src/storage/` (no other module touches IndexedDB).
- PWA via vite-plugin-pwa. Spaced repetition via ts-fsrs.
- Tests: Vitest (engine, economy, scheduler, replay), Playwright (UI).
- Ask before adding any dependency not listed here.

## Suggested layout

```
content/            puzzle YAML, cards, strings; solutions/ in separate files
schemas/            JSON schemas for puzzle files and the netlist format
src/engine/         netlist, evaluation, test runner, metrics (gates, depth)
src/core/           rng, points ledger, mastery formulas, FSRS wrapper
src/storage/        storage interface + IndexedDB implementation + export/import
src/ui/             React screens: map, workbench, help panel, review, codex
scripts/            content build, engine CLI (grade), economy simulation, stats merge
tests/              unit, property, replay (recorded save files) tests
```

## Data rules

- Progress is an append-only event log. Derived values (points balance, mastery, stars) are computed from it, never stored alone.
- Every puzzle has a stable `id`. Every save stores the `content_version`. Renames need a migration entry.
- Solutions live in separate files and stay scrambled in the bundle until unlocked.
- Export and import must round-trip exactly: export → import → export gives identical files.

## Teach everything you use

The app teaches everything it uses. Every term, acronym and concept is explained in a lesson before the first puzzle that needs it, in plain words, with a drawn diagram where it helps. Spell out acronyms at first use. Never rely on outside knowledge: a beginner must not have to search the web. Each level opens with its lesson (`content/lessons/LXX.md` and `LXX-lesson.yaml`, with a short self-check); a lesson lists the terms it teaches and writes each as [[term]] or **term**. The content check fails the build if a puzzle names a term that no earlier lesson teaches (`docs/DESIGN.md` section 14, item 17).

## Backgrounds

Text sits only on a plain colour: no grid, stripes, gradient or image behind it. The page ground is plain on every screen; only the circuit canvas has a grid, and its labels sit on plates. The playthrough test checks every screen (`e2e/plain.ts`; `docs/DESIGN.md` section 14, item 14).

## Diagrams

Draw every circuit, schematic or picture as an SVG in `content/diagrams/` (themed by class, with an `alt` text). Never draw one with text characters: text figures are for program listings, traces and tables only. The content check enforces this (see `docs/DESIGN.md` section 14, item 13).

## Writing rules for in-game text (STE-80)

Briefs, hints, solutions, card text and UI text follow about 80% of ASD-STE100 Simplified Technical English: short sentences (instructions ≤ 20 words, descriptions ≤ 25), verb first in instructions, active voice, one word for one meaning, define each technical term once in one sentence. See `docs/CURRICULUM.md` for the full rules.

## How to work

- One milestone per session (see `docs/SESSIONS.md`). Do not start the next milestone without being asked.
- After every UI change, take screenshots of every affected screen (both themes, 1440 × 900 and 1100 px wide) and check them against `docs/DESIGN.md` sections 14 and 15 (header, back, alignment, headings, grid, wrapping) before you call the change done.
- Write tests with the code. Engine changes need unit tests and, where useful, property tests against truth tables.
- Keep functions pure where possible; keep side effects in `src/storage/` and the UI.
- At the end of a session, update `docs/PROGRESS.md`: done, next, decisions (with the reason), open problems.
