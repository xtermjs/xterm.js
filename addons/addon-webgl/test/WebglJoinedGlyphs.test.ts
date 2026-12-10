/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import test, { expect } from '@playwright/test';
import type { Terminal } from '@xterm/xterm';
import type { WebglAddon } from '@xterm/addon-webgl';
import { ITestContext, createTestContext, openTerminal, pollFor } from '../../../test/playwright/TestUtils';
import { platform } from 'os';

interface ITestGlyph {
  size: { x: number, y: number };
  offset: { x: number, y: number };
}

interface ITestTextureAtlas {
  getRasterizedGlyphCombinedChar(chars: string, ...args: unknown[]): ITestGlyph;
}

interface ITestWebglAddon extends WebglAddon {
  _renderer?: {
    dimensions: { device: { cell: { width: number }, char: { left: number } } };
    _charAtlas?: ITestTextureAtlas;
  };
}

interface ITestWindow {
  WebglAddon: new () => ITestWebglAddon;
  term: Terminal;
  joinedGlyphs: { [chars: string]: { right: number, height: number } };
}

test.describe('WebGL joined glyphs', () => {
  if (platform() === 'linux') {
    test.skip(({ browserName }) => browserName === 'firefox' || browserName === 'webkit');
  }

  // Every run ends with a |, which is the only tall glyph in it. The height of the run tells whether
  // the last character was drawn.
  for (const { name, char, cellsPerChar } of [
    { name: 'narrow', char: '.', cellsPerChar: 1 },
    { name: 'wide', char: '一', cellsPerChar: 2 }
  ]) {
    test(`long ${name} runs are drawn inside their cells`, async ({ browser }) => {
      const ctx = await createTestContext(browser);
      try {
        // 16px gives common monospace fonts a fractional advance (0.6em = 9.6px) and 9px cells
        await openTerminal(ctx, { fontSize: 16, cols: 80 });
        const reference = `${char}|`;
        const run = `${char.repeat(29)}|`;
        const cellWidth = await renderJoined(ctx, [reference, run]);
        await pollFor(ctx.page, async () => Object.keys(await getJoinedGlyphs(ctx)).length, 2);
        const glyphs = await getJoinedGlyphs(ctx);
        expect(glyphs[run].height).toBe(glyphs[reference].height);
        // The bounds of a glyph that takes up its whole canvas include up to 4px of padding
        expect(glyphs[run].right).toBeLessThanOrEqual(cellWidth * (29 * cellsPerChar + 1) + 4);
        expect(glyphs[run].right).toBeGreaterThan(cellWidth * 29 * cellsPerChar);
      } finally {
        await ctx.page.close();
      }
    });
  }
});

async function renderJoined(ctx: ITestContext, runs: string[]): Promise<number> {
  return ctx.page.evaluate(runs => {
    const w = window as unknown as ITestWindow;
    const addon = new w.WebglAddon();
    w.term.loadAddon(addon);
    const renderer = addon._renderer;
    const atlas = renderer?._charAtlas;
    if (!renderer || !atlas) {
      throw new Error('WebGL renderer and texture atlas must be available');
    }
    w.joinedGlyphs = {};
    const atlasPrototype = Object.getPrototypeOf(atlas) as ITestTextureAtlas;
    const original = atlasPrototype.getRasterizedGlyphCombinedChar;
    atlasPrototype.getRasterizedGlyphCombinedChar = function(chars, ...args) {
      const glyph = original.call(this, chars, ...args);
      w.joinedGlyphs[chars] = {
        right: renderer.dimensions.device.char.left - glyph.offset.x + glyph.size.x,
        height: glyph.size.y
      };
      return glyph;
    };
    w.term.registerCharacterJoiner(text => runs
      .map(run => [text.indexOf(run), run.length])
      .filter(([start]) => start === 0)
      .map(([start, length]) => [start, start + length] as [number, number]));
    w.term.write(runs.join('\r\n'));
    return renderer.dimensions.device.cell.width;
  }, runs);
}

async function getJoinedGlyphs(ctx: ITestContext): Promise<ITestWindow['joinedGlyphs']> {
  return ctx.page.evaluate(() => (window as unknown as ITestWindow).joinedGlyphs);
}
