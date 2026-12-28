/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { assert } from 'chai';
import { findIndicPhraseRanges, MAX_RANGE_LENGTH } from './IndicPhraseRanges';

function joined(text: string): string[] {
  return findIndicPhraseRanges(text).map(([start, end]) => text.slice(start, end));
}

describe('findIndicPhraseRanges', () => {
  it('leaves other text alone', () => {
    for (const text of ['', 'hello world', 'ab中c 😀', 'é', 'नमस'.slice(0, 0)]) {
      assert.deepEqual(findIndicPhraseRanges(text), []);
    }
  });

  it('joins a phrase: its words and the spaces and punctuation between them', () => {
    assert.deepEqual(joined('ఒక చిన్న గ్రామంలో రాము అనే అబ్బాయి ఉండేవాడు.'), ['ఒక చిన్న గ్రామంలో రాము అనే అబ్బాయి ఉండేవాడు.']);
    assert.deepEqual(joined('"అవును," అన్నాడు.'), ['అవును," అన్నాడు.']);
    assert.deepEqual(joined('अमन, नमस्ते!'), ['अमन, नमस्ते!']);
  });

  it('ends a phrase at Latin text, digits and other scripts', () => {
    assert.deepEqual(joined('నేను React మరియు Next.js తో'), ['నేను', 'మరియు', 'తో']);
    assert.deepEqual(joined('ధర: ₹1,250 మాత్రమే!'), ['ధర:', 'మాత్రమే!']);
    assert.deepEqual(joined('తెలుగు中文తెలుగు'), ['తెలుగు', 'తెలుగు']);
  });

  it('keeps conjuncts, vowel signs and joiners in their word', () => {
    for (const word of ['క్షి', 'స్త్రీ', 'కృష్ణుడు', 'శ్రీకృష్ణదేవరాయలు', 'సాఫ్ట్\u200cవేర్', 'ಕನ್ನಡ', 'മലയാളം', 'ශ්‍රී', 'हिन्दी', 'বাংলা']) {
      assert.deepEqual(joined(word), [word], word);
    }
  });

  it('does not join a lone letter, which already renders in its cell', () => {
    assert.deepEqual(joined('a క b'), []);
  });

  it('does not open a phrase at a mark that has no letter before it', () => {
    assert.deepEqual(joined('ు'), []);
    assert.deepEqual(joined(' ుక'), []);
  });

  it('splits a long phrase at a space', () => {
    const text = Array(20).fill('తెలుగు').join(' ');
    const ranges = findIndicPhraseRanges(text);
    assert.isAbove(ranges.length, 1);
    for (const [start, end] of ranges) {
      assert.isAtMost(end - start, MAX_RANGE_LENGTH);
      assert.notEqual(text[start], ' ');
      assert.notEqual(text[end - 1], ' ');
    }
    assert.equal(ranges.map(([s, e]) => text.slice(s, e)).join(' '), text);
  });

  it('returns a new array each call', () => {
    const a = findIndicPhraseRanges('తెలుగు');
    a.push([0, 1]);
    assert.deepEqual(findIndicPhraseRanges('తెలుగు'), [[0, 6]]);
  });
});
