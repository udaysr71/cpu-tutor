/**
 * The full playthrough: a fresh player solves every puzzle from L00 to L22 in the real app, in
 * play order, with the reference solutions (circuits through a circuit code, programs typed in,
 * worksheets filled in, mastery checks answered). It checks that each puzzle is open when its
 * turn comes, that every unit passes, that no screen scrolls sideways, and that the page logs no
 * error. Lessons are solved like worksheets (their self-check). Then it reopens every lesson.
 */
import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { buildContent, loadContent } from '../scripts/lib/content.ts';
import {
  displayAnswer,
  type PublicPuzzle,
  type Puzzle,
  type PuzzlePins,
} from '../src/engine/index.ts';
import { shareCode } from '../src/ui/workbench/clip.ts';
import { expectPlainText } from './plain.ts';
import { netlistDoc } from '../src/ui/workbench/startDoc.ts';

const content = loadContent(fileURLToPath(new URL('../content', import.meta.url)));
const bundle = buildContent(content).bundle;
const source = (id: string) => content.puzzles.find((e) => e.puzzle.id === id)!.puzzle as Puzzle;

type Unit = Pick<Puzzle, 'worksheet' | 'program_tests' | 'pins' | 'solution' | 'unlocks_part'>;

async function noSidewaysScroll(page: Page, where: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(extra, `${where} scrolls sideways`).toBeLessThanOrEqual(0);
}

/** Solves the unit on screen and waits for "Passed". */
async function solve(page: Page, u: Unit, label: string) {
  if (u.worksheet) {
    for (const f of u.worksheet.fields) {
      const name = `${f.label}${f.kind === 'number' && f.base === 16 ? ' (hex)' : ''}`;
      await page.getByLabel(name, { exact: true }).fill(displayAnswer(f));
    }
    await page.getByRole('button', { name: /^Check/ }).click();
  } else if (u.program_tests) {
    await page.getByLabel('Program text').fill(content.programs[u.solution!.program!]!);
    await page.getByRole('button', { name: /Run tests/ }).click();
  } else {
    await expect(page.locator('canvas.circuit-canvas')).toHaveAttribute('data-view', /,/);
    const more = page.locator('details.more-box');
    if (!(await more.evaluate((d) => (d as HTMLDetailsElement).open)))
      await more.locator('> summary').click();
    const share = page.locator('details.share-box');
    if (!(await share.evaluate((d) => (d as HTMLDetailsElement).open)))
      await share.locator('summary').click();
    const doc = netlistDoc(content.netlists[u.solution!.circuit!]!, u.pins as PuzzlePins);
    await share.getByLabel('Paste a code').fill(shareCode(doc));
    await share.getByRole('button', { name: 'Load code' }).click();
    await expect(share.getByRole('status')).toContainText('Circuit loaded.');
    await page.getByRole('button', { name: 'Run tests' }).click();
  }
  await expect(page.locator('.result .stamp-head'), label).toHaveText('Passed', {
    timeout: 20_000,
  });
  await noSidewaysScroll(page, label);
  await expectPlainText(page, label);
  if (u.unlocks_part) {
    await page.getByRole('button', { name: `Pack as chip ${u.unlocks_part}` }).click();
    await expect(page.getByText(`${u.unlocks_part} is in your parts bin.`)).toBeVisible();
  }
}

/** The puzzle or section card with this title (titles may hold quotes). */
const cardFor = (page: Page, title: string) =>
  page.locator('.puzzle-card').and(page.getByTitle(`Open ${title}`, { exact: true }));

/** Closes the pass moment if it covers the page. */
async function closeMoment(page: Page) {
  const close = page.locator('.pass-moment .pm-close');
  if (await close.isVisible().catch(() => false)) await close.click();
}

test('a new player solves every puzzle from L00 to L22', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.getByRole('button', { name: /^(Start|Continue)/ }).click();
  await page.getByRole('region', { name: 'Welcome' }).getByRole('button', { name: 'Skip' }).click();

  for (const p of bundle.puzzles as PublicPuzzle[]) {
    const src = source(p.id);
    const card = cardFor(page, p.title);
    await expect(card, `${p.id} is open when its turn comes`).toBeEnabled();
    await card.click();
    // A puzzle that a lesson section moved to opens on its "Before you start" page.
    if (p.before) await page.getByRole('button', { name: 'Start the puzzle' }).click();
    await closeMoment(page);
    if (src.sections) {
      for (const s of src.sections) {
        await cardFor(page, s.title).click();
        await solve(page, s as Unit, `${p.id}#${s.id}`);
        await closeMoment(page);
        await page.getByRole('button', { name: `← ${p.title}` }).click();
      }
      for (const q of src.mastery_check ?? [])
        await page.locator(`input[name="${p.id}-${q.id}"]`).nth(q.answer).check();
      await page.getByRole('button', { name: 'Submit answers' }).click();
      await expect(page.getByText('You passed the mastery check.'), p.id).toBeVisible();
      await noSidewaysScroll(page, `${p.id} boss`);
      await expectPlainText(page, `${p.id} boss`);
    } else {
      await solve(page, src, p.id);
      await closeMoment(page);
    }
    await page.locator('header button').first().click();
    await expect(page.getByRole('heading', { name: 'CPU Tutor' })).toBeVisible();
  }
  await noSidewaysScroll(page, 'map at the end');
  await expectPlainText(page, 'map at the end');

  // Every other screen: no text on a pattern.
  for (const name of [
    'Review',
    'Daily puzzle',
    'Codex',
    'Achievements',
    'Stats',
    'Sandbox',
    'Parts bin',
    'Help',
    'Settings',
    'Level summary',
  ]) {
    await page
      .getByRole('button', { name: new RegExp(`^${name}`) })
      .first()
      .click();
    await page.waitForTimeout(300);
    await expectPlainText(page, name);
    await page.locator('header button').first().click();
    await expect(page.getByRole('heading', { name: 'CPU Tutor' })).toBeVisible();
  }
  await expect(page.locator('.puzzle-card[aria-disabled="true"]')).toHaveCount(0);

  // Every lesson names only puzzles that are open now (no locked references left).
  for (const l of bundle.puzzles.filter((x) => x.lesson)) {
    await cardFor(page, l.title).click();
    const article = page.getByRole('article', { name: l.title });
    await expect(article).toBeVisible();
    await expect(article.locator('.locked-ref')).toHaveCount(0);
    await noSidewaysScroll(page, l.id);
    await page.locator('header button').first().click();
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
