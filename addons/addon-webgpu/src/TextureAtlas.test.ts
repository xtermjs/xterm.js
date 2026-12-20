/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { assert } from 'chai';
import { AtlasPage } from './TextureAtlas';

function createPage(width = 64, height = width): AtlasPage {
  let storedPixels: ImageData | undefined;
  const context = {
    clearRect: () => {},
    getImageData: (_x: number, _y: number, w: number, h: number) => storedPixels ?? { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) } as ImageData,
    putImageData: (imageData: ImageData) => { storedPixels = imageData; }
  } as unknown as CanvasRenderingContext2D;
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context
  } as unknown as HTMLCanvasElement;
  const document = {
    createElement: () => canvas
  } as unknown as Document;
  return new AtlasPage(document, width, undefined, height);
}

describe('TextureAtlas dirty history', () => {
  it('merges touching dirty rectangles', () => {
    const page = createPage();
    const initialVersion = page.version;

    page.markDirty(1, 2, 3, 4);
    page.markDirty(4, 2, 2, 4);

    assert.deepEqual(page.getDirtyRectsSince(initialVersion), [{
      x: 1,
      y: 2,
      width: 5,
      height: 4,
      version: page.version
    }]);
  });

  it('keeps dirty history available to independent consumers', () => {
    const page = createPage();
    const initialVersion = page.version;
    page.markDirty(1, 1, 2, 2);
    const firstVersion = page.version;
    page.markDirty(10, 10, 2, 2);

    assert.lengthOf(page.getDirtyRectsSince(initialVersion)!, 2);
    assert.lengthOf(page.getDirtyRectsSince(firstVersion)!, 1);
    assert.lengthOf(page.getDirtyRectsSince(initialVersion)!, 2);
  });

  it('falls back to a full upload after retained history overflows', () => {
    const page = createPage();
    const initialVersion = page.version;
    for (let i = 0; i < 257; i++) {
      page.markDirty(i * 2, 0, 1, 1);
    }
    assert.isUndefined(page.getDirtyRectsSince(initialVersion));
  });

  it('filters dirty rectangles before merging so newer readers do not re-upload old glyphs', () => {
    const page = createPage();
    const v0 = page.version;

    page.markDirty(1, 2, 3, 4);
    const v1 = page.version;
    page.markDirty(4, 2, 2, 4);

    assert.deepEqual(page.getDirtyRectsSince(v0), [{
      x: 1,
      y: 2,
      width: 5,
      height: 4,
      version: page.version
    }]);
    assert.deepEqual(page.getDirtyRectsSince(v1), [{
      x: 4,
      y: 2,
      width: 2,
      height: 4,
      version: page.version
    }]);
  });

  it('merges transitively bridging dirty rectangles without merging diagonal corners', () => {
    const page = createPage();
    const initialVersion = page.version;

    page.markDirty(0, 0, 2, 2);
    page.markDirty(4, 0, 2, 2);
    page.markDirty(2, 0, 2, 2);
    page.markDirty(6, 2, 2, 2);

    assert.deepEqual(page.getDirtyRectsSince(initialVersion), [
      { x: 0, y: 0, width: 6, height: 2, version: page.version - 1 },
      { x: 6, y: 2, width: 2, height: 2, version: page.version }
    ]);
  });

  it('grows page height while preserving glyph Y clip coordinates and invalidating dirty history', () => {
    const page = createPage(2048, 128);
    const v0 = page.version;
    const glyph = {
      texturePage: 1,
      texturePosition: { x: 0, y: 64 },
      texturePositionClipSpace: { x: 0, y: 0.5 },
      size: { x: 600, y: 16 },
      sizeClipSpace: { x: 600 / 2048, y: 16 / 128 },
      offset: { x: 0, y: 0 }
    };
    page.addGlyph(glyph);
    page.markDirty(0, 64, 600, 16);

    page.growHeight(256);

    assert.equal(page.canvas.width, 2048);
    assert.equal(page.canvas.height, 256);
    assert.equal(glyph.texturePositionClipSpace.y, 64 / 256);
    assert.equal(glyph.sizeClipSpace.y, 16 / 256);
    assert.isUndefined(page.getDirtyRectsSince(v0));
  });

  it('drops glyphs and resets used pixel ratio on clear', () => {
    const page = createPage(64, 64);
    page.addGlyph({
      texturePage: 0,
      texturePosition: { x: 0, y: 0 },
      texturePositionClipSpace: { x: 0, y: 0 },
      size: { x: 8, y: 16 },
      sizeClipSpace: { x: 8 / 64, y: 16 / 64 },
      offset: { x: 0, y: 0 }
    });
    assert.equal(page.glyphs.length, 1);
    assert.isAbove(page.percentageUsed, 0);

    page.clear();

    assert.equal(page.glyphs.length, 0);
    assert.equal(page.percentageUsed, 0);
  });

  it('falls back to a full upload after layout invalidation', () => {
    const page = createPage();
    const initialVersion = page.version;
    page.markDirty(1, 1, 2, 2);
    page.invalidateDirtyHistory();
    assert.isUndefined(page.getDirtyRectsSince(initialVersion));
  });
});
