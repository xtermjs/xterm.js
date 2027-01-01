/**
 * Copyright (c) 2023 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import * as assert from 'assert';
import { IWidthCacheFontVariantMeasurer, WidthCache, WidthCacheSettings } from './WidthCache';


class MockWidthCacheFontVariantCanvas implements IWidthCacheFontVariantMeasurer {
  public widths: { [key: string]: number } = {};

  public setFont(_fontFamily: string, _fontSize: number, _fontWeight: unknown, _italic: boolean): void {
  }

  public measure(c: string): number {
    return this.widths[c] ?? 5;
  }
}

export class TestWidthCache extends WidthCache {
  public get flat(): Float32Array {
    return (this as any)._flat;
  }
  public get holey(): Map<string, number> | undefined {
    return (this as any)._holey;
  }
  public get canvasElements(): MockWidthCacheFontVariantCanvas[] {
    return (this as any)._canvasElements;
  }
  public get domElements(): MockWidthCacheFontVariantCanvas[] {
    return (this as any)._domElements;
  }

  constructor() {
    super(() => new MockWidthCacheFontVariantCanvas(), () => new MockWidthCacheFontVariantCanvas());
  }

  public setWidths(widths: { [key: string]: number }): void {
    for (const canvas of this.canvasElements) {
      canvas.widths = widths;
    }
  }

  public setDomWidths(widths: { [key: string]: number }): void {
    for (const element of this.domElements) {
      element.widths = widths;
    }
  }
}


function castf32(v: number): number {
  const buffer = new Float32Array(1);
  buffer[0] = v;
  return buffer[0];
}


describe('WidthCache', () => {
  let wc: TestWidthCache;
  beforeEach(() => {
    wc = new TestWidthCache();
    wc.setFont('monospace', 15, 'normal', 'bold');
  });
  describe('cache invalidation', () => {
    beforeEach(() => {
      wc.flat.fill(1.23);
      wc.holey?.set('a', 2.34);
    });
    it('can cache values', () => {
      assert.deepStrictEqual(wc.flat[0], castf32(1.23));
      assert.deepStrictEqual(wc.holey?.get('a'), 2.34);
      assert.deepStrictEqual(wc.holey?.size, 1);
    });
    it('clear resets cache entries', () => {
      wc.clear();
      assert.deepStrictEqual(wc.flat[0], castf32(WidthCacheSettings.FLAT_UNSET));
      assert.deepStrictEqual(wc.holey?.get('a'), undefined);
      assert.deepStrictEqual(wc.holey?.size, 0);
    });
    it('setFont with changed font name', () => {
      wc.setFont('Arial', 15, 'normal', 'bold');
      assert.deepStrictEqual(wc.flat[0], castf32(WidthCacheSettings.FLAT_UNSET));
      assert.deepStrictEqual(wc.holey?.get('a'), undefined);
      assert.deepStrictEqual(wc.holey?.size, 0);
    });
    it('setFont with changed font size', () => {
      wc.setFont('monospace', 14, 'normal', 'bold');
      assert.deepStrictEqual(wc.flat[0], castf32(WidthCacheSettings.FLAT_UNSET));
      assert.deepStrictEqual(wc.holey?.get('a'), undefined);
      assert.deepStrictEqual(wc.holey?.size, 0);
    });
    it('setFont with changed weight', () => {
      wc.setFont('monospace', 15, '100', 'bold');
      assert.deepStrictEqual(wc.flat[0], castf32(WidthCacheSettings.FLAT_UNSET));
      assert.deepStrictEqual(wc.holey?.get('a'), undefined);
      assert.deepStrictEqual(wc.holey?.size, 0);
    });
    it('setFont with changed weightBold', () => {
      wc.setFont('monospace', 15, 'normal', '900');
      assert.deepStrictEqual(wc.flat[0], castf32(WidthCacheSettings.FLAT_UNSET));
      assert.deepStrictEqual(wc.holey?.get('a'), undefined);
      assert.deepStrictEqual(wc.holey?.size, 0);
    });
    it('setFont with unchanged settings does not cache entries', () => {
      wc.setFont('monospace', 15, 'normal', 'bold');
      assert.deepStrictEqual(wc.flat[0], castf32(1.23));
      assert.deepStrictEqual(wc.holey?.get('a'), 2.34);
      assert.deepStrictEqual(wc.holey?.size, 1);
    });
  });
  describe('get', () => {
    it('store regular < WidthCacheSettings.FLAT_SIZE in flat', () => {
      for (let i = 0; i < WidthCacheSettings.FLAT_SIZE + 10; ++i) {
        const width = wc.get(String.fromCharCode(i), false, false);
        assert.deepStrictEqual(width, 5);
        if (i < WidthCacheSettings.FLAT_SIZE) {
          assert.deepStrictEqual(wc.flat[i], 5);
          assert.deepStrictEqual(wc.holey?.get(String.fromCharCode(i)), undefined);
        } else {
          assert.deepStrictEqual(wc.holey?.get(String.fromCharCode(i)), 5);
        }
      }
    });
    it('stores bold & italic in holey', () => {
      // bold
      let width = wc.get('b', true, false);
      assert.deepStrictEqual(width, 5);
      assert.deepStrictEqual(wc.holey?.get('bB'), 5);
      // italic
      width = wc.get('i', false, true);
      assert.deepStrictEqual(width, 5);
      assert.deepStrictEqual(wc.holey?.get('iI'), 5);
      // bold&italic
      width = wc.get('x', true, true);
      assert.deepStrictEqual(width, 5);
      assert.deepStrictEqual(wc.holey?.get('xBI'), 5);
    });
    it('can store any string', () => {
      // regular
      let width = wc.get('foo', false, false);
      assert.deepStrictEqual(width, 5);
      assert.deepStrictEqual(wc.holey?.get('foo'), 5);
      // bold&italic
      width = wc.get('bar&baz', true, true);
      assert.deepStrictEqual(width, 5);
      assert.deepStrictEqual(wc.holey?.get('bar&bazBI'), 5);
    });
  });
  describe('emoji', () => {
    const emoji = ['\u{1F7EB}', '\u{1F5A5}\uFE0F', '\u2328\uFE0F', '\u{1F1FA}\u{1F1F8}', '\u{1F3FD}', '1\uFE0F\u20E3', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'];

    it('takes emoji widths from the DOM, as canvas can differ from what rows draw', () => {
      for (const c of emoji) {
        wc.setWidths({ [c]: 15 });
        wc.setDomWidths({ [c]: 12 });
        assert.deepStrictEqual(wc.get(c, false, false), 12, c);
        assert.deepStrictEqual(wc.get(c, true, true), 12, c);
      }
    });
    it('keeps canvas measurement for other text', () => {
      for (const c of ['W', '1', '\u2500', '\u6C49', 'e\u0301']) {
        wc.setWidths({ [c]: 7 });
        wc.setDomWidths({ [c]: 99 });
        assert.deepStrictEqual(wc.get(c, false, false), 7, c);
      }
    });
    it('does not cache a zero width from an element without layout', () => {
      wc.setDomWidths({ '\u{1F7EB}': 0 });
      assert.deepStrictEqual(wc.get('\u{1F7EB}', false, false), 0);
      wc.setDomWidths({ '\u{1F7EB}': 12 });
      assert.deepStrictEqual(wc.get('\u{1F7EB}', false, false), 12);
    });
  });
});
