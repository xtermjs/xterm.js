## @xterm/addon-fit

An addon for [xterm.js](https://github.com/xtermjs/xterm.js) that enables fitting the terminal's dimensions to a containing element. This addon requires xterm.js v4+.

### Install

```bash
npm install --save @xterm/addon-fit
```

### Usage

```ts
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

const terminal = new Terminal();
const fitAddon = new FitAddon();
terminal.loadAddon(fitAddon);
terminal.open(containerElement);
fitAddon.fit();
```

See the full [API](https://github.com/xtermjs/xterm.js/blob/master/addons/addon-fit/typings/addon-fit.d.ts) for more advanced usage.

### Fitting a terminal in a flex row

The terminal's current width can prevent its pane from shrinking. Repeated calls to `fit()` can then reduce the column count even when only the height changes (see [#3584](https://github.com/xtermjs/xterm.js/issues/3584)).

For a single-line flex row with a definite width, set `min-width: 0` on the pane if it should shrink. Here, `.terminal-pane` is the row's direct child passed to `terminal.open(containerElement)`.

```css
.terminal-pane {
  min-width: 0;
}
```

In a wrapping row, this can change which items fit on a line.

This example does not cover flex columns with `align-items: flex-start` or content-sized layouts such as `inline-block`, floats, auto-width positioned elements, or auto-width grids.
