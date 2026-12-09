/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { assert } from 'chai
';
import { customGlyphDefinitions } from './CustomGlyphDefinitions';
import { CustomGlyphDefinitionType, type CustomGlyphDefinitionPart } from './Types';

const BRACKET_PIECE_FIRST = 0x239B;
const BRACKET_PIECE_LAST = 0x23AD;

/**
 * Vertical stacks of bracket pieces as they are used to build tall delimiters, ordered from top
 * to bottom.
 */
const BRACKET_PIECE_STACKS: { name: string, pieces: number[] }[] = [
  { name: 'left parenthesis', pieces: [0x239B, 0x239C, 0x239D] },
  { name: 'right parenthesis', pieces: [0x239E, 0x239F, 0x23A0] },
  { name: 'left square bracket', pieces: [0x23A1, 0x23A2, 0x23A3] },
  { name: 'right square bracket', pieces: [0x23A4, 0x23A5, 0x23A6] },
  // The curly bracket middle piece is surrounded by extensions.
  { name: 'left curly bracket', pieces: [0x23A7, 0x23AA, 0x23A8, 0x23AA, 0x23A9] },
  { name: 'right curly bracket', pieces: [0x23AB, 0x23AA, 0x23AC, 0x23AA, 0x23AD] }
];

function describeCode(code: number): string {
  return `U+${code.toString(16).toUpperCase()}`;
}

function getPart(code: number): CustomGlyphDefinitionPart {
  const definition = customGlyphDefinitions[String.fromCodePoint(code)];
  assert.exists(definition, `Expected a custom glyph definition for ${describeCode(code)}`);
  const parts = Array.isArray(definition) ? definition : [definition];
  assert.lengthOf(parts, 1, `Expected a single part for ${describeCode(code)}`);
  return parts[0];
}

function getPathData(code: number): string {
  const part = getPart(code);
  assert.equal(part.type, CustomGlyphDefinitionType.PATH_FUNCTION, `Expected a path function for ${describeCode(code)}`);
  assert.typeOf(part.data, 'string', `Expected static path data for ${describeCode(code)}`);
  return part.data as string;
}

function getCoordinates(pathData: string): { x: number, y: number }[] {
  const values = pathData.match(/-?(?:\d+\.?\d*|\.\d+)/g)?.map(Number) ?? [];
  const coordinates: { x: number, y: number }[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) {
    coordinates.push({ x: values[i], y: values[i + 1] });
  }
  return coordinates;
}

/** Gets the x coordinate where a piece touches the top or bottom edge of the cell. */
function getEdgeX(code: number, edge: 'top' | 'bottom'): number {
  const expectedY = edge === 'top' ? 0 : 1;
  const matches = getCoordinates(getPathData(code)).filter(coordinate => coordinate.y === expectedY);
  assert.lengthOf(matches, 1, `Expected ${describeCode(code)} to touch the ${edge} edge exactly once`);
  return matches[0].x;
}

describe('CustomGlyphDefinitions', () => {
  describe('bracket pieces (239B-23AD)', () => {
    it('defines every bracket piece as a stroked path', () => {
      for (let code = BRACKET_PIECE_FIRST; code <= BRACKET_PIECE_LAST; code++) {
        const part = getPart(code);
        assert.equal(part.type, CustomGlyphDefinitionType.PATH_FUNCTION, `Expected a path function for ${describeCode(code)}`);
        assert.equal(part.strokeWidth, 1, `Expected a stroke width of 1 for ${describeCode(code)}`);
        assert.typeOf(part.data, 'string', `Expected static path data for ${describeCode(code)}`);
      }
    });

    it('keeps every coordinate within the cell bounds', () => {
      for (let code = BRACKET_PIECE_FIRST; code <= BRACKET_PIECE_LAST; code++) {
        for (const { x, y } of getCoordinates(getPathData(code))) {
          assert.isAtLeast(x, 0, `Expected x to be within the cell for ${describeCode(code)}`);
          assert.isAtMost(x, 1, `Expected x to be within the cell for ${describeCode(code)}`);
          assert.isAtLeast(y, 0, `Expected y to be within the cell for ${describeCode(code)}`);
          assert.isAtMost(y, 1, `Expected y to be within the cell for ${describeCode(code)}`);
        }
      }
    });

    it('joins vertically stacked pieces at the same x coordinate', () => {
      for (const stack of BRACKET_PIECE_STACKS) {
        for (let i = 0; i < stack.pieces.length - 1; i++) {
          const upper = stack.pieces[i];
          const lower = stack.pieces[i + 1];
          assert.closeTo(
            getEdgeX(upper, 'bottom'),
            getEdgeX(lower, 'top'),
            1e-9,
            `Expected the bottom of ${describeCode(upper)} to line up with the top of ${describeCode(lower)} in the ${stack.name} stack`
          );
        }
      }
    });
  });
});
