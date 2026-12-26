/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { assert } from 'chai';
import { ImageRenderer } from './ImageRenderer';
import type { ITerminalExt } from './Types';

class FakeRenderService {
  public calls: { thisArg: unknown, renderer: unknown }[] = [];
  public refreshRows(): void {}
  public setRenderer(renderer: unknown): void {
    this.calls.push({ thisArg: this, renderer });
  }
}

function createFakeTerminal(renderService: FakeRenderService): ITerminalExt {
  return {
    rows: 24,
    _core: {
      open: () => {},
      screenElement: {},
      _renderService: renderService,
      optionsService: {
        // eslint-disable-next-line @typescript-eslint/naming-convention
        onOptionChange: () => ({ dispose: () => {} })
      }
    }
  } as unknown as ITerminalExt;
}

describe('ImageRenderer', () => {
  it('restores prototype setRenderer without wrapping it in bound closures on repeated dispose', () => {
    const renderService = new FakeRenderService();
    const originalSetRenderer = FakeRenderService.prototype.setRenderer;
    const terminal = createFakeTerminal(renderService);

    for (let i = 0; i < 5; i++) {
      const renderer = new ImageRenderer(terminal);
      assert.notStrictEqual(renderService.setRenderer, originalSetRenderer);
      renderer.dispose();
      assert.strictEqual(Object.prototype.hasOwnProperty.call(renderService, 'setRenderer'), false);
      assert.strictEqual(renderService.setRenderer, originalSetRenderer);
    }
  });

  it('restores own-property setRenderer and preserves this binding when patched', () => {
    const renderService = new FakeRenderService();
    const calls: { thisArg: unknown, renderer: unknown }[] = [];
    const ownSetRenderer = function(this: unknown, renderer: unknown): void {
      calls.push({ thisArg: this, renderer });
    };
    renderService.setRenderer = ownSetRenderer;
    const terminal = createFakeTerminal(renderService);

    const renderer = new ImageRenderer(terminal);
    const fakeRenderer = { id: 'webgl' };
    renderService.setRenderer(fakeRenderer);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].thisArg, renderService);
    assert.strictEqual(calls[0].renderer, fakeRenderer);

    renderer.dispose();
    assert.strictEqual(Object.prototype.hasOwnProperty.call(renderService, 'setRenderer'), true);
    assert.strictEqual(renderService.setRenderer, ownSetRenderer);
  });
});
