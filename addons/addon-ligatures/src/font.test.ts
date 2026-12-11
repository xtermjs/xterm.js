/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import * as fs from 'fs';
import * as path from 'path';
import { assert } from 'chai';
import load, { resetFontsCache } from './font';

describe('addon-ligatures - font', () => {
  const fontBytes = fs.readFileSync(path.join(__dirname, '../fonts/FiraCode-Regular.otf'));
  const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  function setGlobal(name: 'window' | 'navigator', value: unknown): void {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value
    });
  }

  function restoreGlobal(name: 'window' | 'navigator', descriptor: PropertyDescriptor | undefined): void {
    if (descriptor) {
      Object.defineProperty(globalThis, name, descriptor);
    } else {
      delete (globalThis as Record<string, unknown>)[name];
    }
  }

  function createFiraCodeMetadata(): { family: string, fullName: string, postscriptName: string, blob: () => Promise<Blob> } {
    return {
      family: 'Fira Code',
      fullName: 'Fira Code Regular',
      postscriptName: 'FiraCode-Regular',
      blob: async () => new Blob([fontBytes])
    };
  }

  beforeEach(() => {
    resetFontsCache();
  });

  afterEach(() => {
    resetFontsCache();
    restoreGlobal('window', originalWindowDescriptor);
    restoreGlobal('navigator', originalNavigatorDescriptor);
  });

  it('prefers window.queryLocalFonts when navigator.fonts exists without query()', async () => {
    let queryLocalFontsCalled = false;
    setGlobal('navigator', {
      fonts: {},
      permissions: {}
    });
    setGlobal('window', {
      queryLocalFonts: async () => {
        queryLocalFontsCalled = true;
        return [createFiraCodeMetadata()];
      }
    });

    const font = await load('Fira Code, monospace', 1000);
    assert.isTrue(queryLocalFontsCalled);
    assert.ok(font);
    assert.deepEqual(font!.findLigatureRanges('a => b'), [[2, 4]]);
  });

  it('prefers window.queryLocalFonts even when navigator.fonts.query() is also present', async () => {
    let queryLocalFontsCalled = false;
    let legacyQueryCalled = false;
    setGlobal('navigator', {
      fonts: {
        query: async () => {
          legacyQueryCalled = true;
          return [createFiraCodeMetadata()];
        }
      },
      permissions: {}
    });
    setGlobal('window', {
      queryLocalFonts: async () => {
        queryLocalFontsCalled = true;
        return [createFiraCodeMetadata()];
      }
    });

    const font = await load('Fira Code, monospace', 1000);
    assert.isTrue(queryLocalFontsCalled);
    assert.isFalse(legacyQueryCalled);
    assert.ok(font);
  });

  it('falls back to navigator.fonts.query() when window.queryLocalFonts is absent', async () => {
    let legacyQueryCalled = false;
    setGlobal('window', {});
    setGlobal('navigator', {
      fonts: {
        query: async () => {
          legacyQueryCalled = true;
          return [createFiraCodeMetadata()];
        }
      },
      permissions: {
        request: async () => ({ state: 'granted' })
      }
    });

    const font = await load('Fira Code, monospace', 1000);
    assert.isTrue(legacyQueryCalled);
    assert.ok(font);
    assert.deepEqual(font!.findLigatureRanges('a => b'), [[2, 4]]);
  });

  it('returns undefined without calling navigator.fonts.query when it is not a function', async () => {
    setGlobal('window', {});
    setGlobal('navigator', {
      fonts: {},
      permissions: {}
    });

    const font = await load('Fira Code, monospace', 1000);
    assert.isUndefined(font);
  });
});
