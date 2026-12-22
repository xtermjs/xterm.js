import { assert } from 'chai';
import buildTree from './processors/6-3';

describe('addon-ligatures - chained input coverage', () => {
  it('rejects excessive input expansion before building the tree', () => {
    const glyphs = Array.from({ length: 256 }, (_, i) => i + 1);
    const coverage = { format: 1 as const, glyphs };
    // 256 first entries plus 256 * 256 second entries.
    assert.throws(() => buildTree({
      substFormat: 3,
      inputCoverage: [coverage, coverage],
      backtrackCoverage: [],
      lookaheadCoverage: [],
      lookupRecords: []
    }, [], 0), RangeError, 'GSUB input coverage');
  });

  it('counts a contiguous coverage range as one choice', () => {
    const coverage = { format: 2 as const, ranges: [{ start: 1, end: 256, index: 0 }] };
    const tree = buildTree({
      substFormat: 3,
      inputCoverage: [coverage, coverage],
      backtrackCoverage: [],
      lookaheadCoverage: [],
      lookupRecords: []
    }, [], 0);
    assert.strictEqual(tree.range[0].entry.forward?.range[0].entry.lookup?.length, 2);
  });
});
