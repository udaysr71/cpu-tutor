/**
 * UI tests of the built game: a new game, a puzzle built by hand, hints, a save import,
 * the review queue and the boss screen. Each test starts with a fresh browser profile.
 */
import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import type { AttemptEvent, EventPayload, GameEvent } from '../src/core/events.ts';
import { displayAnswer, type Netlist, type Puzzle } from '../src/engine/index.ts';
import { exportSave, packSave } from '../src/storage/index.ts';
import { buildContent, loadContent } from '../scripts/lib/content.ts';
import { recordWithPoints } from '../scripts/lib/economy.ts';
import type { DocNode, PartKind } from '../src/ui/workbench/doc.ts';
import { controlRect, partRect, pinPoint, type Point } from '../src/ui/workbench/layout.ts';
import { shareCode } from '../src/ui/workbench/clip.ts';
import { netlistDoc } from '../src/ui/workbench/startDoc.ts';
import type { PuzzlePins } from '../src/engine/index.ts';

const content = loadContent(fileURLToPath(new URL('../content', import.meta.url)));
const bundle = buildContent(content).bundle;
const START = bundle.economy.start_points;

const empty: Netlist = {
  format: 'cpu-tutor/netlist',
  version: 1,
  name: 'x',
  inputs: [],
  outputs: [],
  parts: [],
  wires: [],
};
const pass = (puzzle: string, section?: string): EventPayload => ({
  type: 'attempt',
  puzzle,
  ...(section ? { section } : {}),
  content_version: bundle.content_version,
  status: 'pass',
  stars: 3,
  gate_count: 1,
  depth: 1,
  netlist: empty,
});

/** A save file where every puzzle before `until` passed, long ago (so its cards are due). */
function saveUntil(until: string, extra: EventPayload[] = []): string {
  const at = '2026-01-01T09:00:00.000Z';
  let log: GameEvent[] = recordWithPoints([], { type: 'game_started' }, bundle, at);
  for (const p of bundle.puzzles) {
    if (p.id === until) break;
    // L00 opens no later puzzle, so these saves leave it unplayed (as before it existed).
    if (p.level === 'L00') continue;
    log = recordWithPoints(log, pass(p.id), bundle, at);
  }
  for (const e of extra) log = recordWithPoints(log, e, bundle, at);
  return exportSave(log, bundle.content_version);
}

/** Opens the "More" disclosure of the right panel (circuit size, number format, code, keys). */
async function openMore(page: Page) {
  const more = page.locator('details.more-box');
  if (!(await more.evaluate((d) => (d as HTMLDetailsElement).open)))
    await more.locator('> summary').click();
}

async function importSave(page: Page, text: string) {
  page.once('dialog', (d) => void d.accept());
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'save.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(page.getByText('Progress imported.')).toBeVisible();
}

/** The canvas editor: place parts at the pointer and drag wires between pins. */
function canvasOf(page: Page) {
  const cv = page.locator('canvas.circuit-canvas');
  const parts = page.locator('.part-item');
  async function node(id: string): Promise<DocNode> {
    const el = page.locator(`.part-item[data-id="${id}"]`);
    const [kind, x, y] = await Promise.all(
      ['data-kind', 'data-x', 'data-y'].map((a) => el.getAttribute(a)),
    );
    return {
      id,
      type: 'part',
      position: { x: Number(x), y: Number(y) },
      data: { kind: kind as PartKind, width: 1 },
    };
  }
  const view = async () =>
    (await cv.getAttribute('data-view'))!.split(',').map(Number) as [number, number, number];
  /** Page point of a world point, from the view transform the canvas publishes. */
  async function at(p: Point) {
    const [k, tx, ty] = await view();
    const box = (await cv.boundingBox())!;
    return { x: box.x + p.x * k + tx, y: box.y + p.y * k + ty };
  }
  const pin = async (id: string, name: string, side: 'in' | 'out') =>
    at(pinPoint(await node(id), name, side)!);
  const ids = () => parts.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id!));
  return {
    cv,
    view,
    node,
    at,
    pin,
    wires: page.locator('.wire-item'),
    /** Places a part with its key at an offset from the canvas centre; returns its id. */
    async place(key: string, dx: number, dy: number): Promise<string> {
      const box = (await cv.boundingBox())!;
      const before = await ids();
      await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
      await page.keyboard.press(key);
      await expect(parts).toHaveCount(before.length + 1);
      return (await ids()).find((id) => !before.includes(id))!;
    },
    async wire(from: [string, string], to: [string, string]) {
      const a = await pin(from[0], from[1], 'out');
      const b = await pin(to[0], to[1], 'in');
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
      await page.mouse.move(b.x, b.y, { steps: 4 });
      await page.mouse.up();
    },
  };
}

const balance = (page: Page) => page.locator('.balance');
/** The chip whose title starts with `title` (a locked chip's hidden text names the one before it). */
const card = (page: Page, title: string) =>
  page.locator('.puzzle-card').filter({
    has: page
      .locator('.puzzle-title')
      .getByText(new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)),
  });
const byTitle = (title: string) => bundle.puzzles.find((x) => x.title.startsWith(title));

/** Reads the lesson of a level: answers its self-check and goes back to the map. */
async function readLesson(page: Page, level: string) {
  const src = content.puzzles.find((e) => e.puzzle.id === `${level}-lesson`)!.puzzle as Puzzle;
  await card(page, src.title).click();
  for (const f of src.worksheet!.fields) {
    const name = `${f.label}${f.kind === 'number' && f.base === 16 ? ' (hex)' : ''}`;
    await page.getByLabel(name, { exact: true }).fill(displayAnswer(f));
  }
  await page.getByRole('button', { name: /^Check/ }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
  const close = page.locator('.pass-moment .pm-close');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.getByRole('button', { name: '← Map' }).click();
}

/** Opens a puzzle from the map, reading its level's lesson first when the puzzle waits for it. */
async function openPuzzle(page: Page, title: string) {
  const c = card(page, title).first();
  if (await c.isDisabled()) {
    await readLesson(page, byTitle(title)!.level);
  }
  await card(page, title).first().click();
  // A puzzle that a lesson section moved to opens on its "Before you start" page.
  if (byTitle(title)?.before) await page.getByRole('button', { name: 'Start the puzzle' }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /^(Start|Continue)/ }).click();
  await expect(page.getByRole('heading', { name: 'CPU Tutor' })).toBeVisible();
});

test('a new game shows the map, the start points and only the first puzzles open', async ({
  page,
}) => {
  await expect(balance(page)).toContainText(String(START));
  // Each level opens with its lesson: a new game can read the first two, and play nothing yet.
  await expect(card(page, 'Lesson: switches, bits and transistors')).toBeEnabled();
  await expect(card(page, 'Lesson: logic gates and NAND')).toBeEnabled();
  await expect(card(page, 'NOT from NAND')).toBeDisabled();
  await expect(page.locator('.puzzle-card[aria-disabled="true"]')).toHaveCount(
    bundle.puzzles.length - 2,
  );
  await expect(page.getByText('Boss · 0 of 3')).toHaveCount(0); // locked bosses say "Locked"
});

test('build NOT by hand, pass, earn points and pack the chip', async ({ page }) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  // Place a NAND at the pointer, then wire it.
  const nand = await c.place('n', 0, 120);
  await c.wire(['in1', 'out'], [nand, 'a']);
  await c.wire(['in1', 'out'], [nand, 'b']);
  await c.wire([nand, 'out'], ['out1', 'in']);
  await expect(c.wires).toHaveCount(3);

  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.getByRole('heading', { name: 'Passed' })).toBeVisible();
  await expect(page.locator('.result .earned')).toContainText('+30 points');
  await expect(page.locator('.result')).toContainText('Reference circuit: 1 NAND, depth 1.');
  // The goal table shows every row of the puzzle and your circuit's value on each.
  await expect(page.locator('.goal-count')).toHaveText('2 of 2 rows match');
  await expect(balance(page)).toContainText(String(START + 30));
  // The canvas marks the slowest path; the panel gives its length against the 3-star target.
  await expect(c.cv).toHaveAttribute('data-critical', `in1 ${nand} out1`);
  await expect(page.locator('.slowest')).toContainText('Slowest path: 1 NAND');
  await page.getByRole('button', { name: 'Pack as chip NOT' }).click();
  await expect(page.getByText('NOT is in your parts bin.')).toBeVisible();
});

test('canvas editing: toggle an input, move a part, select and delete a wire, undo, zoom', async ({
  page,
}) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const out = page.locator('dt', { hasText: /^OUT$/ }).locator('xpath=following-sibling::dd[1]');
  // Wire A straight to OUT, then click the toggle of A.
  await c.wire(['in1', 'out'], ['out1', 'in']);
  await expect(c.wires).toHaveCount(1);
  await expect(out).toHaveText('0');
  const ctl = controlRect(await c.node('in1'))!;
  const t = await c.at({ x: ctl.x + ctl.w / 2, y: ctl.y + ctl.h / 2 });
  await page.mouse.click(t.x, t.y);
  await expect(out).toHaveText('1');

  // Drag a part by its body: it moves and snaps to the 20-unit grid.
  const nand = await c.place('n', 0, 150);
  const before = await c.node(nand);
  const r = partRect(before);
  const from = await c.at({ x: r.x + r.w / 2, y: r.y + r.h - 4 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 50, from.y + 30, { steps: 5 });
  await page.mouse.move(from.x + 100, from.y + 60, { steps: 5 });
  await page.mouse.up();
  const after = await c.node(nand);
  expect(after.position.x).toBeGreaterThan(before.position.x);
  expect(after.position.y).toBeGreaterThan(before.position.y);
  expect(after.position.x % 20).toBe(0);
  expect(after.position.y % 20).toBe(0);

  // Click the wire to select it, delete it, then undo the delete.
  const a = await c.pin('in1', 'out', 'out');
  const b = await c.pin('out1', 'in', 'in');
  await page.mouse.click((a.x + b.x) / 2, (a.y + b.y) / 2);
  await expect(c.wires.first()).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('Delete');
  await expect(c.wires).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(c.wires).toHaveCount(1);

  // The wheel zooms in around the pointer.
  const [k0] = await c.view();
  const box = (await c.cv.boundingBox())!;
  await page.mouse.move(box.x + 50, box.y + 50);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await c.view())[0]).toBeGreaterThan(k0);

  // A plain wire from A to OUT is a known mistake: the run fails and the error log shows it.
  // First click the unwired NAND and delete it.
  const zoomed = await c.cv.getAttribute('data-view');
  await page.keyboard.press('f');
  await expect(c.cv).not.toHaveAttribute('data-view', zoomed!);
  const moved = partRect(await c.node(nand));
  const body = await c.at({ x: moved.x + moved.w / 2, y: moved.y + moved.h - 4 });
  await page.mouse.click(body.x, body.y);
  await expect(page.locator(`.part-item[data-id="${nand}"]`)).toHaveAttribute(
    'data-selected',
    'true',
  );
  await page.keyboard.press('Delete');
  await expect(page.locator('.part-item')).toHaveCount(2);
  await page.getByRole('button', { name: /Run tests/ }).click();
  await expect(page.getByText('Some tests fail.')).toBeVisible();
  await page.getByRole('button', { name: '← Map' }).click();
  await page.getByRole('button', { name: 'Stats' }).click();
  await expect(page.locator('.error-log')).toContainText('No inversion');
  // The mistake's error card is now in the deck, due at once.
  await page.getByRole('button', { name: '← Map' }).click();
  await page.getByRole('button', { name: /Review \(1 due\)/ }).click();
  await expect(page.getByText('What is wrong with this circuit?')).toBeVisible();
});

test('the Codex lists the terms of opened puzzles and searches them', async ({ page }) => {
  await page.getByRole('button', { name: 'Codex' }).click();
  await expect(page.getByText(`0 of ${bundle.codex.length} terms met.`)).toBeVisible();
  await page.getByRole('button', { name: '← Map' }).click();
  await openPuzzle(page, 'NOT from NAND');
  await page.getByRole('button', { name: '← Map' }).click();
  await page.getByRole('button', { name: 'Codex' }).click();
  // Reading the L01 lesson meets every term it teaches.
  const l01 = bundle.puzzles.find((p) => p.id === 'L01-lesson')!;
  await expect(
    page.getByText(`${l01.terms.length} of ${bundle.codex.length} terms met.`),
  ).toBeVisible();
  const terms = page.locator('.codex-entry dt');
  await expect(terms).toHaveCount(l01.terms.length);
  await page.getByLabel('Search the Codex').fill('opposite');
  await expect(terms).toHaveText(['NOT']);
  // Each term links to the lesson that teaches it.
  await page.getByRole('button', { name: 'Read the lesson: Lesson: logic gates and NAND' }).click();
  await expect(page.getByRole('heading', { name: 'Lesson: logic gates and NAND' })).toBeVisible();
});

test('hint 1 is free, hint 2 needs a run after it and costs points after a confirm', async ({
  page,
}) => {
  await openPuzzle(page, 'NOT from NAND');
  await page.getByRole('button', { name: 'Open hint 1 · free' }).click();
  // The next paid hint opens only after a failed run since hint 1.
  await expect(page.getByRole('button', { name: 'Open hint 2 · 5 points' })).toBeDisabled();
  await expect(page.locator('.hint-guard')).toHaveText(
    'Try hint 1 first: change your circuit and run the tests once more.',
  );
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  await c.wire(['in1', 'out'], ['out1', 'in']);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.report')).toContainText('Almost. Some tests fail.');
  await page.getByRole('button', { name: 'Open hint 2 · 5 points' }).click();
  await expect(page.getByText('Hint 2 opened. −5 points.')).toBeVisible();
  await expect(balance(page)).toContainText(String(START - 5));
  await expect(page.locator('.hints li.open')).toHaveCount(2);
});

test('an imported save puts due cards in the review queue; a review earns 1 point', async ({
  page,
}) => {
  await importSave(page, saveUntil('L01-and'));
  const before = START + 30; // NOT: pass 10, stars 10, no fail 5, no paid hint 5
  await expect(balance(page)).toContainText(String(before));
  await page.getByRole('button', { name: /Review \(2 due\)/ }).click();
  await expect(page.getByText('2 cards due')).toBeVisible();
  await page.getByRole('button', { name: '3', exact: true }).click();
  await page.getByRole('button', { name: 'Good' }).click();
  await expect(balance(page)).toContainText(String(before + 1));
  await expect(page.getByText('1 card due')).toBeVisible();
});

test('sure but wrong: the card shows on the stats screen; the deck exports to Anki', async ({
  page,
}) => {
  await importSave(page, saveUntil('L01-and'));
  await page.getByRole('button', { name: /Review \(2 due\)/ }).click();
  await page.getByRole('button', { name: '5 · Sure' }).click();
  await expect(page.getByText('Confidence 5 of 5.')).toBeVisible();
  await page.getByRole('button', { name: 'Again' }).click();
  await expect(page.getByText('1 card due')).toBeVisible();

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export to Anki' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('cpu-tutor-anki.txt');
  const chunks = (await (await file.createReadStream()).toArray()) as Buffer[];
  const lines = Buffer.concat(chunks).toString('utf8').trimEnd().split('\n');
  expect(lines[0]).toBe('#separator:semicolon');
  expect(lines.slice(5)).toHaveLength(2);

  await page.getByRole('button', { name: '← Map' }).click();
  await page.getByRole('button', { name: 'Stats' }).click();
  await expect(page.getByRole('heading', { name: 'Mastery' })).toBeVisible();
  await expect(page.locator('.mastery-map')).toContainText('universal gate');
  await expect(page.getByRole('heading', { name: 'Sure but wrong' })).toBeVisible();
});

test('the boss screen opens the mastery check after all sections and passes with 5 of 5', async ({
  page,
}) => {
  const sections = ['xor4', 'majority', 'parity'].map((s) => pass('L02-boss', s));
  await importSave(page, saveUntil('L02-boss', sections));
  await openPuzzle(page, 'Gate workshop');
  await expect(page.getByText('Sections · 3 of 3 passed')).toBeVisible();
  // Right answers, from content/puzzles/L02/L02-boss.yaml.
  const right = [1, 0, 1, 1, 1];
  const questions = page.locator('.questions > li');
  for (const [i, a] of right.entries())
    await questions.nth(i).locator('input[type=radio]').nth(a).check();
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByText('5 of 5 right.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Boss cleared' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Next: Lesson: choosing and routing bits' }),
  ).toBeVisible();
});

test('build a boss section by hand: XOR from 4 NANDs passes and counts for the boss', async ({
  page,
}) => {
  await importSave(page, saveUntil('L02-boss'));
  await openPuzzle(page, 'Gate workshop');
  await openPuzzle(page, 'XOR from 4 NANDs');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  // Place 4 NANDs at the pointer, in a column right of the inputs.
  const ids: string[] = [];
  for (const [dx, dy] of [
    [-60, -150],
    [80, -230],
    [80, -70],
    [220, -150],
  ] as const)
    ids.push(await c.place('n', dx, dy));
  const [n, p, q, o] = ids as [string, string, string, string];
  const wire = c.wire;
  await wire(['in1', 'out'], [n, 'a']);
  await wire(['in2', 'out'], [n, 'b']);
  await wire(['in1', 'out'], [p, 'a']);
  await wire([n, 'out'], [p, 'b']);
  await wire(['in2', 'out'], [q, 'a']);
  await wire([n, 'out'], [q, 'b']);
  await wire([p, 'out'], [o, 'a']);
  await wire([q, 'out'], [o, 'b']);
  await wire([o, 'out'], ['out1', 'in']);
  await expect(c.wires).toHaveCount(9);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.getByRole('heading', { name: 'Passed' })).toBeVisible();
  await expect(page.getByText(/^Best: ★★★3 of 3 stars · 4 NAND$/)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Gate workshop' }).click();
  await expect(page.getByText('Sections · 1 of 3 passed')).toBeVisible();
});

test('a failed run stops at the first wrong row, sets the switches to it and names the mistake', async ({
  page,
}) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  await c.wire(['in1', 'out'], ['out1', 'in']);
  // Set A to 1 with the goal table; the run must set it back to the wrong row, A = 0.
  const rows = page.locator('.goal-table tbody tr');
  await rows.nth(1).click();
  await expect(rows.nth(1)).toHaveClass(/lit/);
  await page.getByRole('button', { name: 'Run tests' }).click();
  const report = page.locator('.report');
  await expect(report.locator('.rows li')).toHaveCount(1);
  await expect(rows.nth(0)).toHaveClass(/first-wrong/);
  await expect(rows.nth(0)).toHaveClass(/lit/);
  await expect(report.locator('.mistake-name')).toHaveText('Known mistake: No inversion');
  await report.getByRole('button', { name: 'Show all 2 rows' }).click();
  await expect(report.locator('.rows li')).toHaveCount(2);
});

test('copy, paste and duplicate parts; the draft comes back after a reload', async ({ page }) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const parts = page.locator('.part-item');
  const nand = await c.place('n', 0, 150);
  const r = partRect(await c.node(nand));
  const body = await c.at({ x: r.x + r.w / 2, y: r.y + r.h - 4 });
  await page.mouse.click(body.x, body.y);
  await expect(page.locator(`.part-item[data-id="${nand}"]`)).toHaveAttribute(
    'data-selected',
    'true',
  );
  await page.keyboard.press('Control+c');
  await page.mouse.move(body.x + 200, body.y);
  await page.keyboard.press('Control+v');
  await expect(parts).toHaveCount(4);
  await page.keyboard.press('Control+d');
  await expect(parts).toHaveCount(5);
  await page.keyboard.press('Control+z');
  await expect(parts).toHaveCount(4);

  // The canvas is saved as a draft: after a reload the pasted part is still there.
  await page.waitForTimeout(800);
  await page.reload();
  await page.getByRole('button', { name: /^(Start|Continue)/ }).click();
  await openPuzzle(page, 'NOT from NAND');
  await expect(parts).toHaveCount(4);
});

test('lint checks list problems with a hint; a click selects the parts', async ({ page }) => {
  await openPuzzle(page, 'NOT from NAND');
  const lint = page.locator('details.lint');
  await expect(lint.locator('summary')).toHaveText('Checks: 2 things to look at');
  await lint.locator('summary').click();
  await lint.getByRole('button', { name: 'Output with no wire · 1 part' }).click();
  await expect(page.locator('.part-item[data-id="out1"]')).toHaveAttribute('data-selected', 'true');
  await expect(lint.getByRole('button', { name: 'Unused input · 1 part' })).toBeVisible();
  // A NAND with no wires adds a floating input and an unused part.
  const c = canvasOf(page);
  await c.place('n', 0, 150);
  await expect(lint.locator('summary')).toHaveText('Checks: 4 things to look at');
  await expect(lint).toContainText('so it reads 0');
});

test('a circuit code copies the circuit and loads it back; a wrong puzzle refuses it', async ({
  page,
}) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const nand = await c.place('n', 0, 150);
  await c.wire(['in1', 'out'], [nand, 'a']);
  await c.wire(['in1', 'out'], [nand, 'b']);
  await c.wire([nand, 'out'], ['out1', 'in']);
  await openMore(page);
  const share = page.locator('details.share-box');
  await share.locator('summary').click();
  await share.getByRole('button', { name: 'Copy circuit code' }).click();
  const code = await share.getByLabel('Circuit code').inputValue();
  expect(code).toMatch(/^CPU1-/);

  // Clear the canvas, then load the code: the circuit comes back and passes.
  await page.locator('.part-item').first().waitFor();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
  await expect(c.wires).toHaveCount(0);
  await share.getByLabel('Paste a code').fill(code);
  await share.getByRole('button', { name: 'Load code' }).click();
  await expect(share.getByRole('status')).toHaveText('Circuit loaded. Press Ctrl+Z to undo.');
  await expect(c.wires).toHaveCount(3);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.getByRole('heading', { name: 'Passed' })).toBeVisible();

  // AND has two inputs, so the NOT circuit does not fit.
  await page.getByRole('button', { name: '← Map' }).click();
  await openPuzzle(page, 'AND from NAND');
  await openMore(page);
  await share.locator('summary').click();
  await share.getByLabel('Paste a code').fill(code);
  await share.getByRole('button', { name: 'Load code' }).click();
  await expect(share.getByRole('status')).toHaveText(
    'The pins of this circuit are not the pins of this puzzle.',
  );
});

test('touch: one finger moves a part and draws a wire', async ({ page }) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const nand = await c.place('n', 0, 150);
  const cdp = await page.context().newCDPSession(page);
  const touch = async (points: { x: number; y: number }[]) => {
    const [first, ...rest] = points;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first!] });
    for (const p of rest)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const steps = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Array.from({ length: 9 }, (_, i) => ({
      x: a.x + ((b.x - a.x) * i) / 8,
      y: a.y + ((b.y - a.y) * i) / 8,
    }));

  const before = await c.node(nand);
  const r = partRect(before);
  const from = await c.at({ x: r.x + r.w / 2, y: r.y + r.h - 4 });
  await touch(steps(from, { x: from.x + 100, y: from.y + 60 }));
  await expect.poll(async () => (await c.node(nand)).position.x).toBeGreaterThan(before.position.x);

  await touch(steps(await c.pin('in1', 'out', 'out'), await c.pin(nand, 'a', 'in')));
  await expect(c.wires).toHaveCount(1);
});

test('a named mistake earns a secret achievement: a toast, then the achievements screen', async ({
  page,
}) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  await c.wire(['in1', 'out'], ['out1', 'in']);
  await page.getByRole('button', { name: 'Run tests' }).click();
  const toast = page.locator('.achievement-toast');
  await expect(toast).toContainText('Achievement: Copy, not invert');
  await page.getByRole('button', { name: '← Map' }).click();
  await page.getByRole('button', { name: 'Achievements' }).click();
  await expect(page.getByText(`1 of ${bundle.achievements.length} earned.`)).toBeVisible();
  await expect(page.locator('.achievement.earned')).toContainText('Copy, not invert');
  // Other secret ones stay hidden.
  await expect(page.locator('.achievement.locked', { hasText: 'Secret achievement' })).toHaveCount(
    bundle.achievements.filter((a) => a.secret).length - 1,
  );
});

test('a stuck player borrows a loaner chip; the next puzzles open', async ({ page }) => {
  const hint = (i: number): EventPayload => ({ type: 'hint_opened', puzzle: 'L01-not', hint: i });
  const fail: EventPayload = { ...(pass('L01-not') as AttemptEvent), status: 'fail', stars: 0 };
  await importSave(page, saveUntil('L01-not', [hint(0), fail, hint(1), fail, hint(2), fail]));
  await openPuzzle(page, 'NOT from NAND');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Borrow the NOT chip · free' }).click();
  await expect(page.locator('.loan-row')).toContainText('The reference NOT chip is in your');
  await page.getByRole('button', { name: '← Map' }).click();
  await expect(card(page, 'NOT from NAND')).toContainText('Loaner chip · not built');
  await expect(card(page, 'AND from NAND')).toBeEnabled();
  await expect(page.locator('.tray-chip.loaner')).toContainText('NOT');
});

test('a skip test: the L02 boss opens early; passing it skips L02 and lends XNOR', async ({
  page,
}) => {
  const early = [pass('L01-not'), pass('L01-or')];
  await importSave(page, saveUntil('L01-not', early));
  await expect(card(page, 'Gate workshop')).toContainText('Skip test');
  const sections = ['xor4', 'majority', 'parity'].map((s) => pass('L02-boss', s));
  await importSave(page, saveUntil('L01-not', [...early, ...sections]));
  await openPuzzle(page, 'Gate workshop');
  await expect(page.locator('.skip-note')).toContainText('Skip test.');
  const right = [1, 0, 1, 1, 1];
  const questions = page.locator('.questions > li');
  for (const [i, a] of right.entries())
    await questions.nth(i).locator('input[type=radio]').nth(a).check();
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByRole('heading', { name: 'Boss cleared' })).toBeVisible();
  await expect(page.locator('.achievement-toast')).toContainText('Skipped ahead');
  await page.getByRole('button', { name: '← Map' }).click();
  await expect(card(page, "De Morgan's law")).toContainText('Skipped · play for points');
  await expect(page.locator('.tray-chip.loaner')).toContainText('XNOR');
  await expect(card(page, 'Lesson: choosing and routing bits')).toBeEnabled();
});

test('a drill card asks for a choice; a wrong choice counts as Again', async ({ page }) => {
  await importSave(page, saveUntil('L02-xnor'));
  await page.getByRole('button', { name: /^Review/ }).click();
  const tag = page.locator('.review-card .card-tag');
  // Rate plain cards Good until the first drill card shows (the queue is interleaved).
  for (let i = 0; i < 20 && !(await tag.textContent())?.startsWith('drill'); i++) {
    await page.getByRole('button', { name: '3', exact: true }).click();
    await page.getByRole('button', { name: 'Good' }).click();
    await expect(page.locator('.review-strip li.done')).toHaveCount(i + 1);
  }
  await expect(tag).toContainText('drill');
  await page.getByRole('button', { name: '4', exact: true }).click();
  const choices = page.locator('.drill-choices button');
  expect(await choices.count()).toBeGreaterThanOrEqual(2);
  await choices.first().click();
  const verdict = page.locator('.drill-verdict');
  await expect(verdict).toBeVisible();
  if ((await verdict.textContent())!.startsWith('Not quite')) {
    await expect(page.getByRole('button', { name: 'Good' })).toBeDisabled();
    await expect(page.getByText('A wrong answer counts as Again.')).toBeVisible();
    await page.getByRole('button', { name: 'Again' }).click();
  } else {
    await expect(verdict).toContainText('Correct');
    await page.getByRole('button', { name: 'Good' }).click();
  }
  await expect(page.locator('.review-strip li.done')).not.toHaveCount(0);
});

test('the daily puzzle opens after L01, runs on the date, and keeps the best', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00'));
  // Not open yet: the tab still opens a screen that says what opens it.
  await page.getByRole('button', { name: /^Daily puzzle/ }).click();
  await expect(page.getByText(/It opens when you pass/)).toBeVisible();
  await page.getByRole('button', { name: '← Map' }).click();
  await importSave(page, saveUntil('L02-xnor'));
  await page.getByRole('button', { name: /^Daily puzzle/ }).click();
  await expect(page.getByRole('heading', { name: 'Daily puzzle · 2026-12-06' })).toBeVisible();
  await expect(page.locator('.goal-table tbody tr')).toHaveCount(8);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.getByRole('heading', { name: 'Solved' })).toHaveCount(0);
  // A save with a pass today: the map marks it, and the panel shows the best.
  const best: EventPayload = {
    type: 'daily_attempt',
    date: '2026-12-06',
    status: 'pass',
    gate_count: 9,
    depth: 4,
    netlist: empty,
  };
  await page.getByRole('button', { name: '← Map' }).click();
  await importSave(page, saveUntil('L02-xnor', [best]));
  await expect(page.getByRole('button', { name: 'Daily puzzle ✓' })).toBeVisible();
  await page.getByRole('button', { name: 'Daily puzzle ✓' }).click();
  await expect(page.getByRole('heading', { name: 'Solved' })).toBeVisible();
  await expect(page.locator('.daily-result')).toContainText('Your best today: 9 NAND');
});

test('World 2: a bus puzzle shows its values in the number format the player picks', async ({
  page,
}) => {
  await importSave(page, saveUntil('L04-ones'));
  await openPuzzle(page, "One's complement");
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  // The known mistake: copy A to OUT.
  await c.wire(['in1', 'out'], ['out1', 'in']);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.mistake-name')).toContainText('No inversion');
  const rows = page.locator('.rows li');
  await expect(rows.first()).toContainText('A 0x00 → OUT 0x00');
  await openMore(page);
  const formats = page.getByRole('radiogroup', { name: 'Number format' });
  await formats.getByRole('radio', { name: 'Bin', exact: true }).click();
  await expect(rows.first()).toContainText('A 0b00000000 → OUT 0b00000000');
  await formats.getByRole('radio', { name: 'Signed', exact: true }).click();
  await expect(page.locator('.first-fail')).toContainText('Expected OUT=-1, got OUT=0');
  await expect(formats.getByRole('radio', { name: 'Signed', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

/** Chip packs of the L01 chips, from the reference solutions. */
const packs = (...names: string[]): EventPayload[] =>
  names.map((name) => ({
    type: 'chip_packed',
    puzzle: `L01-${name.toLowerCase()}`,
    name,
    netlist: content.netlists[`solutions/L01-${name.toLowerCase()}.json`]!,
  }));

test('World 2: a worked example walks through the half adder, and its circuit passes', async ({
  page,
}) => {
  await importSave(page, saveUntil('L05-half', packs('NOT', 'AND', 'XOR')));
  await expect(card(page, 'Worked example: half adder')).toContainText('Worked example');
  await openPuzzle(page, 'Worked example: half adder');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  await expect(page.locator('.part-item')).toHaveCount(6);
  await expect(c.wires).toHaveCount(6);
  const walk = page.getByRole('region', { name: 'Worked example' });
  await walk.getByRole('button', { name: 'Start' }).click();
  await expect(walk).toContainText('Step 1 of 4');
  await walk.getByRole('button', { name: 'Next step' }).click();
  await walk.getByRole('button', { name: 'Next step' }).click();
  await expect(walk).toContainText('Step 3 of 4');
  await expect(walk).toContainText('The AND chip a gives the carry C = 1.');
  await walk.getByRole('button', { name: 'Next step' }).click();
  await expect(walk).toContainText('Press Run tests (T) to finish.');
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('World 2: a faded puzzle starts with its parts on the canvas and no wires', async ({
  page,
}) => {
  await importSave(page, saveUntil('L05-full', packs('NOT', 'AND', 'OR', 'XOR')));
  await expect(card(page, 'Full adder')).toContainText('Wire the parts');
  await openPuzzle(page, 'Full adder');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  // 5 pins, 5 chips that are needed and 1 NOT that is not.
  await expect(page.locator('.part-item')).toHaveCount(11);
  await expect(c.wires).toHaveCount(0);
  await expect(page.locator('.part-item[data-id="x1"]')).toHaveCount(1);
});

test('World 2: a staged boss section starts from the circuit of the section before it', async ({
  page,
}) => {
  const logic = content.netlists['solutions/L06-boss--logic.json']!;
  await importSave(
    page,
    saveUntil('L06-boss', [{ ...pass('L06-boss', 'logic'), netlist: logic } as EventPayload]),
  );
  await openPuzzle(page, 'L06 boss: the ALU');
  await page
    .getByRole('button', { name: /All eight operations/ })
    .first()
    .click();
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  // The logic unit's 12 parts and the pins A, B, OP (now 3 bits) and OUT.
  await expect(page.locator('.part-item')).toHaveCount(logic.parts.length + 4);
  // Every wire stays except the one from the old 2-bit OP pin.
  await expect(c.wires).toHaveCount(logic.wires.filter((w) => w.from !== 'OP').length);
});

test('World 3: the SR latch walkthrough steps through time; step back and reset work', async ({
  page,
}) => {
  await importSave(page, saveUntil('L07-sr', packs('NOT')));
  await openPuzzle(page, 'Worked example: SR latch');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const time = page.getByRole('region', { name: 'Time' });
  await expect(time).toContainText('Step 0');
  const walk = page.getByRole('region', { name: 'Worked example' });
  await walk.getByRole('button', { name: 'Start' }).click();
  for (let i = 0; i < 3; i++) await walk.getByRole('button', { name: 'Next step' }).click();
  await expect(walk).toContainText('Step 4 of 6');
  await expect(time).toContainText('Step 4');
  const q = page.locator('dt', { hasText: /^Q$/ }).locator('xpath=following-sibling::dd[1]');
  await expect(q).toHaveText('1');
  await expect(time.getByLabel('Timing strip')).toBeVisible();
  // Step back: Q goes back with the state, and the switches take the inputs of that step.
  await time.getByRole('button', { name: 'Step back' }).click();
  await expect(time).toContainText('Step 3');
  // The switches now show S = 1, R = 0. Were they still S = 0, R = 0, the next run would add a step.
  await page.waitForTimeout(300);
  await expect(time).toContainText('Step 3');
  await walk.getByRole('button', { name: 'Next step' }).click();
  await walk.getByRole('button', { name: 'Next step' }).click();
  await expect(walk).toContainText('Step 6 of 6');
  await expect(time.getByRole('status')).toContainText('does not settle');
  await page.keyboard.press('r');
  await expect(time).toContainText('Step 0');
  await expect(time.getByRole('status')).toHaveCount(0);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('World 3: a D latch with no enable fails at the step where it must hold', async ({ page }) => {
  const sr = content.netlists['solutions/L07-sr.json']!;
  await importSave(
    page,
    saveUntil('L07-dlatch', [
      { ...pass('L07-sr'), netlist: sr } as EventPayload,
      { type: 'chip_packed', puzzle: 'L07-sr', name: 'SR', netlist: sr },
    ]),
  );
  await openPuzzle(page, 'D latch');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  await c.wire(['in1', 'out'], ['out1', 'in']);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.first-fail')).toContainText('First wrong step (t = 4)');
  await expect(page.getByText('Known mistake: Latch with no enable')).toBeVisible();
});

/** Chip packs from the reference solutions: [puzzle, chip name, solution file]. */
const packsFrom = (...list: [string, string, string][]): EventPayload[] =>
  list.map(([puzzle, name, file]) => ({
    type: 'chip_packed',
    puzzle,
    name,
    netlist: content.netlists[file]!,
  }));

/** Loads a content netlist onto the canvas with a circuit code. */
async function loadNetlist(page: Page, file: string, pins: PuzzlePins) {
  await openMore(page);
  const share = page.locator('details.share-box');
  await share.locator('summary').click();
  await share.getByLabel('Paste a code').fill(shareCode(netlistDoc(content.netlists[file]!, pins)));
  await share.getByRole('button', { name: 'Load code' }).click();
  await expect(share.getByRole('status')).toContainText('Circuit loaded.');
}

const L07_CHIPS: [string, string, string][] = [
  ['L01-nor', 'NOR', 'solutions/L01-nor.json'],
  ['L07-dlatch', 'DLATCH', 'solutions/L07-dlatch.json'],
  ['L07-dff', 'DFF', 'solutions/L07-dff.json'],
  ['L03-mux2', 'MUX', 'solutions/L03-mux2.json'],
];

test('World 3: Tick CLK gives two steps; the flip-flop with load takes D at the edge', async ({
  page,
}) => {
  await importSave(page, saveUntil('L07-dffe', packsFrom(...L07_CHIPS)));
  await openPuzzle(page, 'Flip-flop with load');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const p = bundle.puzzles.find((x) => x.id === 'L07-dffe')!;
  await loadNetlist(page, 'solutions/L07-dffe.json', p.pins!);
  const time = page.getByRole('region', { name: 'Time' });
  await expect(time.getByRole('button', { name: 'Tick CLK' })).toBeVisible();
  const q = page.locator('dt', { hasText: /^Q$/ }).locator('xpath=following-sibling::dd[1]');
  // D = 1 and LOAD = 1 with the goal table, then one tick: Q takes 1.
  await page.locator('.goal-table tbody tr').nth(0).click();
  await expect(time.locator('.tick')).toHaveText('Step 1');
  await page.keyboard.press('k');
  await expect(time.locator('.tick')).toHaveText('Step 3');
  await expect(q).toHaveText('1');
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('World 3: a toggle made from a latch oscillates, and the report says so', async ({ page }) => {
  await importSave(page, saveUntil('L07-boss', packsFrom(...L07_CHIPS)));
  await openPuzzle(page, 'L07 boss');
  await page
    .getByRole('button', { name: /Toggle flip-flop/ })
    .first()
    .click();
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const boss = bundle.puzzles.find((x) => x.id === 'L07-boss')!;
  await loadNetlist(page, 'wrong/L07-toggle-latch.json', boss.sections![0]!.pins!);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.first-fail')).toContainText('it oscillates');
  await expect(page.getByText('Known mistake: Latch in a counter')).toBeVisible();
});

test('World 3: the PC boss names a swapped priority; the goal table shows bus values', async ({
  page,
}) => {
  await importSave(
    page,
    saveUntil(
      'L08-boss',
      packsFrom(
        ['L01-or', 'OR', 'solutions/L01-or.json'],
        ['L05-inc', 'INC', 'solutions/L05-inc.json'],
        ['L06-mux8', 'MUX8', 'solutions/L06-mux8.json'],
        ['L08-reg8', 'REG8', 'solutions/L08-reg8.json'],
      ),
    ),
  );
  await openPuzzle(page, 'L08 boss');
  await page
    .getByRole('button', { name: /PC with jump/ })
    .first()
    .click();
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const boss = bundle.puzzles.find((x) => x.id === 'L08-boss')!;
  await loadNetlist(page, 'wrong/L08-pc-inc-first.json', boss.sections![1]!.pins!);
  const rows = page.locator('.goal-table tbody tr');
  await expect(rows).toHaveCount(9);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.first-fail')).toContainText('First wrong step (t = 4)');
  await expect(page.getByText('Known mistake: Priority in the wrong order')).toBeVisible();
  await expect(rows.nth(4)).toHaveClass(/first-wrong/);
});

test('World 3: the timing strip shows the state of each flip-flop of a one-hot ring', async ({
  page,
}) => {
  await importSave(
    page,
    saveUntil(
      'L09-ring',
      packsFrom(
        ['L07-dff', 'DFF', 'solutions/L07-dff.json'],
        ['L01-and', 'AND', 'solutions/L01-and.json'],
        ['L01-or', 'OR', 'solutions/L01-or.json'],
        ['L01-not', 'NOT', 'solutions/L01-not.json'],
      ),
    ),
  );
  await openPuzzle(page, 'One-hot ring');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const p = bundle.puzzles.find((x) => x.id === 'L09-ring')!;
  await loadNetlist(page, 'solutions/L09-ring.json', p.pins!);
  const time = page.getByRole('region', { name: 'Time' });
  const rows = page.locator('.goal-table tbody tr');
  await rows.nth(0).click();
  await page.keyboard.press('k');
  await rows.nth(1).click();
  await page.keyboard.press('k');
  const b = page.locator('dt', { hasText: /^B$/ }).locator('xpath=following-sibling::dd[1]');
  await expect(b).toHaveText('1');
  const strip = time.getByLabel('Timing strip');
  for (const name of ['fa.Q', 'fb.Q', 'fc.Q', 'fd.Q']) await expect(strip).toContainText(name);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('World 3: the register file writes at the edge and reads two registers at once', async ({
  page,
}) => {
  await importSave(
    page,
    saveUntil(
      'L10-regfile',
      packsFrom(
        ['L03-dec2', 'DEC2', 'solutions/L03-dec2.json'],
        ['L08-reg8', 'REG8', 'solutions/L08-reg8.json'],
        ['L08-bus4', 'BUS4', 'solutions/L08-bus4.json'],
      ),
    ),
  );
  await page.locator('.puzzle-card[title="Open Register file"]').click();
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const p = bundle.puzzles.find((x) => x.id === 'L10-regfile')!;
  await loadNetlist(page, 'solutions/L10-regfile.json', p.pins!);
  const rows = page.locator('.goal-table tbody tr');
  await expect(rows).toHaveCount(7);
  const strip = page.getByRole('region', { name: 'Time' }).getByLabel('Timing strip');
  for (const name of ['r0.Q', 'r3.Q']) await expect(strip).toContainText(name);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('World 4: R2 ← R0 + R1 on a datapath with both ALU inputs from one port gives R0 + R0', async ({
  page,
}) => {
  await importSave(
    page,
    saveUntil(
      'L11-datapath',
      packsFrom(
        ['L06-mux8', 'MUX8', 'solutions/L06-mux8.json'],
        ['L10-regfile', 'REGFILE', 'solutions/L10-regfile.json'],
        ['L11-alu', 'ALU', 'solutions/L11-alu.json'],
      ),
    ),
  );
  await openPuzzle(page, 'Register file and ALU');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const p = bundle.puzzles.find((x) => x.id === 'L11-datapath')!;
  await loadNetlist(page, 'wrong/L11-datapath-b-from-a.json', p.pins!);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.locator('.first-fail')).toContainText('Expected Y=0x0C, got Y=0x0A');
  await expect(page.getByText('Known mistake: Both ALU inputs from one port')).toBeVisible();
});

test('World 4: the CPU runs its program to HALT; a write in a fetch step is named', async ({
  page,
}) => {
  await importSave(
    page,
    saveUntil(
      'L12-boss',
      packsFrom(
        ['L01-and', 'AND', 'solutions/L01-and.json'],
        ['L01-or', 'OR', 'solutions/L01-or.json'],
        ['L01-nor', 'NOR', 'solutions/L01-nor.json'],
        ['L05-inc', 'INC', 'solutions/L05-inc.json'],
        ['L06-mux8', 'MUX8', 'solutions/L06-mux8.json'],
        ['L08-reg8', 'REG8', 'solutions/L08-reg8.json'],
        ['L08-bus4', 'BUS4', 'solutions/L08-bus4.json'],
        ['L11-datapath', 'DATAPATH', 'solutions/L11-datapath.json'],
        ['L12-decode', 'DECODE', 'solutions/L12-decode.json'],
        ['L12-control', 'CTRL', 'solutions/L12-control.json'],
      ),
    ),
  );
  await openPuzzle(page, 'L12 boss');
  await page
    .getByRole('button', { name: /Run the program/ })
    .first()
    .click();
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  const boss = bundle.puzzles.find((x) => x.id === 'L12-boss')!;
  await loadNetlist(page, 'wrong/L12-cpu-write-in-fetch.json', boss.sections![1]!.pins!);
  await expect(page.locator('.goal-table tbody tr')).toHaveCount(12);
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.getByText('Known mistake: Write in a fetch step')).toBeVisible();
});

test('World 5: a program in hex runs on the CPU; the tests name a loop tested at the end', async ({
  page,
}) => {
  await importSave(page, saveUntil('L13-sum'));
  await openPuzzle(page, 'Loop: sum 1 to N');
  const editor = page.getByLabel('Program text');
  await editor.fill(content.programs['programs/L13-sum-end-test.hex']!);
  await expect(page.getByLabel('Program listing')).toContainText('JNZ 0x07');
  // Step through case "N = 5": LDI R2, 0x80, then LD R1, [R2].
  await page.getByRole('button', { name: /^Step/ }).click();
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(page.getByLabel('Machine')).toContainText('R105');
  await page.getByRole('button', { name: /Run tests/ }).click();
  await expect(page.getByText('Known mistake: Loop test at the end')).toBeVisible();
  await expect(page.getByLabel('Test report')).toContainText('N = 0');
  await editor.fill(content.programs['programs/L13-sum.hex']!);
  await page.getByRole('button', { name: /Run tests/ }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('World 5: a worksheet marks each field and names a known wrong value', async ({ page }) => {
  await importSave(page, saveUntil('L15-symtab'));
  await openPuzzle(page, 'Be the assembler');
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await field('What is the address of the label start? (hex)').fill('02');
  await field('What is the address of the label show? (hex)').fill('0D');
  await page.getByRole('button', { name: /^Check/ }).click();
  await expect(page.getByText('Known mistake: Addresses counted in instructions')).toBeVisible();
  await expect(page.getByLabel('Check report')).toContainText('1 of 6 fields right');
  await field('What is the address of the label start? (hex)').fill('04');
  await field('What is the address of the label table? (hex)').fill('80');
  await field('What are the bytes of JNZ start? (hex)').fill('b2 04');
  await field('What are the bytes of CALL show? (hex)').fill('E20D');
  await field('How many bytes of code come before .org? (decimal)').fill('17');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('World 5: an assembly program with labels passes on the CPU', async ({ page }) => {
  await importSave(page, saveUntil('L15-bits'));
  await openPuzzle(page, 'Assembly: count the 1 bits');
  await expect(page.getByLabel('Program text')).toHaveValue(/your loop here/);
  await page.getByLabel('Program text').fill(content.programs['programs/L15-bits.asm']!);
  await expect(page.getByLabel('Program listing')).toContainText('JNC 0x0D');
  await page.getByRole('button', { name: /Run tests/ }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('World 5: the I/O panel shows the switches, which the player can flip', async ({ page }) => {
  await importSave(page, saveUntil('L16-echo'));
  await openPuzzle(page, 'Switches to lights');
  await page.getByLabel('Program text').fill(content.programs['programs/L16-echo.asm']!);
  await expect(page.getByRole('group', { name: 'Switches 5A' })).toBeVisible();
  await page.getByTitle('Switch 0').click();
  await expect(page.getByRole('group', { name: 'Switches 5B' })).toBeVisible();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: /^Step/ }).click();
  await expect(page.getByLabel('LEDs 5B')).toBeVisible();
  await page.getByRole('button', { name: /Run tests/ }).click();
  await expect(page.locator('.result .stamp-head')).toHaveText('Passed');
});

test('the map shows the rank; a finished level has a summary', async ({ page }) => {
  await importSave(page, saveUntil('L02-demorgan'));
  await expect(page.locator('.hero-facts')).toContainText(/Rank: \w+ · \d+ XP/);
  await page.getByRole('button', { name: 'Level summary' }).first().click();
  await expect(page.getByRole('heading', { name: /L01/ })).toBeVisible();
  await expect(page.getByLabel('Level results')).toContainText('chips: NOT, AND, OR, NOR, XOR');
});

test('a new player answers three questions and starts with the first lesson; settings change the display', async ({
  page,
}) => {
  const welcome = page.getByRole('region', { name: 'Welcome' });
  await welcome.getByLabel('I can program').check();
  await welcome.getByLabel('20 minutes').check();
  await welcome.getByRole('button', { name: 'Start: switches and bits' }).click();
  await expect(
    page.getByRole('heading', { name: 'Lesson: switches, bits and transistors' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '← Map' }).click();
  await expect(page.getByRole('region', { name: 'Welcome' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('20 minutes')).toBeChecked();
  await page.getByLabel('Colour-blind safe (blue and orange)').check();
  await page.getByLabel('Larger').check();
  await expect(page.locator('html')).toHaveClass(/palette-cb/);
  await expect(page.locator('html')).toHaveAttribute('style', /font-size: 130%/);
});

test('profiles keep separate progress; a transfer link loads a save', async ({ page }) => {
  await importSave(page, saveUntil('L01-or'));
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('New profile name').fill('Sam');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('button', { name: 'Play as Sam' }).click();
  await expect(balance(page)).toContainText(String(START));
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Play as Player 1' }).click();
  await expect(card(page, 'OR from NAND')).toBeEnabled();

  // A transfer link: the whole save after "#save=".
  const packed = await packSave(saveUntil('L01-xor'));
  await page.goto('about:blank');
  await page.goto(`./#save=${packed}`);
  await page.getByRole('button', { name: /^(Start|Continue)/ }).click();
  await page.getByRole('button', { name: 'Load the saved game' }).click();
  await expect(card(page, 'XOR from your gates')).toBeEnabled();
  expect(page.url()).not.toContain('#save=');
});

test('the parts bin lists chips and opens one in the sandbox; a note is saved', async ({
  page,
}) => {
  await importSave(
    page,
    saveUntil('L01-or', packsFrom(['L01-not', 'NOT', 'solutions/L01-not.json'])),
  );
  await page.getByRole('button', { name: 'Parts bin', exact: true }).click();
  const row = page.getByRole('row', { name: /NOT/ });
  await expect(row).toContainText('1');
  await row.getByRole('button', { name: 'Open in sandbox' }).click();
  await expect(page.getByRole('heading', { name: 'Sandbox' })).toBeVisible();
  await page.getByRole('button', { name: '← Parts bin' }).click();
  await page.getByRole('button', { name: '← Map' }).click();
  await openPuzzle(page, 'OR from NAND');
  await page.getByText('My note').click();
  await page.getByLabel('My note').fill('OR = NAND of two NOTs');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
});

test('help works offline from the app; the poster prints the progress; the app has a manifest', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await page.getByLabel('Search the help').fill('CALL');
  await expect(page.getByLabel('Instruction set')).toContainText('CALL addr');
  await expect(page.getByLabel('Instruction set')).not.toContainText('PUSH rd');
  await page.getByRole('button', { name: '← Map' }).click();
  await page.getByRole('button', { name: 'Stats' }).click();
  await page.getByRole('button', { name: 'Progress poster' }).click();
  await expect(page.getByLabel('Poster')).toContainText('Switch');
  const manifest = await page.request.get('./manifest.webmanifest');
  expect((await manifest.json()).name).toBe('CPU Tutor');
});

test('a breakpoint stops Run before its instruction', async ({ page }) => {
  await importSave(page, saveUntil('L13-sum'));
  await openPuzzle(page, 'Loop: sum 1 to N');
  await page.getByLabel('Program text').fill(content.programs['programs/L13-sum.hex']!);
  await page.getByTitle('Breakpoint at 0A: Run stops here').click();
  await page.getByLabel('Speed').selectOption('0');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByLabel('Machine')).toContainText('next: ADD R0, R1');
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeVisible();
});

test('a circuit can be built as text and moved with the keyboard', async ({ page }) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  await page.getByText('Edit as text').click();
  await page.getByLabel('Circuit as text').fill('NAND n1\nA -> n1.a\nA -> n1.b\nn1.out -> OUT\n');
  await page.getByRole('button', { name: 'Apply to the canvas' }).click();
  await expect(c.wires).toHaveCount(3);
  // Keyboard: focus the canvas, ] selects a part, an arrow key moves it.
  await c.cv.focus();
  await page.keyboard.press(']');
  await expect(page.locator('.message')).toHaveText(/^Selected: /);
  await expect(page.getByRole('region', { name: 'Selected part' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  // Tab leaves the canvas (no keyboard trap), and Esc clears the selection.
  await c.cv.focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.message')).toHaveText('Selection cleared.');
  await page.keyboard.press('Tab');
  await expect(c.cv).not.toBeFocused();
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.getByRole('heading', { name: 'Passed' })).toBeVisible();
});

test('text typed at once after opening "Edit as text" is kept', async ({ page }) => {
  await openPuzzle(page, 'NOT from NAND');
  const c = canvasOf(page);
  await expect(c.cv).toHaveAttribute('data-view', /,/);
  // Open the editor and type in the same task, so the toggle event of <details> fires after the
  // typing, as it can on a fast or a slow machine. It must not put back the old circuit.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.text-mode summary')!.click();
    const ta = document.querySelector<HTMLTextAreaElement>('.text-mode textarea')!;
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    set.call(ta, 'NAND n1\nA -> n1.a\nA -> n1.b\nn1.out -> OUT\n');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.getByRole('button', { name: 'Apply to the canvas' }).click();
  await expect(c.wires).toHaveCount(3);
});

test('a lesson teaches with drawn diagrams, shows a term, and is linked from its puzzles', async ({
  page,
}) => {
  await openPuzzle(page, 'Lesson: switches, bits and transistors');
  const lesson = page.getByRole('article', { name: 'Lesson: switches, bits and transistors' });
  await expect(lesson).toContainText('Shannon');
  await expect(lesson.getByRole('img', { name: /Two transistor symbols/ })).toBeVisible();
  await lesson.getByRole('button', { name: 'CMOS', exact: true }).first().click();
  await expect(page.getByRole('status')).toContainText('Complementary metal–oxide–semiconductor');
  await page.getByRole('button', { name: '← Map' }).click();
  await openPuzzle(page, 'NOT from NAND');
  await page.getByRole('button', { name: /Read the lesson/ }).click();
  await expect(page.getByRole('article', { name: 'Lesson: logic gates and NAND' })).toBeVisible();
});

test('a runtime error goes to the error log and into "Report a problem"', async ({ page }) => {
  await page.evaluate(() =>
    setTimeout(() => {
      throw new Error('test boom');
    }, 0),
  );
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Error log' })).toContainText('test boom');
  await page.getByRole('button', { name: '← Map' }).click();
  await openPuzzle(page, 'NOT from NAND');
  const href = await page.getByRole('link', { name: 'Report a problem' }).getAttribute('href');
  expect(decodeURIComponent(href!)).toContain('test boom');
});
