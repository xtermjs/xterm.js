/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { Terminal, type IScrollbackRow, type IScrollbackViewport } from '@xterm/xterm';

type Direction = 'older' | 'newer';
type SeekTarget = number | 'live';

const enum Demo {
  COLS = 76,
  ROWS = 24,
  RECENT_ROWS = 48,
  PAGE_ROWS = 48,
  SCROLLBACK = 144,
  PREFETCH_ROWS = 48,
  FIRST_ROW = 1,
  INITIAL_OUTPUT_ROW = 24000,
  READ_DELAY = 180,
  OUTPUT_INTERVAL = 250
}

const output = document.querySelector<HTMLElement>('#terminal')!;
const live = document.querySelector<HTMLInputElement>('#live')!;
const readStatus = document.querySelector<HTMLElement>('#status')!;
const bufferStatus = document.querySelector<HTMLElement>('#buffer')!;

const terminal = new Terminal({
  cols: Demo.COLS,
  rows: Demo.ROWS,
  scrollback: Demo.SCROLLBACK,
  smoothScrollDuration: 0,
  theme: { background: '#161716', foreground: '#f8f8f8' }
});
const lifetime = new AbortController();
let nextOutputRow: number = Demo.INITIAL_OUTPUT_ROW;
let lastParsedRow: number = Demo.INITIAL_OUTPUT_ROW;
let firstArchivedRow: number | undefined;
let activeRead: AbortController | undefined;
let pendingSeek: { target: SeekTarget, signal: AbortSignal, resolve: () => void } | undefined;
let viewportY = 0;
const historyViewport: IScrollbackViewport = {
  getRange: () => ({
    rows: lastParsedRow - Demo.FIRST_ROW + 1,
    offset: firstResidentRow() - Demo.FIRST_ROW
  }),
  requestPage: navigate,
  seek: queueSeek
};

function label(row: number): string {
  return `HISTORY_${String(row).padStart(6, '0')}`;
}

// Live writes use ANSI. The provider returns display cells with the same styles and widths.
function outputRow(row: number): string {
  return `\x1b[1;38;5;81m${label(row)}\x1b[0m  build output  \x1b[38;2;240;145;70m中\x1b[0m e\u0301`;
}

function historyRow(row: number): IScrollbackRow {
  return {
    cells: [
      ...Array.from(label(row), text => ({ text, width: 1 as const, foreground: { kind: 'palette' as const, value: 81 }, bold: true })),
      ...Array.from('  build output  ', text => ({ text, width: 1 as const })),
      { text: '中', width: 2, foreground: { kind: 'rgb', value: 0xf09146 } },
      { text: ' ', width: 1 },
      { text: 'e\u0301', width: 1 }
    ]
  };
}

// Each generated row is a complete logical line, so an ID maps directly to a physical row.
async function readRows(first: number, count: number, signal: AbortSignal): Promise<IScrollbackRow[]> {
  await new Promise<void>(resolve => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, Demo.READ_DELAY);
    function cancel(): void {
      window.clearTimeout(timer);
      resolve();
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
  return signal.aborted ? [] : Array.from({ length: count }, (_, index) => historyRow(first + index));
}

function liveStart(): number {
  return lastParsedRow - terminal.rows + 1;
}

function firstResidentRow(): number {
  return firstArchivedRow ?? liveStart() - terminal.buffer.normal.baseY;
}

function updateStatus(): void {
  const buffer = terminal.buffer.normal;
  const mode = firstArchivedRow === undefined ? 'Live buffer' : 'Reading history';
  const retainedRows = liveStart() - Demo.FIRST_ROW;
  bufferStatus.textContent = `${mode} · ${retainedRows} retained history rows · ${buffer.baseY}/${Demo.SCROLLBACK} loaded · First visible row ${firstResidentRow() + buffer.viewportY} · Latest output row ${lastParsedRow}`;
}

function refreshViewport(): void {
  viewportY = terminal.buffer.normal.viewportY;
  terminal.setScrollbackViewport(historyViewport);
  updateStatus();
}

function finishRead(): void {
  activeRead = undefined;
  if (!lifetime.signal.aborted) {
    refreshViewport();
    startSeek();
  }
}

function queueSeek(row: number, signal: AbortSignal): Promise<void> {
  const target = Demo.FIRST_ROW + row;
  return new Promise(resolve => {
    pendingSeek?.resolve();
    pendingSeek = { target: target + terminal.rows > liveStart() ? 'live' : target, signal, resolve };
    if (activeRead) {
      activeRead.abort();
    } else {
      startSeek();
    }
  });
}

function startSeek(): void {
  const seek = pendingSeek;
  pendingSeek = undefined;
  if (seek?.signal.aborted) {
    seek.resolve();
  } else if (seek) {
    void seekTo(seek.target, seek.signal).then(seek.resolve, seek.resolve);
  }
}

async function seekTo(target: SeekTarget, seekSignal: AbortSignal): Promise<void> {
  const read = new AbortController();
  activeRead = read;
  const { signal } = read;
  const cancel = (): void => read.abort();
  seekSignal.addEventListener('abort', cancel, { once: true });
  const columns = terminal.cols;
  try {
    if (target === 'live') {
      if (firstArchivedRow === undefined) {
        terminal.scrollToBottom();
      } else if (await terminal.replaceScrollback([], { columns, viewport: 0, signal }) === 'inserted') {
        firstArchivedRow = undefined;
      }
      readStatus.textContent = '';
      return;
    }

    const end = liveStart();
    const top = Math.min(target, end - terminal.rows);
    const first = Math.max(Demo.FIRST_ROW, Math.min(top - Math.floor((Demo.PAGE_ROWS - terminal.rows) / 2), end - Demo.PAGE_ROWS));
    readStatus.textContent = 'Loading the requested history…';
    const rows = await readRows(first, Demo.PAGE_ROWS, signal);
    if (signal.aborted) {
      return;
    }
    const result = await terminal.replaceScrollback(rows, { columns, viewport: top - first, signal });
    if (result === 'inserted') {
      firstArchivedRow = first;
    }
    if (!signal.aborted) {
      readStatus.textContent = result === 'inserted' ? '' : 'Could not show that row. Try again.';
    }
  } catch {
    if (!signal.aborted) {
      readStatus.textContent = 'Could not load the requested history. Try again.';
    }
  } finally {
    seekSignal.removeEventListener('abort', cancel);
    if (signal.aborted && !lifetime.signal.aborted) {
      readStatus.textContent = '';
    }
    finishRead();
  }
}

// Rejoin when the loaded archive ends at the first row of the live screen.
// Until then, newer pages fill the missing rows between the two ranges.
function rejoin(): void {
  if (terminal.setScrollbackWindowActive(false)) {
    firstArchivedRow = undefined;
  }
}

async function requestPage(direction: Direction): Promise<void> {
  const buffer = terminal.buffer.normal;
  const columns = terminal.cols;
  const detached = firstArchivedRow !== undefined;
  const first = firstResidentRow();
  const end = first + buffer.baseY;
  const older = direction === 'older';
  const count = Math.min(Demo.PAGE_ROWS, older ? first - Demo.FIRST_ROW : liveStart() - end);
  if (!older && !detached) {
    return;
  }
  if (count <= 0) {
    if (older) {
      readStatus.textContent = 'First history row reached.';
    } else {
      rejoin();
      readStatus.textContent = '';
      refreshViewport();
    }
    return;
  }

  // With a live buffer, use a row-zero marker to detect trim during the provider read.
  const head = detached ? undefined : terminal.registerMarker(-buffer.baseY - buffer.cursorY);
  const pageStart = older ? first - count : end;
  activeRead = new AbortController();
  const { signal } = activeRead;
  readStatus.textContent = older ? 'Loading earlier rows…' : 'Loading newer rows…';
  try {
    const rows = await readRows(pageStart, count, signal);
    if (signal.aborted) {
      return;
    }
    if (head?.isDisposed || firstResidentRow() !== first) {
      readStatus.textContent = 'Scroll again to retry the page.';
      return;
    }

    // A full reading window discards rows from the opposite edge. Core checks
    // that the visible rows still fit in the retained range after pending writes.
    const discard = detached ? Math.max(0, buffer.baseY + rows.length - Demo.SCROLLBACK) : 0;
    const result = await terminal.editScrollback(rows, { columns, direction, discard, head, signal });
    if (result === 'inserted' && detached) {
      firstArchivedRow = older ? pageStart : first + discard;
      if (!older && end + count === liveStart()) {
        rejoin();
      }
    }
    if (!signal.aborted) {
      readStatus.textContent = result === 'inserted' ? '' : 'Scroll again to retry the page.';
    }
  } catch {
    readStatus.textContent = 'Could not load the page. Scroll again to retry.';
  } finally {
    head?.dispose();
    finishRead();
  }
}

function navigate(direction: Direction): void {
  if (activeRead) {
    return;
  }
  const buffer = terminal.buffer.normal;
  if (direction === 'older' && firstArchivedRow === undefined &&
      buffer.viewportY + terminal.rows <= buffer.baseY) {
    const first = liveStart() - buffer.baseY;
    if (terminal.setScrollbackWindowActive(true)) {
      firstArchivedRow = first;
      refreshViewport();
    }
  }

  const nearBoundary = direction === 'older'
    ? buffer.viewportY <= Demo.PREFETCH_ROWS
    : firstArchivedRow !== undefined &&
      buffer.baseY - terminal.rows - buffer.viewportY <= Demo.PREFETCH_ROWS;
  if (nearBoundary) {
    void requestPage(direction);
  }
}

terminal.open(output);
const firstRecent = Demo.INITIAL_OUTPUT_ROW - Demo.RECENT_ROWS - Demo.ROWS + 1;
const seed = Array.from({ length: Demo.RECENT_ROWS + Demo.ROWS }, (_, index) => outputRow(firstRecent + index));
terminal.write(seed.join('\r\n'), () => {
  refreshViewport();
  terminal.onScroll(position => {
    const previous = viewportY;
    viewportY = position;
    updateStatus();
    // At capacity, live writes trim the oldest row and can move the viewport
    // index backward. Only treat position changes outside a live write as navigation.
    if (position !== previous && lastParsedRow === nextOutputRow) {
      navigate(position < previous ? 'older' : 'newer');
    }
  });

  live.disabled = false;
  readStatus.textContent = '';
});

const interval = window.setInterval(() => {
  if (live.checked) {
    const row = ++nextOutputRow;
    terminal.write(`\r\n${outputRow(row)}`, () => {
      lastParsedRow = row;
      refreshViewport();
    });
  }
}, Demo.OUTPUT_INTERVAL);

window.addEventListener('pagehide', event => {
  if (!event.persisted) {
    lifetime.abort();
    activeRead?.abort();
    pendingSeek?.resolve();
    window.clearInterval(interval);
    terminal.dispose();
  }
});
