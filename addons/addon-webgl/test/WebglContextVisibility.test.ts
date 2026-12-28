/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import test, { expect } from '@playwright/test';
import { createTestContext, openTerminal } from '../../../test/playwright/TestUtils';
import { platform } from 'os';

test.describe('WebGL context visibility', () => {
  // HACK: webgl2 is often not supported in headless firefox on Linux
  // https://github.com/microsoft/playwright/issues/11566, also disable safari (#5852)
  if (platform() === 'linux') {
    test.skip(({ browserName }) => browserName === 'firefox' || browserName === 'webkit');
  }

  // While the context is lost, Chromium paints a white box with a sad-face icon over the canvas.
  // The renderer must hide the canvas until the context is restored so that placeholder does not
  // cover the terminal (#6258).
  test('hides the canvas while the context is lost and shows it again when restored', async ({ browser }) => {
    const ctx = await createTestContext(browser);
    try {
      await openTerminal(ctx, { cols: 80, rows: 24 });

      const attached = await ctx.page.evaluate(() => {
        const w = window as any;
        try {
          w.addon = new w.WebglAddon();
          w.term.loadAddon(w.addon);
        } catch (e) {
          return false;
        }
        return !!w.addon._renderer;
      });
      test.skip(!attached, 'WebGL2 renderer not available in this browser');

      const result = await ctx.page.evaluate(async () => {
        const w = window as any;
        const canvas = w.term.element.querySelector('.xterm-screen canvas:not([class])') as HTMLCanvasElement | null;
        // Get the extension before losing the context, since a lost context hands out no extensions.
        const extension = canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context');
        if (!canvas || !extension) {
          throw new Error('WebGL2 canvas or WEBGL_lose_context extension is unavailable');
        }

        const lost = new Promise<void>(resolve => canvas.addEventListener('webglcontextlost', () => resolve(), { once: true }));
        extension.loseContext();
        await lost;
        // Let the lost event finish dispatching: the browser records that a restore is allowed
        // only after the dispatch returns, and restoreContext() is ignored until then.
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        const afterLoss = {
          inline: canvas.style.visibility,
          computed: getComputedStyle(canvas).visibility
        };

        const restored = new Promise<void>(resolve => canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true }));
        extension.restoreContext();
        await restored;
        const afterRestore = {
          inline: canvas.style.visibility,
          computed: getComputedStyle(canvas).visibility
        };

        return { afterLoss, afterRestore };
      });

      expect(result.afterLoss, 'canvas must be hidden while the context is lost').toEqual({ inline: 'hidden', computed: 'hidden' });
      expect(result.afterRestore, 'canvas must be visible again after the context is restored').toEqual({ inline: '', computed: 'visible' });
    } finally {
      await ctx.page.close();
    }
  });
});
