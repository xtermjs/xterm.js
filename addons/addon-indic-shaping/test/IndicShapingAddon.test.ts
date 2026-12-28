/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import test from '@playwright/test';
import { deepStrictEqual, strictEqual } from 'assert';
import { ITestContext, createTestContext, openTerminal } from '../../../test/playwright/TestUtils';

let ctx: ITestContext;
test.beforeAll(async ({ browser }) => {
  ctx = await createTestContext(browser);
  await openTerminal(ctx);
});
test.afterAll(async () => await ctx.page.close());

test.describe('IndicShapingAddon', () => {
  test.beforeEach(async () => {
    await ctx.page.evaluate(`
      window.term.reset();
      window.indic?.dispose();
      window.indic = new IndicShapingAddon();
      window.term.loadAddon(window.indic);
    `);
  });

  async function joinedRanges(row: number): Promise<[number, number][]> {
    return ctx.page.evaluate(`window.term._core._characterJoinerService.getJoinedCharacters(${row})`);
  }

  test('joins a Telugu phrase into one range of its cells', async () => {
    await ctx.proxy.write('ఒక చిన్న గ్రామం. abc');
    // ఒ క, space, చి న్ న, space, గ్రా మం, . : wcwidth cells, which the addon does not change
    deepStrictEqual(await joinedRanges(0), [[0, 12]]);
    strictEqual(await ctx.page.evaluate(`window.term.buffer.active.cursorX`), 16);
  });

  test('joins nothing in other text', async () => {
    await ctx.proxy.write('hello 中文 😀');
    deepStrictEqual(await joinedRanges(0), []);
  });

  test('stops joining once disposed', async () => {
    await ctx.page.evaluate(`window.indic.dispose()`);
    await ctx.proxy.write('తెలుగు');
    deepStrictEqual(await joinedRanges(0), []);
  });
});
