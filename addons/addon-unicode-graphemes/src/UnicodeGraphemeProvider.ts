/**
 * Copyright (c) 2023 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { IUnicodeVersionProvider } from '@xterm/xterm';
import { UnicodeCharProperties, UnicodeCharWidth } from 'common/services/Services';
import { UnicodeService } from 'common/services/UnicodeService';
import * as UC from './third-party/UnicodeProperties';

export class UnicodeGraphemeProvider implements IUnicodeVersionProvider {
  public readonly version;
  public ambiguousCharsAreWide: boolean = false;
  public readonly handleGraphemes: boolean;

  constructor(handleGraphemes: boolean = true) {
    this.version = handleGraphemes ? '15-graphemes' : '15';
    this.handleGraphemes = handleGraphemes;
  }

  private static readonly _plainNarrowProperties: UnicodeCharProperties
    = UnicodeService.createPropertyValue(UC.GRAPHEME_BREAK_Other, 1, false);

  /**
   * Format (Cf) characters that are zero-width but that the grapheme break
   * data treats like `Other`, so they would otherwise advance the cursor.
   * All of these are covered by the zero-width ranges in `UnicodeV6` and
   * the published `UnicodeV11` data.
   */
  private static readonly _zeroWidthFormatRanges: ReadonlyArray<readonly [number, number]> = [
    [0x200B, 0x200B], // ZERO WIDTH SPACE
    [0x200E, 0x200F], // LEFT-TO-RIGHT MARK, RIGHT-TO-LEFT MARK
    [0x202A, 0x202E], // bidirectional embedding/override controls
    [0x2060, 0x2063], // word joiner, invisible operators
    [0x206A, 0x206F], // deprecated formatting controls
    [0xFEFF, 0xFEFF], // ZERO WIDTH NO-BREAK SPACE (BOM)
    [0xFFF9, 0xFFFB], // interlinear annotation controls
    [0x1D173, 0x1D17A], // musical symbol format controls
    [0xE0001, 0xE0001] // LANGUAGE TAG
  ];

  private static _isZeroWidthFormat(codepoint: number): boolean {
    const ranges = UnicodeGraphemeProvider._zeroWidthFormatRanges;
    for (let i = 0; i < ranges.length; i++) {
      if (codepoint < ranges[i][0]) {
        return false;
      }
      if (codepoint <= ranges[i][1]) {
        return true;
      }
    }
    return false;
  }

  public charProperties(codepoint: number, preceding: UnicodeCharProperties): UnicodeCharProperties {
    // Optimize the simple ASCII case, under the condition that
    // UnicodeService.extractCharKind(preceding) === GRAPHEME_BREAK_Other
    // (which also covers the case that preceding === 0).
    if ((codepoint >= 32 && codepoint < 127) && (preceding >> 3) === 0) {
      return UnicodeGraphemeProvider._plainNarrowProperties;
    }

    let charInfo = UC.getInfo(codepoint);
    let w = UC.infoToWidthInfo(charInfo);
    let shouldJoin = false;
    if (w >= 2) {
      // Treat emoji_presentation_selector as WIDE.
      w = w === 3 || this.ambiguousCharsAreWide || codepoint === 0xfe0f ? 2 : 1;
    } else {
      w = 1;
    }
    const isZeroWidthFormat = UnicodeGraphemeProvider._isZeroWidthFormat(codepoint);
    if (isZeroWidthFormat) {
      w = 0;
    }
    if (preceding !== 0) {
      const oldWidth = UnicodeService.extractWidth(preceding);
      if (this.handleGraphemes) {
        charInfo = UC.shouldJoin(UnicodeService.extractCharKind(preceding), charInfo);
      } else {
        charInfo = w === 0 ? 1 : 0;
      }
      // Attach a zero-width format character to the preceding cell (like
      // UnicodeV6's `shouldJoin = width === 0 && preceding !== 0`) so it
      // contributes no width instead of advancing the cursor.
      shouldJoin = isZeroWidthFormat || charInfo > 0;
      if (shouldJoin) {
        if (oldWidth > w) {
          w = oldWidth;
        } else if (charInfo === UC.GRAPHEME_BREAK_SAW_Regional_Pair) {
          w = 2;
        }
      }
    }
    return UnicodeService.createPropertyValue(charInfo, w, shouldJoin);
  }

  public wcwidth(codepoint: number): UnicodeCharWidth {
    if (UnicodeGraphemeProvider._isZeroWidthFormat(codepoint)) {
      return 0;
    }
    const charInfo = UC.getInfo(codepoint);
    const w = UC.infoToWidthInfo(charInfo);
    const kind = (charInfo & UC.GRAPHEME_BREAK_MASK) >> UC.GRAPHEME_BREAK_SHIFT;
    if (kind === UC.GRAPHEME_BREAK_Extend || kind === UC.GRAPHEME_BREAK_Prepend) {
      return 0;
    }
    if (w >= 2 && (w === 3 || this.ambiguousCharsAreWide)) {
      return 2;
    }
    return 1;
  }
}
