/**
 * Copyright (c) 2023 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { allowRescaling, computeDeviceCellHeight, computeNextVariantOffset } from './RendererUtils';
import { assert } from 'chai';

describe('RendererUtils', () => {
  it('computeNextVariantOffset', () => {
    const cellWidth = 11;
    const doubleCellWidth = 22;
    let line = 1;
    let variantOffset = 0;

    // should line 1
    // =,_,=_,=_,
    let cells = [cellWidth, cellWidth, doubleCellWidth, doubleCellWidth];
    let result = [1, 0, 0, 0];
    for (let index = 0; index < cells.length; index++) {
      const cell = cells[index];
      variantOffset = computeNextVariantOffset(cell, line, variantOffset);
      assert.equal(variantOffset, result[index]);
    }

    // should line 2
    // ==__==__==_,_==__==__==,__==__==__==__==__==__,==__==__==__==__==__==,
    line = 2;
    variantOffset = 0;
    cells = [cellWidth, cellWidth, doubleCellWidth, doubleCellWidth];
    result = [3, 2, 0, 2];
    for (let index = 0; index < cells.length; index++) {
      const cell = cells[index];
      variantOffset = computeNextVariantOffset(cell, line, variantOffset);
      assert.equal(variantOffset, result[index]);
    }

    // should line 3
    // ===___===__,_===___===_,__===___===___===___==,=___===___===___===___,
    line = 3;
    variantOffset = 0;
    cells = [cellWidth, cellWidth, doubleCellWidth, doubleCellWidth];
    result = [5, 4, 2, 0];
    for (let index = 0; index < cells.length; index++) {
      const cell = cells[index];
      variantOffset = computeNextVariantOffset(cell, line, variantOffset);
      assert.equal(variantOffset, result[index]);
    }
  });

  describe('computeDeviceCellHeight', () => {
    it('should multiply the char height by a numeric line height and floor the result', () => {
      assert.strictEqual(computeDeviceCellHeight(1, 17, 1), 17);
      assert.strictEqual(computeDeviceCellHeight(1.2, 17, 1), 20);
      assert.strictEqual(computeDeviceCellHeight(1.5, 17, 1), 25);
      assert.strictEqual(computeDeviceCellHeight(2, 17, 1), 34);
    });
    it('should not scale a numeric line height by the device pixel ratio', () => {
      assert.strictEqual(computeDeviceCellHeight(1.2, 34, 2), 40);
    });
    it('should use a pixel line height as the cell height', () => {
      assert.strictEqual(computeDeviceCellHeight('20px', 17, 1), 20);
      assert.strictEqual(computeDeviceCellHeight('23px', 17, 1), 23);
    });
    it('should scale a pixel line height by the device pixel ratio', () => {
      assert.strictEqual(computeDeviceCellHeight('20px', 34, 2), 40);
      assert.strictEqual(computeDeviceCellHeight('20px', 26, 1.5), 30);
    });
    it('should round a pixel line height to whole device pixels', () => {
      assert.strictEqual(computeDeviceCellHeight('20.4px', 17, 1), 20);
      assert.strictEqual(computeDeviceCellHeight('20.5px', 17, 1), 21);
      assert.strictEqual(computeDeviceCellHeight('21px', 22, 1.25), 26);
    });
    it('should not allow a pixel line height to be smaller than the char height', () => {
      assert.strictEqual(computeDeviceCellHeight('10px', 17, 1), 17);
      assert.strictEqual(computeDeviceCellHeight('10px', 34, 2), 34);
      assert.strictEqual(computeDeviceCellHeight('17px', 17, 1), 17);
    });
  });

  describe('allowRescaling', () => {
    it('should rescale a glyph that ends more than half way into the following cell', () => {
      assert.equal(allowRescaling(0x2228, 1, 11, 7, 1), true);
      assert.equal(allowRescaling(0x222A, 1, 12, 8, 1), true);
      assert.equal(allowRescaling(0x2228, 1, 11, 7, 0), true);
      assert.equal(allowRescaling(0x2228, 1, 9, 7, 2), true);
      assert.equal(allowRescaling(0x222A, 1, 8, 7, 3), true);
    });

    it('should not rescale a glyph that ends at most half way into the following cell', () => {
      assert.equal(allowRescaling(0x2228, 1, 10, 7, 0), false);
      assert.equal(allowRescaling(0x2228, 1, 9, 7, 1), false);
      assert.equal(allowRescaling(0x222A, 1, 11, 8, 1), false);
      assert.equal(allowRescaling(0x2228, 1, 11, 7, -1), false);
    });

    it('should rescale a glyph wider than 1.5 cells that starts left of the cell', () => {
      assert.equal(allowRescaling(0x2228, 1, 12, 7, -2), true);
    });

    it('should not rescale a glyph no wider than its cell that starts far into the cell', () => {
      assert.equal(allowRescaling(0x230C, 1, 5, 7, 13), false);
      assert.equal(allowRescaling(0x25E2, 1, 7, 7, 6), false);
    });

    it('should not rescale excluded glyphs that end more than half way into the following cell', () => {
      assert.equal(allowRescaling(0x41, 1, 11, 7, 1), false);
      assert.equal(allowRescaling(0x2228, 2, 11, 7, 1), false);
      assert.equal(allowRescaling(0x1F600, 1, 11, 7, 1), false);
      assert.equal(allowRescaling(0xE0B0, 1, 11, 7, 1), false);
      assert.equal(allowRescaling(0xF000, 1, 11, 7, 1), false);
    });

    it('should only add glyphs wider than their cell that end more than half way into the following cell', () => {
      for (let cellWidth = 1; cellWidth <= 24; cellWidth++) {
        for (let glyphSizeX = 1; glyphSizeX <= cellWidth * 3; glyphSizeX++) {
          for (let glyphLeft = -cellWidth; glyphLeft <= cellWidth * 2; glyphLeft++) {
            const rescaledBefore = glyphSizeX > Math.ceil(cellWidth * 1.5);
            const overlapIntoNextCell = glyphSizeX + glyphLeft - cellWidth;
            if (rescaledBefore || glyphSizeX <= cellWidth || overlapIntoNextCell <= cellWidth / 2) {
              assert.equal(allowRescaling(0x2228, 1, glyphSizeX, cellWidth, glyphLeft), rescaledBefore, `${glyphSizeX}px glyph at ${glyphLeft} in a ${cellWidth}px cell`);
            }
          }
        }
      }
    });
  });
});
