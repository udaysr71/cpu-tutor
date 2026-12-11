/**
 * Automated accessibility checks (accessibility review): axe-core scans the main screens for
 * WCAG 2.1 A and AA problems. Serious and critical findings fail the test; the rest are
 * printed. Automated checks find only part of the problems: screen-reader and phone tests stay
 * manual.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function scan(page: Page, what: string) {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  for (const v of r.violations)
    console.log(`${what}: ${v.impact} ${v.id} (${v.nodes.length}): ${v.help}`);
  expect(
    bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    `${what}: serious or critical axe findings`,
  ).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('the welcome screen and the map have no serious axe findings', async ({ page }) => {
  await scan(page, 'welcome');
  await page.getByRole('button', { name: /^(Start|Continue)/ }).click();
  await expect(page.getByRole('heading', { name: 'CPU Tutor' })).toBeVisible();
  await scan(page, 'map');
});

test('a lesson, the switch lab and the settings have no serious axe findings', async ({ page }) => {
  await page.getByRole('button', { name: /^(Start|Continue)/ }).click();
  await page
    .locator('.puzzle-card')
    .filter({ has: page.getByText('Lesson: switches, bits and transistors', { exact: true }) })
    .click();
  await scan(page, 'lesson');
  await page.getByRole('button', { name: '← Map' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await scan(page, 'settings');
});
