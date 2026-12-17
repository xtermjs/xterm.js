/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { Locator, test } from '@playwright/test';
import { deepStrictEqual, strictEqual } from 'assert';

function computedStyle(locator: Locator, property: 'color' | 'backgroundColor' | 'fontSize'): Promise<string> {
  return locator.first().evaluate((e, p) => getComputedStyle(e)[p], property);
}

test.describe('Content-Security-Policy', () => {
  test('DOM renderer and scrollbar work under style-src \'self\'', async ({ page }) => {
    await page.goto('/csp');
    await page.evaluate(`(async () => {
      window.terms = [];
      for (const theme of [
        { foreground: '#111111', scrollbarSliderBackground: '#444444' },
        { foreground: '#abcdef', cursor: '#ff00aa', scrollbarSliderBackground: '#123456', scrollbarSliderHoverBackground: '#654321', scrollbarSliderActiveBackground: '#0a0b0c' }
      ]) {
        const term = new Terminal({ rows: 5, theme });
        term.open(document.body.appendChild(document.createElement('div')));
        await new Promise(r => term.write('\\x1b[31mred\\x1b[0m \\x1b[38;2;1;2;3mtruecolor\\x1b[0m\\r\\n'.repeat(10), r));
        window.terms.push(term);
      }
      window.terms[1].focus();
    })()`);
    const a = page.locator('.xterm').nth(0);
    const b = page.locator('.xterm').nth(1);
    const slider = b.locator('.xterm-vertical > .xterm-slider');

    strictEqual(await computedStyle(a.locator('.xterm-rows'), 'color'), 'rgb(17, 17, 17)');
    strictEqual(await computedStyle(b.locator('.xterm-rows'), 'color'), 'rgb(171, 205, 239)');
    strictEqual(await computedStyle(b.locator('.xterm-fg-1'), 'color'), 'rgb(204, 0, 0)');
    strictEqual(await computedStyle(b.locator('.xterm-cursor'), 'backgroundColor'), 'rgb(255, 0, 170)');
    strictEqual(await computedStyle(a.locator('.xterm-vertical > .xterm-slider'), 'backgroundColor'), 'rgb(68, 68, 68)');
    strictEqual(await computedStyle(slider, 'backgroundColor'), 'rgb(18, 52, 86)');

    // The scrollbar hides shortly after scrolling unless the mouse is over the terminal
    await b.hover();
    await slider.hover();
    strictEqual(await computedStyle(slider, 'backgroundColor'), 'rgb(101, 67, 33)');
    await slider.evaluate(e => e.classList.add('xterm-active'));
    strictEqual(await computedStyle(slider, 'backgroundColor'), 'rgb(10, 11, 12)');

    await page.evaluate(`
      window.terms[1].options.theme = { foreground: '#00ff00' };
      window.terms[1].options.fontSize = 20;
      window.terms[1].resize(30, 4);
    `);
    strictEqual(await computedStyle(b.locator('.xterm-rows'), 'color'), 'rgb(0, 255, 0)');
    strictEqual(await computedStyle(b.locator('.xterm-rows'), 'fontSize'), '20px');
    strictEqual(await computedStyle(a.locator('.xterm-rows'), 'color'), 'rgb(17, 17, 17)');

    await page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
    deepStrictEqual(await page.evaluate('window.cspViolations'), []);
    strictEqual(await page.locator('style').count(), 0);
  });
});
