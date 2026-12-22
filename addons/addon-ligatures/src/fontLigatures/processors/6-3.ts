import { ChainingContextualSubstitutionTable, Lookup } from '../tables';
import { ILookupTree } from '../types';

import { listGlyphsByIndex } from './coverage';
import { processInputPosition, processLookaheadPosition, processBacktrackPosition, getInputTree, IEntryMeta } from './helper';

// Bound eager input expansion per subtable. The addon falls back to its
// configured ligatures when a font cannot be loaded.
const MAX_INPUT_ENTRIES = 65536;

/**
 * Build lookup tree for GSUB lookup table 6, format 3.
 * https://docs.microsoft.com/en-us/typography/opentype/spec/gsub#63-chaining-context-substitution-format-3-coverage-based-glyph-contexts
 *
 * @param table JSON representation of the table
 * @param lookups List of lookup tables
 * @param tableIndex Index of this table in the overall lookup
 */
export default function buildTree(table: ChainingContextualSubstitutionTable.IFormat3, lookups: Lookup[], tableIndex: number): ILookupTree {
  const result: ILookupTree = {
    individual: {},
    range: []
  };

  // Each input position extends every prefix. Count the same choices as
  // listGlyphsByIndex, which represents each coverage range as one item.
  let prefixes = 1;
  let remaining = MAX_INPUT_ENTRIES;
  for (const coverage of table.inputCoverage) {
    prefixes *= coverage.format === 1 ? coverage.glyphs.length : coverage.ranges.length;
    remaining -= prefixes;
    if (remaining < 0) {
      throw new RangeError('GSUB input coverage exceeds the lookup tree budget');
    }
  }

  const firstGlyphs = listGlyphsByIndex(table.inputCoverage[0]);

  for (const { glyphId } of firstGlyphs) {
    let currentEntries: IEntryMeta[] = getInputTree(
      result,
      table.lookupRecords,
      lookups,
      0,
      glyphId
    ).map(({ entry, substitution }) => ({ entry, substitutions: [substitution] }));

    for (const [index, coverage] of table.inputCoverage.slice(1).entries()) {
      currentEntries = processInputPosition(
        listGlyphsByIndex(coverage).map(glyph => glyph.glyphId),
        index + 1,
        currentEntries,
        table.lookupRecords,
        lookups
      );
    }

    for (const coverage of table.lookaheadCoverage) {
      currentEntries = processLookaheadPosition(
        listGlyphsByIndex(coverage).map(glyph => glyph.glyphId),
        currentEntries
      );
    }

    for (const coverage of table.backtrackCoverage) {
      currentEntries = processBacktrackPosition(
        listGlyphsByIndex(coverage).map(glyph => glyph.glyphId),
        currentEntries
      );
    }

    // When we get to the end, all of the entries we've accumulated
    // should have a lookup defined
    for (const { entry, substitutions } of currentEntries) {
      entry.lookup = {
        substitutions,
        index: tableIndex,
        subIndex: 0,
        length: table.inputCoverage.length,
        contextRange: [
          -1 * table.backtrackCoverage.length,
          table.inputCoverage.length + table.lookaheadCoverage.length
        ]
      };
    }
  }

  return result;
}
