# Scrollback paging demo

Run these commands from the xterm.js checkout.

```sh
npm run setup-full
npm run esbuild-demo-client
npm start
```

Open [Scrollback paging](http://127.0.0.1:3000/scrollback) or follow the link in
the main demo banner. The page generates its own output in the browser.

The scrollbar represents about 24,000 rows, with 48 history rows loaded at
startup. Scroll to load adjacent pages of up to 48 rows. At the 144-row
resident limit, each page replaces rows at the opposite edge. Loading a page
keeps the visible row and the scrollbar at the same place in the full range.

Drag the thumb or click the track to seek to an unloaded row. While you drag,
the thumb follows the pointer and the current page stays visible. Release the
thumb to load the chosen page. Drag to the bottom to return to live output.

Enable **Generate live output**, scroll back to an older row, and pause.
The latest output row in the status line keeps advancing while you read.
The provider simulates a 180 ms delay and generates rows by ID. This shows
the limits and viewport behavior without requiring a separate terminal service.

[Example source](client/scrollback.ts)

## Connect a history provider

1. Open the terminal with a bounded `scrollback` capacity. Seed the live
   screen and a recent page from the same output position. Give each
   physical row an ordinal at the current terminal width.
2. Register an `IScrollbackViewport` with `setScrollbackViewport`. Its
   `getRange` returns the total retained row count, including the live screen,
   and the index of resident row zero relative to the oldest retained row.
   For example, if the retained rows are 1 through 24,000 and resident row
   zero is row 23,929, return `{ rows: 24000, offset: 23928 }`. The total
   sets the thumb size. The offset and the local viewport position set its
   position.
3. Handle `requestPage` by reading rows at the requested edge. Return rendered
   cells with widths, styles, and wrap flags in oldest-first order. Use a
   row-zero marker when inserting into connected history. After separating
   a fully historical viewport with `setScrollbackWindowActive(true)`,
   use `editScrollback` to insert on one edge and discard excess rows from
   the opposite edge. xterm.js applies the change at a parser boundary and
   keeps coordinates for retained rows aligned.
4. Handle `seek` by converting the zero-based target to a row ordinal.
   Read a bounded page that starts at a logical line boundary and covers
   a full viewport from the target. Pass the page and its local viewport
   index to `replaceScrollback`. To return directly to live output, pass an
   empty page and index zero while detached. Return a promise that settles
   after the page is applied or the read ends so the thumb can stay at the
   target during the read. Use the seek's abort signal for both the read and
   the buffer edit so a newer gesture can cancel them.
5. Publish a new resident offset only after an edit returns `inserted`.
   Advance the total row count as live output is parsed, and call
   `setScrollbackViewport` again when either value changes. Use
   `normalScrollbackRowsAdded` to check the server's row count when output
   can wrap or scroll by a variable number of rows.

Keep the read bounded by the terminal's row capacity and the API's cell
and text limits. Cancel superseded reads and discard responses for an old
width or history generation. xterm.js handles native scrolling and buffer
edits. The provider supplies the retained range and pages, and decides how
to fetch, cache, and cancel them.

The demo implements its provider in the browser with generated rows. In an
application, the same code can live in a browser module or addon with an
injected page reader. A server can supply the retained range and page data
from disk or another archive.

## Edge cases

| Case | Expected behavior |
| --- | --- |
| An adjacent page arrives while you scroll | The loaded window changes size or moves, and the same logical row stays visible. Selection and markers on retained rows move with their text. |
| The pointer moves quickly and releases beyond its last move event | The thumb previews the target during the drag. The release position selects one page and the current text stays visible while it loads. |
| You drag again during a slow seek and land on already loaded rows | The older seek is canceled, even though the new position needs no page. Apply the abort signal to the read and the queued buffer edit. |
| You drag diagonally outside the track | A history drag keeps its target on Windows. The window can still receive the release after the thumb loses pointer capture. If only re-entry reveals the release, use the last position seen with the button held. |
| You drag the thumb on a touch screen | The scrollbar owns the gesture so the browser does not turn it into page panning and cancel the drag. |
| The width or active buffer changes while a page is pending | Cancel the seek. Buffer edits check that the width, buffer and anchor still match when they reach the write queue. |
| You clear normal history while the alternate screen is active | The clear runs in write order and preserves both live screens and any incomplete parser sequence. |

[Browser regressions](../test/playwright/Scrollback.test.ts) ·
[Buffer and parser regressions](../src/browser/Terminal.test.ts)
