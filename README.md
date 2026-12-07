# CPU Tutor

Build a working computer from one NAND gate, then program it.

CPU Tutor is a static, offline web game. You start with a single NAND gate, build every other part
from it, and end with an 8-bit CPU that runs programs you write in its own machine code. Each
puzzle you solve becomes a chip in your parts bin, so the next puzzle builds on your own work.

It is a game that teaches: every puzzle has hints, a worked solution and review cards, and a
built-in Guide explains the ideas behind each level with sources.

## What you learn

The course has 23 levels and 112 puzzles, in seven parts:

| Part | Levels |
| --- | --- |
| Logic | Signals and transistors, the NAND world, Boolean algebra, building blocks |
| Arithmetic | Data representation, adders, shifts and the ALU |
| Memory | Latches and flip-flops, registers and buses, state machines, RAM and register files |
| Datapath | The datapath, the instruction set and the control unit |
| Programs | Branches, the stack and subroutines, assembly, I/O and interrupts, a capstone |
| Modern core | Pipelining, caches and virtual memory, out-of-order and SMT cores, hardware for AI |
| Beyond | Verilog, floating point, side channels, system calls, reviewing AI-written hardware |

Side quests go deeper: a carry-lookahead adder, clocked RAM, memory ordering between cores,
memory disambiguation, branch target buffers, TLB misses, precise exceptions and power.

## How to play

- **Map:** pick the next puzzle. Each level ends with a boss that puts its parts together.
- **Workbench:** place parts on the canvas, wire them, and run the tests. A failed run stops at
  the first wrong row and shows what to check.
- **Programs and worksheets:** later puzzles ask you to write assembly for your CPU, or to trace
  a pipeline, a cache or a reorder buffer by hand.
- **Help:** three hints per puzzle, then a worked solution. Hints cost points; points cannot be
  bought or farmed.
- **Review:** cards for the terms you met come back on a spaced-repetition schedule. A daily
  puzzle, a Codex of every term, achievements and stats keep track of your progress.
- **Guide:** twelve chapters that explain each level, with links to the puzzles and a list of
  sources.

Your progress stays in your browser. You can export it to a file or a link and load it on another
device. The game installs as an app and runs offline.

## Run it

Needs Node.js 24 or newer (see `.nvmrc`).

```
npm ci
npm run dev
```

Then open http://localhost:5173.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Build the content and start the game at http://localhost:5173 |
| `npm run build` | Static build in `dist/`; it runs from any static host |
| `npm run preview` | Serve `dist/` locally |
| `npm test` | Unit tests (engine, grading, economy, review schedule, saves) |
| `npm run test:ui` | Playwright UI tests against `dist/`, including a full playthrough of every puzzle (run `npm run build` first) |
| `npm run build:content -- --check` | Check all content: every reference solution passes and every listed wrong answer fails |
| `npm run grade -- <puzzle.yaml> <netlist.json>` | Grade one circuit from the command line |
| `npm run economy` | Check that a player who opens every hint keeps a positive balance |
| `npm run package:playtest` | A single-file version of the game in `release/` that opens from disk |
| `npm run lint`, `npm run typecheck`, `npm run format:check` | Code checks |

## Deploy to GitHub Pages

The workflow in `.github/workflows/pages.yml` checks the content, builds the game and publishes it
on every push to `main`. To turn it on once: in the repository, open **Settings → Pages** and set
**Source** to **GitHub Actions**. The site then appears at `https://<user>.github.io/<repository>/`.

The build uses relative paths by default. The workflow sets `BASE_PATH` to the site path, so the
assets, the web manifest and the offline cache all work under it.

## How it is built

- TypeScript, React and Vite; a static build with no server and no network calls at run time.
- A pure TypeScript simulation engine (`src/engine/`) grades every circuit and program. The app,
  the command-line grader and the content checks all use the same engine.
- A custom Canvas 2D circuit editor (`src/ui/workbench/`).
- Content as data: puzzles, hints, solutions, cards and the Guide are YAML and Markdown files in
  `content/`. Solutions ship scrambled until they are unlocked.
- Deterministic: the same circuit, inputs, content and save always give the same grade, points and
  review schedule. Progress is an append-only event log in IndexedDB.
- Spaced repetition with ts-fsrs; offline install with vite-plugin-pwa.

## Project layout

| Path | Contents |
| --- | --- |
| `content/` | Puzzles, solutions, diagrams, review cards, the Codex and the Guide |
| `schemas/` | JSON schemas for puzzle files and the netlist format |
| `src/engine/` | Netlists, simulation, test runner, metrics and the course CPU |
| `src/core/` | Seeded random numbers, points ledger, progress, review schedule |
| `src/storage/` | Save storage, export and import |
| `src/ui/` | The screens: map, workbench, program and worksheet benches, review, Guide |
| `scripts/` | Content build, grader, economy check, playtest package |
| `tests/`, `e2e/` | Unit tests and Playwright UI tests |
| `CLAUDE.md` | The rules every code change follows |
