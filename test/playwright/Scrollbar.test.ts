/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { expect, Locator, test } from '@playwright/test';
import { createTestContext, ITestContext, openTerminal } from './TestUtils';

let ctx: ITestContext;

test.beforeEach(async ({ browser }) => {
  ctx = await createTestContext(browser);
  await openTerminal(ctx, { cols: 20, rows: 8, scrollback: 100, smoothScrollDuration: 0 });
  await ctx.proxy.write(Array.from({ length: 88 }, (_, i) => `row ${i}`).join('\r\n'));
  await ctx.page.locator('.xterm-screen').hover();
});

test.afterEach(async () => await ctx.page.close());

async function beginDrag(): Promise<{ thumb: Locator, x: number, pointerId: number, targetY: (ratio: number) => number }> {
  const { page } = ctx;
  const track = page.locator('.xterm-scrollbar.xterm-vertical');
  const thumb = track.locator('.xterm-slider');
  await expect(track).toHaveClass(/xterm-visible/);
  const trackBox = (await track.boundingBox())!;
  const thumbBox = (await thumb.boundingBox())!;
  await thumb.evaluate(element => {
    element.addEventListener('pointerdown', event => {
      element.setAttribute('data-test-pointer-id', String((event as PointerEvent).pointerId));
    }, { once: true });
  });
  const x = thumbBox.x + thumbBox.width / 2;
  const start = thumbBox.y + thumbBox.height / 2;
  await page.mouse.move(x, start);
  await page.mouse.down();
  const pointerId = Number(await thumb.getAttribute('data-test-pointer-id'));
  const travel = trackBox.height - thumbBox.height;
  const top = trackBox.y + thumbBox.height / 2;
  return { thumb, x, pointerId, targetY: (ratio: number) => top + travel * ratio };
}

async function expectViewportAt(ratio: number): Promise<void> {
  await expect.poll(async () => ctx.termHandle.evaluate((term, portion) => {
    const normal = term.buffer.normal;
    return Math.abs(normal.viewportY - normal.baseY * portion);
  }, ratio)).toBeLessThanOrEqual(1);
}

test('a native scrollbar drag uses the release position after the last move', async () => {
  const { thumb, x, pointerId, targetY } = await beginDrag();
  await ctx.page.mouse.move(x, targetY(0.65));
  await expectViewportAt(0.65);
  await thumb.dispatchEvent('pointerup', { pointerId, clientX: x, clientY: targetY(0.25), button: 0, buttons: 0 });
  await ctx.page.mouse.up();
  await expectViewportAt(0.25);
});

test('a native scrollbar drag tracks release over the page after losing pointer capture', async () => {
  const { thumb, x, pointerId, targetY } = await beginDrag();
  await ctx.page.mouse.move(x, targetY(0.65));
  await thumb.evaluate((element, id) => element.releasePointerCapture(id), pointerId);
  // Dispatch over the page to model a release retargeted away from the thumb.
  await ctx.page.locator('body').dispatchEvent('pointerup', { pointerId, clientX: x + 20, clientY: targetY(0.25), button: 0, buttons: 0 });
  await ctx.page.mouse.up();
  await expectViewportAt(0.25);
  await expect(thumb).not.toHaveClass(/xterm-active/);
});

test('an unrelated pointer release does not end a native scrollbar drag', async () => {
  const { thumb, x, pointerId, targetY } = await beginDrag();
  await thumb.dispatchEvent('pointerup', { pointerId: pointerId + 1, clientX: x, clientY: targetY(0.65), button: 0, buttons: 0 });
  await expect(thumb).toHaveClass(/xterm-active/);
  await ctx.page.mouse.move(x, targetY(0.25));
  await ctx.page.mouse.up();
  await expectViewportAt(0.25);
});

test('canceling the tracked pointer ends a native scrollbar drag', async () => {
  const { thumb, pointerId } = await beginDrag();
  await thumb.dispatchEvent('pointercancel', { pointerId });
  await expect(thumb).not.toHaveClass(/xterm-active/);
  await ctx.page.mouse.up();
});
