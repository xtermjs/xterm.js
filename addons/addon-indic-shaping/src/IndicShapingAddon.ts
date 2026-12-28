/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import type { Terminal, ITerminalAddon } from '@xterm/xterm';
import type { IndicShapingAddon as IIndicShapingApi } from '@xterm/addon-indic-shaping';
import { findIndicPhraseRanges } from './IndicPhraseRanges';

export class IndicShapingAddon implements ITerminalAddon, IIndicShapingApi {
  private _terminal: Terminal | undefined;
  private _joinerId: number | undefined;

  public activate(terminal: Terminal): void {
    this._terminal = terminal;
    this._joinerId = terminal.registerCharacterJoiner(findIndicPhraseRanges);
  }

  public dispose(): void {
    if (this._terminal && this._joinerId !== undefined) {
      this._terminal.deregisterCharacterJoiner(this._joinerId);
    }
    this._terminal = undefined;
    this._joinerId = undefined;
  }
}
