## @xterm/addon-indic-shaping

An addon for [xterm.js](https://github.com/xtermjs/xterm.js) that draws text in the Indic scripts (Devanagari,
Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam and Sinhala) as the browser draws it on a web
page: each phrase is drawn as one string, so its conjuncts, vowel signs and reordering are shaped by the font. Text
keeps the cells that `wcwidth` gives it, so applications need no change. A phrase that the font draws wider than its
cells is condensed to fit them.

### Install

```bash
npm install --save @xterm/addon-indic-shaping
```

### Usage

```ts
import { Terminal } from '@xterm/xterm';
import { IndicShapingAddon } from '@xterm/addon-indic-shaping';

const terminal = new Terminal();
terminal.loadAddon(new IndicShapingAddon());
```
