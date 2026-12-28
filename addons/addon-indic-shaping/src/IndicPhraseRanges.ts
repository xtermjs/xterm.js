/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

// The Indic scripts, Devanagari (U+0900) to Sinhala (U+0DFF), write a syllable as a consonant
// cluster with vowel signs that the font reorders, stacks and joins. xterm.js gives these the cells
// of wcwidth(3) (a spacing vowel sign or each consonant of a conjunct takes a cell) and draws every
// cell on its own, so the font never sees the syllable and the letters come apart. These ranges
// join a phrase, its words and the spaces and punctuation between them, so that the renderers draw
// it as one string, which the browser shapes as it does on a web page.

const enum IndicBlock {
  FIRST = 0x0900,
  LAST = 0x0DFF
}

/**
 * A word: an Indic letter, then Indic letters and marks and the zero-width joiners. A mark with no
 * letter before it renders in the cell before it, so a word does not start at one.
 */
const WORD = '(?=\\p{L})[\\u0900-\\u0DFF][\\u0900-\\u0DFF\\u200C\\u200D]*';
/** Spaces and punctuation that may sit between two words of a phrase. */
const BETWEEN = '[ ,.!?;:\'"()\\u2013\\u2014\\u2018\\u2019\\u201C\\u201D\\u0964\\u0965-]+';
/** Punctuation that may end a phrase. */
const TRAILING = '[,.!?;:\'"()\\u2019\\u201D\\u0964\\u0965]*';
const PHRASE = new RegExp(`${WORD}(?:${BETWEEN}${WORD})*${TRAILING}`, 'gu');

/**
 * The longest phrase joined as one range, in UTF-16 code units. A longer phrase is split at a
 * space, so each range stays a reasonable size for the WebGL texture atlas.
 */
export const MAX_RANGE_LENGTH = 48;

function containsIndicText(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= IndicBlock.FIRST && code <= IndicBlock.LAST) {
      return true;
    }
  }
  return false;
}

/**
 * Character joiner handler: the [start, end) ranges of the Indic phrases of a line, each longer
 * than one code unit. A new array each call, as xterm.js merges the ranges of other joiners into
 * it.
 */
export function findIndicPhraseRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  if (!containsIndicText(text)) {
    return ranges;
  }
  PHRASE.lastIndex = 0;
  for (const match of text.matchAll(PHRASE)) {
    let start = match.index!;
    const end = start + match[0].length;
    while (end - start > MAX_RANGE_LENGTH) {
      const cut = text.lastIndexOf(' ', start + MAX_RANGE_LENGTH);
      if (cut <= start) {
        break;
      }
      if (cut - start > 1) {
        ranges.push([start, cut]);
      }
      start = cut + 1;
    }
    if (end - start > 1) {
      ranges.push([start, end]);
    }
  }
  return ranges;
}
