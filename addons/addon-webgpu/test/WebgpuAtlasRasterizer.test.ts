/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { decodePng } from '@lunapaint/png-codec';
import test, { expect } from '@playwright/test';
import { createTestContext, ITestContext, openTerminal } from '../../../test/playwright/TestUtils';

let ctx: ITestContext;

test.beforeEach(async ({ browser }) => {
  ctx = await createTestContext(browser);
});

test.afterEach(async () => await ctx?.page.close());

test.describe('WebGPU atlas upload and rasterizer regressions', () => {
  test.skip(({ browserName }) => browserName !== 'chromium');

  test('uploads only newly added glyphs across frames without re-uploading older glyphs', async () => {
    await openTerminal(ctx, { cols: 40, rows: 6, cursorBlink: false });
    const result = await ctx.page.evaluate(async () => {
      const addon = new window.WebgpuAddon();
      window.term.loadAddon(addon);
      await addon.ready;
      const renderer = (addon as any)._renderer;
      const atlas = renderer._charAtlas;
      const writeAndRender = async (data: string) => {
        await new Promise<void>(resolve => window.term.write(data, resolve));
        renderer.renderRows(0, window.term.rows - 1);
        await renderer.whenIdle();
      };

      // Wait for atlas warm-up idle tasks to finish so only the test glyphs mark the page dirty.
      const ascii = Array.from({ length: 93 }, (_, i) => String.fromCharCode(33 + i)).join('');
      await writeAndRender(`\x1b[?25l\x1b[H${ascii}`);
      await new Promise<void>(resolve => setTimeout(resolve, 100));
      renderer.renderRows(0, window.term.rows - 1);
      await renderer.whenIdle();

      const beforePixels = renderer.diagnostics.atlasUploadPixels;
      let markedPixels = 0;
      const page0 = atlas.pages[0];
      const originalMarkDirty = page0.markDirty.bind(page0);
      page0.markDirty = (x: number, y: number, w: number, h: number) => {
        markedPixels += w * h;
        return originalMarkDirty(x, y, w, h);
      };

      for (let i = 1; i <= 120; i++) {
        await writeAndRender(`\x1b[1;1H\x1b[38;2;${i};${(i * 3) & 255};${(i * 7) & 255}mX\x1b[0m`);
      }

      page0.markDirty = originalMarkDirty;
      const uploadedPixels = renderer.diagnostics.atlasUploadPixels - beforePixels;
      return { markedPixels, uploadedPixels };
    });

    expect(result.markedPixels).toBeGreaterThan(0);
    // Filtering dirty rects before merging prevents O(N^2) re-uploads of earlier glyphs.
    expect(result.uploadedPixels).toBe(result.markedPixels);
  });

  test('starts the overflow page short, grows it on demand, and bounds later scratch readbacks', async () => {
    await openTerminal(ctx, { cols: 120, rows: 12, fontSize: 14, fontFamily: 'monospace', cursorBlink: false });
    const firstRunStats = await ctx.page.evaluate(async () => {
      const addon = new window.WebgpuAddon();
      window.term.loadAddon(addon);
      await addon.ready;
      const renderer = (addon as any)._renderer;
      const atlas = renderer._charAtlas;
      const device: GPUDevice = renderer._device;
      device.pushErrorScope('validation');
      atlas._config.deviceMaxTextureSize = 2048;
      window.term.registerCharacterJoiner((s: string) => s.startsWith('WWW') ? [[0, 96]] : []);

      const writeAndRender = async (data: string) => {
        await new Promise<void>(resolve => window.term.write(data, resolve));
        renderer.renderRows(0, window.term.rows - 1);
        await renderer.whenIdle();
      };

      await writeAndRender('\x1b[?25l\x1b[H' + 'W'.repeat(96));
      const pagesAfterFirst = atlas.pages.map((p: any) => [p.canvas.width, p.canvas.height]);

      const tmpCtx: CanvasRenderingContext2D = atlas._tmpCtx;
      const originalGetImageData = tmpCtx.getImageData.bind(tmpCtx);
      const reads: [number, number][] = [];
      tmpCtx.getImageData = function(x: number, y: number, w: number, h: number): ImageData {
        reads.push([w, h]);
        return originalGetImageData(x, y, w, h);
      };
      await writeAndRender('\r\n\x1b[38;2;17;113;214mX\x1b[0m');
      tmpCtx.getImageData = originalGetImageData;

      return {
        pagesAfterFirst,
        reads,
        tmpCanvasWidth: atlas._tmpCanvas.width,
        cellWidth: renderer.dimensions.device.cell.width,
        validationError: (await device.popErrorScope())?.message
      };
    });

    expect(firstRunStats.validationError).toBeUndefined();
    expect(firstRunStats.pagesAfterFirst[1]).toEqual([2048, 128]);
    expect(firstRunStats.reads.length).toBeGreaterThan(0);
    // Scratch canvas grew to fit 96 W's, but the single 'X' readback stays bounded.
    expect(firstRunStats.tmpCanvasWidth).toBeGreaterThan(512);
    expect(firstRunStats.reads[0][0]).toBeLessThanOrEqual(firstRunStats.cellWidth * 2 + 8);

    const screen = ctx.page.locator('#terminal-container .xterm-screen');
    const beforeGrow = (await decodePng(new Uint8Array(await screen.screenshot()), { force32: true })).image;

    // Write enough uniquely colored wide runs on rows 3..11 to exceed the initial 128px overflow height,
    // leaving row 1 (the original 96-W run) untouched so we can verify its pixels stay identical.
    const growResult = await ctx.page.evaluate(async () => {
      const renderer = (window.term as any)._core._renderService._renderer.value;
      const atlas = renderer._charAtlas;
      const device: GPUDevice = renderer._device;
      device.pushErrorScope('validation');
      const writeAndRender = async (data: string) => {
        await new Promise<void>(resolve => window.term.write(data, resolve));
        renderer.renderRows(0, window.term.rows - 1);
        await renderer.whenIdle();
      };
      for (let i = 1; i <= 60; i++) {
        const row = 3 + (i % 9);
        await writeAndRender(`\x1b[${row};1H\x1b[38;2;${(i * 4) & 255};${(i * 19) & 255};${(i * 37) & 255}m${'W'.repeat(96)}\x1b[0m`);
      }
      const overflowPage = atlas._overflowSizePage;
      return {
        width: overflowPage.canvas.width,
        height: overflowPage.canvas.height,
        validationError: (await device.popErrorScope())?.message
      };
    });

    expect(growResult.validationError).toBeUndefined();
    expect(growResult.width).toBe(2048);
    expect(growResult.height).toBeGreaterThan(128);

    const afterGrow = (await decodePng(new Uint8Array(await screen.screenshot()), { force32: true })).image;
    const rowHeight = Math.floor(beforeGrow.height / 12);
    const rowBytes = beforeGrow.width * rowHeight * 4;
    expect(
      Buffer.compare(Buffer.from(beforeGrow.data.subarray(0, rowBytes)), Buffer.from(afterGrow.data.subarray(0, rowBytes))),
      'first joined run must render identically after the overflow page grows'
    ).toBe(0);
  });

  test('bounds scratch canvas readbacks with allowTransparency enabled', async () => {
    await openTerminal(ctx, { cols: 120, rows: 6, fontSize: 14, fontFamily: 'monospace', allowTransparency: true, cursorBlink: false });
    const result = await ctx.page.evaluate(async () => {
      const addon = new window.WebgpuAddon();
      window.term.loadAddon(addon);
      await addon.ready;
      const renderer = (addon as any)._renderer;
      const atlas = renderer._charAtlas;
      atlas._config.deviceMaxTextureSize = 2048;
      window.term.registerCharacterJoiner((s: string) => s.startsWith('WWW') ? [[0, 96]] : []);
      const writeAndRender = async (data: string) => {
        await new Promise<void>(resolve => window.term.write(data, resolve));
        renderer.renderRows(0, window.term.rows - 1);
        await renderer.whenIdle();
      };
      await writeAndRender('\x1b[?25l\x1b[H' + 'W'.repeat(96));
      const tmpCtx: CanvasRenderingContext2D = atlas._tmpCtx;
      const originalGetImageData = tmpCtx.getImageData.bind(tmpCtx);
      const reads: [number, number][] = [];
      tmpCtx.getImageData = function(x: number, y: number, w: number, h: number): ImageData {
        reads.push([w, h]);
        return originalGetImageData(x, y, w, h);
      };
      await writeAndRender('\r\n\x1b[38;2;40;180;90mZ\x1b[0m');
      tmpCtx.getImageData = originalGetImageData;
      return { reads, cellWidth: renderer.dimensions.device.cell.width };
    });

    expect(result.reads.length).toBeGreaterThan(0);
    expect(result.reads[0][0]).toBeLessThanOrEqual(result.cellWidth * 2 + 8);
  });

  test('concealed text (SGR 8) does not leak canvas saves on the scratch context', async () => {
    await openTerminal(ctx, { cols: 40, rows: 4, cursorBlink: false });
    const result = await ctx.page.evaluate(async () => {
      const addon = new window.WebgpuAddon();
      window.term.loadAddon(addon);
      await addon.ready;
      const renderer = (addon as any)._renderer;
      const atlas = renderer._charAtlas;
      const tmpCtx: CanvasRenderingContext2D = atlas._tmpCtx;
      let saves = 0;
      let restores = 0;
      const originalSave = tmpCtx.save.bind(tmpCtx);
      const originalRestore = tmpCtx.restore.bind(tmpCtx);
      tmpCtx.save = () => { saves++; originalSave(); };
      tmpCtx.restore = () => { restores++; originalRestore(); };

      let payload = '\x1b[?25l\x1b[H';
      for (let i = 0; i < 80; i++) {
        payload += `\x1b[1;1H\x1b[8;38;2;${i * 3};${(i * 5) & 255};${(i * 7) & 255};48;2;10;20;30mX\x1b[0m`;
      }
      await new Promise<void>(resolve => window.term.write(payload, resolve));
      renderer.renderRows(0, window.term.rows - 1);
      await renderer.whenIdle();

      tmpCtx.save = originalSave;
      tmpCtx.restore = originalRestore;
      // An extra restore() must be a no-op if no unmatched saves remain on the stack.
      tmpCtx.fillStyle = '#123456';
      tmpCtx.restore();
      return { saves, restores, fillStyleAfterRestore: tmpCtx.fillStyle };
    });

    expect(result.saves).toBe(result.restores);
    expect(result.fillStyleAfterRestore).toBe('#123456');
  });
});
