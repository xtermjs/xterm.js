/**
 * Copyright (c) 2019 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { ICoreService } from './Services';
import { CoreService } from './CoreService';
import { MockBufferService, MockLogService, MockOptionsService } from '../TestUtils.test';
import { assert } from 'chai';

describe('CoreService', () => {
  let coreService: ICoreService;

  beforeEach(() => {
    coreService = new CoreService(
      new MockBufferService(80, 30),
      new MockLogService(),
      new MockOptionsService());
  });

  describe('isCursorInitialized', () => {
    it('should be false by default', () => {
      assert.equal(coreService.isCursorInitialized, false);
    });
    it('should be true when showCursorImmediately is true', () => {
      const coreServiceWithOption = new CoreService(
        new MockBufferService(80, 30),
        new MockLogService(),
        new MockOptionsService({ showCursorImmediately: true }));
      assert.equal(coreServiceWithOption.isCursorInitialized, true);
    });
  });

  describe('alternateScroll', () => {
    it('restores the configured mode on reset', () => {
      const service = new CoreService(
        new MockBufferService(80, 30),
        new MockLogService(),
        new MockOptionsService({ alternateScroll: false }));
      assert.isFalse(service.decPrivateModes.alternateScroll);
      service.decPrivateModes.alternateScroll = true;
      service.reset();
      assert.isFalse(service.decPrivateModes.alternateScroll);
    });
  });

  describe('reset', () => {
    it('should not affect isCursorInitialized', () => {
      coreService.isCursorInitialized = true;
      coreService.reset();
      assert.equal(coreService.isCursorInitialized, true);
      coreService.isCursorInitialized = false;
      coreService.reset();
      assert.equal(coreService.isCursorInitialized, false);
    });
  });
});
