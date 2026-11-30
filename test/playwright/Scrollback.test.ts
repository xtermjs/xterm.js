/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { expect, test } from '@playwright/test';
import { deepStrictEqual } from 'assert';
import { createTestContext, openTerminal } from './TestUtils';

test('a page edit rebases the next scroll and keeps the selection attached to its text', async ({ browser }) => {
  const ctx = await createTestContext(browser);
  try {
    await openTerminal(ctx, { cols: 10, rows: 2, smoothScrollDuration: 0 });
    await ctx.proxy.write('A\r\nB\r\nC\r\nD\r\nE\r\nF');
    const state = await ctx.termHandle.evaluate(async term => {
      const buffer = term.buffer.normal;
      term.scrollToTop();
      term.select(0, 1, 1);
      const head = term.registerMarker(-buffer.baseY - buffer.cursorY)!;
      const inserted = await term.editScrollback([{ cells: [{ text: 'P', width: 1 }] }], { columns: term.cols, direction: 'older', head });

      // A second scroll must start at the rebased position even before the next animation frame.
      term.scrollLines(1);
      const afterScroll = buffer.viewportY;
      const active = term.setScrollbackWindowActive(true);
      const updated = await term.editScrollback([{ cells: [{ text: 'Q', width: 1 }] }], {
        columns: term.cols, direction: 'newer', discard: 1
      });
      term.scrollLines(1);
      const retained = { viewport: buffer.viewportY, text: term.getSelection(), range: term.getSelectionPosition(), head: head.line };

      term.select(0, 0, 1);
      const discarded = await term.editScrollback([{ cells: [{ text: 'R', width: 1 }] }], {
        columns: term.cols, direction: 'newer', discard: 1
      });
      return { inserted, afterScroll, active, updated, retained, discarded, hasSelection: term.hasSelection(), headDisposed: head.isDisposed };
    });
    deepStrictEqual(state, {
      inserted: 'inserted', afterScroll: 2, active: true, updated: 'inserted',
      retained: { viewport: 2, text: 'B', range: { start: { x: 0, y: 1 }, end: { x: 1, y: 1 } }, head: 0 },
      discarded: 'inserted', hasSelection: false, headDisposed: true
    });
  } finally {
    await ctx.page.close();
  }
});

test('the native scrollbar keeps its logical position across a page import', async ({ browser }) => {
  const ctx = await createTestContext(browser);
  try {
    await openTerminal(ctx, { cols: 10, rows: 4, smoothScrollDuration: 0 });
    await ctx.proxy.write('A\r\nB\r\nC\r\nD\r\nE\r\nF');
    const result = await ctx.termHandle.evaluate(async term => {
      const view = term.element!.ownerDocument.defaultView!;
      await new Promise<void>(resolve => view.requestAnimationFrame(() => view.requestAnimationFrame(() => resolve())));
      const buffer = term.buffer.normal;
      const slider = term.element!.querySelector<HTMLElement>('.xterm-scrollbar.xterm-vertical .xterm-slider')!;
      const thumb = () => ({ top: slider.offsetTop, height: slider.offsetHeight });
      const residentOnly = thumb().height;
      const head = term.registerMarker(-buffer.baseY - buffer.cursorY)!;
      const requests: string[] = [];
      term.setScrollbackViewport({
        getRange: () => ({ rows: 100, offset: 94 - head.line }),
        requestPage: direction => requests.push(direction)
      });

      term.scrollLines(-1);
      const before = thumb();
      const row = buffer.getLine(buffer.viewportY)?.translateToString(true);
      const inserted = await term.editScrollback([{ cells: [{ text: 'P', width: 1 }] }], {
        columns: term.cols, direction: 'older', head
      });
      const after = thumb();
      const sameRow = buffer.getLine(buffer.viewportY)?.translateToString(true) === row;
      term.scrollLines(-200);
      return { before, after, sameRow, inserted, residentOnly, requests, edge: buffer.viewportY };
    });
    deepStrictEqual(result.after, result.before);
    deepStrictEqual(result.sameRow, true);
    deepStrictEqual(result.inserted, 'inserted');
    deepStrictEqual(result.before.height < result.residentOnly, true, JSON.stringify(result));
    deepStrictEqual(result.requests, ['older']);
    deepStrictEqual(result.edge, 0);
  } finally {
    await ctx.page.close();
  }
});

test('a failed provider range read falls back to native scrolling and can recover', async ({ browser }) => {
  const ctx = await createTestContext(browser);
  try {
    await openTerminal(ctx, { cols: 10, rows: 4, smoothScrollDuration: 0 });
    await ctx.proxy.write('A\r\nB\r\nC\r\nD\r\nE\r\nF');
    const positions = await ctx.termHandle.evaluate(term => {
      let failed = false;
      const provider = {
        getRange: () => {
          if (failed) {
            throw new Error('Range unavailable');
          }
          return { rows: 100, offset: 94 };
        },
        requestPage: () => {}
      };
      term.setScrollbackViewport(provider);
      failed = true;
      term.scrollLines(-1);
      term.setScrollbackViewport(provider);
      term.scrollLines(-1);
      const resident = term.buffer.normal.viewportY;
      failed = false;
      term.setScrollbackViewport(provider);
      term.scrollLines(1);
      return { resident, recovered: term.buffer.normal.viewportY };
    });
    expect(positions).toEqual({ resident: 1, recovered: 2 });
  } finally {
    await ctx.page.close();
  }
});

for (const clear of ['clearScrollback', 'clear', 'ED3'] as const) {
  test(`an in-flight history seek cannot restore rows after ${clear}`, async ({ browser }) => {
    const ctx = await createTestContext(browser);
    try {
      await openTerminal(ctx, { cols: 10, rows: 4, smoothScrollDuration: 0 });
      await ctx.proxy.write('A\r\nB\r\nC\r\nD');
      const read = await ctx.termHandle.evaluateHandle(term => {
        let signal: AbortSignal | undefined;
        let complete: (() => void) | undefined;
        term.setScrollbackViewport({
          getRange: () => ({ rows: 100, offset: 96 }),
          requestPage: () => {},
          seek: (_row, abortSignal) => {
            signal = abortSignal;
            return new Promise<void>(resolve => complete = resolve);
          }
        });
        return {
          hasStarted: () => signal !== undefined,
          finish: async () => {
            const rows = Array.from({ length: term.rows }, () => ({ cells: [{ text: 'old', width: 1 as const }] }));
            try {
              const status = await term.replaceScrollback(rows, { columns: term.cols, viewport: 0, signal });
              return { status, aborted: signal?.aborted, history: term.buffer.normal.baseY };
            } finally {
              complete?.();
            }
          }
        };
      });
      const track = ctx.page.locator('.xterm-scrollbar.xterm-vertical');
      await track.hover();
      const bounds = (await track.boundingBox())!;
      await ctx.page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      expect(await read.evaluate(value => value.hasStarted())).toBe(true);

      if (clear === 'ED3') {
        await ctx.proxy.write('\x1b[3J');
      } else {
        await ctx.termHandle.evaluate((term, method) => term[method](), clear);
      }
      expect(await read.evaluate(value => value.finish())).toEqual({ status: 'stale', aborted: true, history: 0 });
    } finally {
      await ctx.page.close();
    }
  });
}

test('the scrollbar track and thumb report logical seek targets while the wheel requests adjacent rows', async ({ browser }) => {
  const ctx = await createTestContext(browser);
  try {
    await openTerminal(ctx, { cols: 10, rows: 4, smoothScrollDuration: 0 });
    await ctx.proxy.write('A\r\nB\r\nC\r\nD\r\nE\r\nF');
    const calls = await ctx.termHandle.evaluateHandle(term => {
      const seeks: number[] = [];
      const requests: string[] = [];
      let resolveSeek: (() => void) | undefined;
      let completedSeekCanceled = false;
      term.setScrollbackViewport({
        getRange: () => ({ rows: 100, offset: 40 }),
        requestPage: direction => requests.push(direction),
        seek: (row, signal) => {
          seeks.push(row);
          if (row > 40) {
            return new Promise<void>(resolve => resolveSeek = resolve);
          }
          signal.addEventListener('abort', () => completedSeekCanceled = true, { once: true });
        }
      });
      return { seeks, requests, finishSeek: () => resolveSeek?.(), wasCompletedSeekCanceled: () => completedSeekCanceled };
    });
    const snapshot = () => calls.evaluate(({ seeks, requests }) => ({ seeks, requests }));
    const track = ctx.page.locator('.xterm-scrollbar.xterm-vertical');
    await track.hover();
    const trackBox = (await track.boundingBox())!;
    const thumbBox = (await track.locator('.xterm-slider').boundingBox())!;
    const x = thumbBox.x + thumbBox.width / 2;
    const y = thumbBox.y + thumbBox.height / 2;

    await ctx.page.mouse.click(x, trackBox.y + 1);
    await ctx.page.mouse.move(x, y);
    const activeThumb = track.locator('.xterm-slider.xterm-active');
    await track.locator('.xterm-slider').evaluate(slider => {
      slider.addEventListener('pointerdown', event => {
        slider.setAttribute('data-test-pointer-id', String((event as PointerEvent).pointerId));
      }, { once: true });
    });
    await ctx.page.mouse.down();
    for (const ratio of [0.3, 0.7]) {
      await ctx.page.mouse.move(x, trackBox.y + (trackBox.height - 1) * ratio);
      deepStrictEqual(await snapshot(), { seeks: [0], requests: [] });
      const preview = (await track.locator('.xterm-slider').boundingBox())!;
      expect(Math.abs(preview.y + preview.height / 2 - (trackBox.y + trackBox.height * ratio))).toBeLessThan(preview.height + 4);
    }
    // A fast release can arrive at a position the last pointermove did not reach.
    await activeThumb.dispatchEvent('pointerup', {
      pointerId: Number(await activeThumb.getAttribute('data-test-pointer-id')),
      clientX: x,
      clientY: trackBox.y + trackBox.height,
      button: 0,
      buttons: 0
    });
    await ctx.page.mouse.up();
    deepStrictEqual(await snapshot(), { seeks: [0, 96], requests: [] });
    expect(await calls.evaluate(value => value.wasCompletedSeekCanceled())).toBe(false);
    deepStrictEqual(await ctx.termHandle.evaluate(term => term.buffer.normal.viewportY), 2);
    const pending = (await track.locator('.xterm-slider').boundingBox())!;
    expect(pending.y).toBeGreaterThan(thumbBox.y);
    await calls.evaluate(value => value.finishSeek());
    await expect.poll(async () => (await track.locator('.xterm-slider').boundingBox())!.y).toBe(thumbBox.y);

    await ctx.page.locator('.xterm-screen').hover();
    await ctx.page.mouse.wheel(0, -100);
    await expect.poll(snapshot).toEqual({ seeks: [0, 96], requests: ['older'] });
  } finally {
    await ctx.page.close();
  }
});

test('dragging back to loaded rows cancels a pending scrollbar seek', async ({ browser }) => {
  const ctx = await createTestContext(browser);
  try {
    await openTerminal(ctx, { cols: 10, rows: 4, smoothScrollDuration: 0 });
    await ctx.proxy.write('A\r\nB\r\nC\r\nD\r\nE\r\nF');
    const reads = await ctx.termHandle.evaluateHandle(term => {
      const reads: { row: number, canceled: boolean }[] = [];
      term.setScrollbackViewport({
        getRange: () => ({ rows: 100, offset: 94 }),
        requestPage: () => {},
        seek: (row, signal?: AbortSignal) => new Promise<void>(resolve => {
          const read = { row, canceled: false };
          reads.push(read);
          signal?.addEventListener('abort', () => {
            read.canceled = true;
            resolve();
          }, { once: true });
        })
      });
      return reads;
    });
    const track = ctx.page.locator('.xterm-scrollbar.xterm-vertical');
    const thumb = track.locator('.xterm-slider');
    await track.hover();
    const bounds = (await track.boundingBox())!;
    const x = bounds.x + bounds.width / 2;
    const bottom = (await thumb.boundingBox())!;
    await ctx.page.mouse.click(x, bounds.y + bounds.height / 2);
    const pending = (await thumb.boundingBox())!;
    expect(pending.y).toBeLessThan(bottom.y);

    await ctx.page.mouse.move(x, pending.y + pending.height / 2);
    await ctx.page.mouse.down();
    await ctx.page.mouse.move(x, bounds.y + bounds.height - 1);
    await ctx.page.mouse.up();
    expect(await reads.jsonValue()).toEqual([{ row: expect.any(Number), canceled: true }]);
    expect((await thumb.boundingBox())!.y).toBe(bottom.y);
    expect(await ctx.termHandle.evaluate(term => term.buffer.normal.viewportY)).toBe(2);
  } finally {
    await ctx.page.close();
  }
});

test('a fast diagonal drag from the center of the demo scrollbar keeps its release target on Windows', async ({ browser }) => {
  const { page } = await createTestContext(browser);
  try {
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'Win32' }));
    await page.goto('/scrollback');
    const track = page.locator('.xterm-scrollbar.xterm-vertical');
    const thumb = track.locator('.xterm-slider');
    const status = page.locator('#buffer');
    await expect(page.getByRole('checkbox', { name: 'Generate live output' })).toBeEnabled();
    await page.locator('.xterm-screen').hover();
    const bounds = (await track.boundingBox())!;
    const x = bounds.x + bounds.width / 2;
    await page.mouse.click(x, bounds.y + bounds.height / 2);
    await expect(status).toContainText('Reading history');
    const center = (await thumb.boundingBox())!;
    const targetY = bounds.y + bounds.height * 0.9;
    await page.mouse.move(x, center.y + center.height / 2);
    await page.mouse.down();
    await page.mouse.move(x - 160, targetY);
    await page.mouse.up();

    await expect.poll(async () => (await thumb.boundingBox())!.y).toBeGreaterThan(bounds.y + bounds.height * 0.8);
    await expect(page.locator('#status')).toBeEmpty();
    expect((await thumb.boundingBox())!.y).toBeGreaterThan(bounds.y + bounds.height * 0.8);
  } finally {
    await page.close();
  }
});

for (const release of ['over the page', 'outside the window'] as const) {
  test(`the demo commits an upward drag after losing pointer capture with release ${release}`, async ({ browser }) => {
    const { page } = await createTestContext(browser);
    try {
      await page.goto('/scrollback');
      await expect(page.getByRole('checkbox', { name: 'Generate live output' })).toBeEnabled();
      await page.locator('.xterm-screen').hover();
      const track = page.locator('.xterm-scrollbar.xterm-vertical');
      const thumb = track.locator('.xterm-slider');
      const bounds = (await track.boundingBox())!;
      const start = (await thumb.boundingBox())!;
      const x = start.x + start.width / 2;
      if (release === 'outside the window') {
        await page.evaluate(() => {
          // Model a release the window cannot see. The next move has no button held.
          window.addEventListener('pointerup', event => event.stopImmediatePropagation(), { capture: true, once: true });
        });
      }
      await page.mouse.move(x, start.y + start.height / 2);
      await page.mouse.down();
      await thumb.evaluate(element => {
        element.addEventListener('pointermove', event => {
          element.releasePointerCapture((event as PointerEvent).pointerId);
        }, { once: true });
      });
      await page.mouse.move(x, bounds.y + bounds.height * 0.65);
      await page.mouse.move(x + 100, bounds.y + bounds.height * 0.3);
      await page.mouse.up();
      if (release === 'outside the window') {
        await page.mouse.move(x, bounds.y + bounds.height * 0.65);
      }

      await expect(page.locator('#buffer')).toContainText('Reading history');
      await expect(page.locator('#status')).toBeEmpty();
      expect((await thumb.boundingBox())!.y).toBeLessThan(bounds.y + bounds.height * 0.4);
    } finally {
      await page.close();
    }
  });
}

test('a touch drag on the demo scrollbar seeks without panning the page', async ({ browser }) => {
  test.skip(browser.browserType().name() !== 'chromium', 'Touch input uses Chromium DevTools');
  const page = await browser.newPage({ hasTouch: true, isMobile: true });
  try {
    await page.goto('/scrollback');
    await expect(page.getByRole('checkbox', { name: 'Generate live output' })).toBeEnabled();
    await page.locator('.xterm-screen').hover();
    const track = page.locator('.xterm-scrollbar.xterm-vertical');
    const bounds = (await track.boundingBox())!;
    const start = (await track.locator('.xterm-slider').boundingBox())!;
    const x = start.x + start.width / 2;
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: start.y + start.height / 2 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 150, y: bounds.y + bounds.height / 2 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await expect(page.locator('#buffer')).toContainText('Reading history');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  } finally {
    await page.close();
  }
});

test('the demo keeps the full scrollbar range when loading and seeking history', async ({ browser }) => {
  const { page } = await createTestContext(browser);
  try {
    await page.goto('/scrollback');
    const live = page.getByRole('checkbox', { name: 'Generate live output' });
    const status = page.locator('#buffer');
    const track = page.locator('.xterm-scrollbar.xterm-vertical');
    const thumb = track.locator('.xterm-slider');
    await expect(live).toBeEnabled();
    await page.locator('.xterm-screen').hover();
    const initial = (await thumb.boundingBox())!;
    await page.mouse.wheel(0, -120);
    await expect(status).toContainText('96/144 loaded');
    const afterPage = (await thumb.boundingBox())!;
    expect(afterPage.height).toBe(initial.height);
    expect(Math.abs(afterPage.y - initial.y)).toBeLessThan(2);

    await track.hover();
    const trackBox = (await track.boundingBox())!;
    const x = trackBox.x + trackBox.width / 2;
    await page.mouse.click(x, trackBox.y + trackBox.height / 2);
    await expect(status).toContainText('Reading history');
    await expect(status).toContainText('48/144 loaded');
    const afterSeek = (await thumb.boundingBox())!;
    expect(afterSeek.height).toBe(initial.height);
    expect(afterSeek.y).toBeGreaterThan(trackBox.y + trackBox.height * 0.4);
    expect(afterSeek.y).toBeLessThan(trackBox.y + trackBox.height * 0.6);
    const visibleRow = (await status.innerText()).match(/First visible row \d+/)![0];

    await live.check();
    await expect(status).not.toContainText('Latest output row 24000');
    await expect(status).toContainText(visibleRow);
    await live.uncheck();

    await page.mouse.move(x, afterSeek.y + afterSeek.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, trackBox.y + trackBox.height - 1);
    await page.mouse.up();
    await expect(status).toContainText('Live buffer');
  } finally {
    await page.close();
  }
});
