/**
 * Copyright (c) 2020 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { assert } from 'chai';
import { OptionsService, DEFAULT_OPTIONS } from './OptionsService';
import { IDisposable } from '../Types';

describe('OptionsService', () => {
  describe('constructor', () => {
    const originalError = console.error;
    beforeEach(() => {
      console.error = () => { };
    });
    afterEach(() => {
      console.error = originalError;
    });
    it('uses default value if invalid constructor option values passed for cols/rows', () => {
      const optionsService = new OptionsService({ cols: undefined, rows: undefined });
      assert.equal(optionsService.options.rows, DEFAULT_OPTIONS.rows);
      assert.equal(optionsService.options.cols, DEFAULT_OPTIONS.cols);
    });
    it('uses values from constructor option values if correctly passed', () => {
      const optionsService = new OptionsService({ cols: 80, rows: 25 });
      assert.equal(optionsService.options.rows, 25);
      assert.equal(optionsService.options.cols, 80);
    });
    it('uses default value if invalid constructor option value passed', () => {
      assert.equal(new OptionsService({ tabStopWidth: 0 }).options.tabStopWidth, DEFAULT_OPTIONS.tabStopWidth);
    });
    it('uses lineHeight from constructor when it is a valid multiplier or pixel string', () => {
      assert.strictEqual(new OptionsService({ lineHeight: 1.5 }).options.lineHeight, 1.5);
      assert.strictEqual(new OptionsService({ lineHeight: '20px' }).options.lineHeight, '20px');
    });
    it('uses default lineHeight if an invalid constructor value is passed', () => {
      for (const lineHeight of [0.5, NaN, undefined, '20', '0px', 'px'] as any[]) {
        assert.strictEqual(new OptionsService({ lineHeight }).options.lineHeight, DEFAULT_OPTIONS.lineHeight, `lineHeight: ${lineHeight}`);
      }
    });
    it('object.keys return the correct number of options', () => {
      const optionsService = new OptionsService({ cols: 80, rows: 25 });
      assert.notEqual(Object.keys(optionsService.options).length, 0);
    });
  });
  describe('setOption', () => {
    let service: OptionsService;
    beforeEach(() => {
      service = new OptionsService({});
    });
    it('applies valid fontWeight option values', () => {
      service.options.fontWeight = 'bold';
      assert.equal(service.options.fontWeight, 'bold', '"bold" keyword value should be applied');

      service.options.fontWeight = 'normal';
      assert.equal(service.options.fontWeight, 'normal', '"normal" keyword value should be applied');

      service.options.fontWeight = '600';
      assert.equal(service.options.fontWeight, '600', 'String numeric values should be applied');

      service.options.fontWeight = 350;
      assert.equal(service.options.fontWeight, 350, 'Values between 1 and 1000 should be applied as is');

      service.options.fontWeight = 1;
      assert.equal(service.options.fontWeight, 1, 'Range should include minimum value: 1');

      service.options.fontWeight = 1000;
      assert.equal(service.options.fontWeight, 1000, 'Range should include maximum value: 1000');
    });
    it('normalizes invalid fontWeight option values', () => {
      service.options.fontWeight = 350;
      assert.doesNotThrow(() => service.options.fontWeight = 10000, 'fontWeight should be normalized instead of throwing');
      assert.equal(service.options.fontWeight, DEFAULT_OPTIONS.fontWeight, 'Values greater than 1000 should be reset to default');

      service.options.fontWeight = 350;
      service.options.fontWeight = -10;
      assert.equal(service.options.fontWeight, DEFAULT_OPTIONS.fontWeight, 'Values less than 1 should be reset to default');

      service.options.fontWeight = 350;
      service.options.fontWeight = 'bold700' as any;
      assert.equal(service.options.fontWeight, DEFAULT_OPTIONS.fontWeight, 'Wrong string literals should be reset to default');
    });
    it('applies numeric lineHeight multipliers', () => {
      for (const lineHeight of [1, 1.2, 2, 10]) {
        service.options.lineHeight = lineHeight;
        assert.strictEqual(service.options.lineHeight, lineHeight);
      }
    });
    it('applies lineHeight pixel strings', () => {
      for (const lineHeight of ['1px', '20px', '20.5px', '100px'] as const) {
        service.options.lineHeight = lineHeight;
        assert.strictEqual(service.options.lineHeight, lineHeight);
      }
    });
    it('throws on numeric lineHeight values that are not finite or less than 1', () => {
      for (const lineHeight of [0, 0.99, -1, NaN, Infinity, -Infinity]) {
        assert.throws(() => service.options.lineHeight = lineHeight, /lineHeight must be/, `lineHeight: ${lineHeight}`);
      }
    });
    it('throws on lineHeight strings that are not a pixel value of at least 1', () => {
      for (const lineHeight of ['', 'px', '20', '1.5', '0px', '0.5px', '-20px', '20 px', ' 20px', '20px ', '20PX', '20em', '20%', '1e2px', '.5px', '20.px', 'NaNpx', 'Infinitypx', 'abc']) {
        assert.throws(() => service.options.lineHeight = lineHeight as any, /lineHeight must be/, `lineHeight: "${lineHeight}"`);
      }
    });
    it('throws on lineHeight values that are not a number or string', () => {
      for (const lineHeight of [undefined, null, true, {}, [], ['20px']]) {
        assert.throws(() => service.options.lineHeight = lineHeight as any, /lineHeight must be/, `lineHeight: ${JSON.stringify(lineHeight)}`);
      }
    });
    it('keeps the previous lineHeight when an invalid value is rejected', () => {
      service.options.lineHeight = '20px';
      assert.throws(() => service.options.lineHeight = '20em' as any);
      assert.strictEqual(service.options.lineHeight, '20px');
    });
    it('fires onOptionChange when lineHeight switches between a multiplier and a pixel string', () => {
      const values: unknown[] = [];
      service.onSpecificOptionChange('lineHeight', e => values.push(e));
      service.options.lineHeight = '20px';
      service.options.lineHeight = '20px';
      service.options.lineHeight = 1.5;
      assert.deepStrictEqual(values, ['20px', 1.5]);
    });
  });
  describe('onOptionChange', () => {
    let service: OptionsService;
    beforeEach(() => {
      service = new OptionsService({});
    });
    it('should fire on any option change', async () => {
      let disposable: IDisposable;
      await new Promise<void>(r => {
        disposable = service.onOptionChange(e => {
          assert.strictEqual(e, 'cursorWidth');
          r();
        });
        service.options.cursorWidth = 10;
      });
      disposable!.dispose();
      await new Promise<void>(r => {
        service.onOptionChange(e => {
          assert.strictEqual(e, 'scrollback');
          r();
        });
        service.options.scrollback = 20;
      });
    });
  });
  describe('onSpecificOptionChange', () => {
    let service: OptionsService;
    beforeEach(() => {
      service = new OptionsService({});
    });
    it('should fire only on a specific option change', async () => {
      await new Promise<void>(r => {
        service.onSpecificOptionChange('scrollback', e => {
          assert.strictEqual(e, 20);
          r();
        });
        service.options.cursorWidth = 10;
        service.options.scrollback = 20;
      });
    });
  });
  describe('onSpecificOptionChange', () => {
    let service: OptionsService;
    beforeEach(() => {
      service = new OptionsService({});
    });
    it('should fire only on a specific option change', async () => {
      await new Promise<void>(r => {
        service.onSpecificOptionChange('scrollback', e => {
          assert.strictEqual(e, 20);
          r();
        });
        service.options.cursorWidth = 10;
        service.options.scrollback = 20;
      });
    });
  });
  describe('onMultipleOptionChange', () => {
    let service: OptionsService;
    beforeEach(() => {
      service = new OptionsService({});
    });
    it('should fire only for specific options', async () => {
      await new Promise<void>(r => {
        let called = false;
        service.onMultipleOptionChange(['scrollback'], () => {
          called = true;
        });
        service.options.cursorWidth = 10;
        assert.notOk(called);
        service.options.scrollback = 20;
        assert.ok(called);
        r();
      });
    });
  });
});
