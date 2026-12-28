/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { Terminal, ITerminalAddon } from '@xterm/xterm';

declare module '@xterm/addon-indic-shaping' {
  /**
   * An xterm.js addon that draws each phrase of an Indic script (Devanagari, Bengali, Gurmukhi,
   * Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam and Sinhala) as one string, so the browser
   * shapes its syllables, conjuncts and vowel signs. Cell widths do not change. It works with the
   * WebGL and DOM renderers.
   */
  export class IndicShapingAddon implements ITerminalAddon {
    constructor();
    public activate(terminal: Terminal): void;
    public dispose(): void;
  }
}
