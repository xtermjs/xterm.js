/**
 * Copyright (c) 2019 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import test, { expect } from '@playwright/test';
import { decodePng } from '@lunapaint/png-codec';
import { join } from 'path';
import { ISharedRendererTestContext, injectSharedRendererTests, injectSharedRendererTestsStandalone } from '../../../test/playwright/SharedRendererTests';
import { ITestContext, createTestContext, openTerminal } from '../../../test/playwright/TestUtils';
import { platform } from 'os';

let ctx: ITestContext;
const ctxWrapper: ISharedRendererTestContext = { value: undefined } as any;
test.beforeAll(async ({ browser }) => {
  ctx = await createTestContext(browser);
  await openTerminal(ctx);
  ctxWrapper.value = ctx;
  await ctx.page.evaluate(`
    try {
      window.addon = new window.WebglAddon(true);
      window.term.loadAddon(window.addon);
    } catch (e) {}
  `);
});
test.afterAll(async () => await ctx.page.close());

test.describe('WebGL Renderer Integration Tests', async () => {
  // HACK: webgl2 is often not supported in headless firefox on Linux
  // https://github.com/microsoft/playwright/issues/11566
  // also disable safari due to #5852
  if (platform() === 'linux') {
    test.skip(({ browserName }) => browserName === 'firefox' || browserName === 'webkit');
  }

  injectSharedRendererTests(ctxWrapper);
  injectSharedRendererTestsStandalone(ctxWrapper, async () => {
    await ctx.page.evaluate(`
      try {
        window.addon = new window.WebglAddon(true);
        window.term.loadAddon(window.addon);
      } catch (e) {}
    `);
  });

  test('#5257: text should sit on the same baseline as in the DOM renderer', async () => {
    // Give the bundled font a short descent and the cell an odd number of extra pixels
    const fontUrl = '**/fonts/FiraCode-Regular.otf';
    await ctx.page.route(fontUrl, route => route.fulfill({
      path: join(__dirname, '../../addon-ligatures/fonts/FiraCode-Regular.otf')
    }));
    await ctx.page.evaluate(async () => {
      const font = new FontFace('ShortDescent', 'url(/fonts/FiraCode-Regular.otf)', { ascentOverride: '100%', descentOverride: '0%' });
      document.fonts.add(await font.load());
    });
    try {
      await openTerminal(ctx, { cols: 12, rows: 1, fontFamily: 'ShortDescent', fontSize: 24, lineHeight: 1.21, allowTransparency: true, theme: { foreground: '#ff0000' } });
      await ctx.proxy.write('\x1b[?25lhello\x1b[38;2;0;255;0m_\x1b[0mworld');

      const screen = ctx.page.locator('#terminal-container .xterm-screen');
      const readRow = async (): Promise<{ textBottom: number, hasUnderscore: boolean }> => {
        const { image } = await decodePng(new Uint8Array(await screen.screenshot()), { force32: true });
        let textBottom = -1;
        let hasUnderscore = false;
        for (let i = 0; i < image.data.length; i += 4) {
          if (image.data[i] > 128) {
            textBottom = Math.floor(i / 4 / image.width);
          }
          hasUnderscore ||= image.data[i + 1] > 128;
        }
        return { textBottom, hasUnderscore };
      };

      await expect.poll(async () => (await readRow()).textBottom).toBeGreaterThan(0);
      const { textBottom } = await readRow();
      await ctx.page.evaluate(() => window.term.loadAddon(new window.WebglAddon({ preserveDrawingBuffer: true })));
      await expect.poll(readRow).toEqual({ textBottom, hasUnderscore: true });
    } finally {
      await ctx.page.unroute(fontUrl);
      await ctx.page.evaluate(() => {
        for (const font of document.fonts) {
          if (font.family === 'ShortDescent') {
            document.fonts.delete(font);
          }
        }
      });
    }
  });
});
