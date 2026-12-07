/**
 * Text never sits on a pattern. For every visible text, the first
 * painted surface behind it (walking up from its element) must be a plain colour: no gradient,
 * no image, no grid. Returns a short description of each text that breaks the rule.
 */
import { expect, type Page } from '@playwright/test';

export async function textOnPattern(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const bad = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const el = n.parentElement;
      if (!text || !el) continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (getComputedStyle(el).visibility === 'hidden') continue;
      for (let a: Element | null = el; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (s.backgroundImage !== 'none') {
          bad.add(
            `"${text.slice(0, 40)}" on ${a.tagName.toLowerCase()}.${[...a.classList].join('.')}`,
          );
          break;
        }
        const c = s.backgroundColor;
        if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') break;
      }
    }
    return [...bad];
  });
}

export async function expectPlainText(page: Page, where: string) {
  const bad = await textOnPattern(page);
  expect(bad, `${where}: text on a pattern:\n${bad.join('\n')}`).toEqual([]);
}
