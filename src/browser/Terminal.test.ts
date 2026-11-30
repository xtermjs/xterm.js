/**
 * Copyright (c) 2016 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { MockCompositionHelper, MockRenderer, MockViewport, TestTerminal } from './TestUtils.test';
import type { IBrowser, ITerminal } from './Types';
import { Terminal } from './public/Terminal';
import type { IScrollbackRow } from '@xterm/xterm';
import { assert } from 'chai';
import { DEFAULT_ATTR_DATA } from '../common/buffer/BufferLine';
import { CellData } from '../common/buffer/CellData';
import { MockUnicodeService, createCellData } from '../common/TestUtils.test';
import { IMarker } from '../common/buffer/Types';

const INIT_COLS = 80;
const INIT_ROWS = 24;

// grab wcwidth from mock unicode service (hardcoded to V6)
const wcwidth = (new MockUnicodeService()).wcwidth;

describe('Terminal', () => {
  let term: TestTerminal;
  const termOptions = {
    cols: INIT_COLS,
    rows: INIT_ROWS
  };

  beforeEach(() => {
    term = new TestTerminal(termOptions);
    term.refresh = () => { };
    (term as any).renderer = new MockRenderer();
    (term as any).viewport = new MockViewport();
    (term as any)._compositionHelper = new MockCompositionHelper();
    (term as any).element = {
      classList: {
        toggle: () => { },
        remove: () => { }
      }
    };
  });

  it('should not mutate the options parameter', () => {
    term.options.cols = 1000;

    assert.deepEqual(termOptions, {
      cols: INIT_COLS,
      rows: INIT_ROWS
    });
  });

  describe('events', () => {
    it('should fire the onData evnet', (done) => {
      term.onData(() => done());
      term.coreService.triggerDataEvent('fake');
    });
    it('should fire the onCursorMove event', () => {
      return new Promise<void>(async r => {
        term.onCursorMove(() => r());
        await term.writeP('foo');
      });
    });
    it('should fire the onLineFeed event', () => {
      return new Promise<void>(async r => {
        term.onLineFeed(() => r());
        await term.writeP('\n');
      });
    });
    it('should fire a scroll event when scrollback is created', () => {
      return new Promise<void>(async r => {
        term.onScroll(() => r());
        await term.writeP('\n'.repeat(INIT_ROWS));
      });
    });
    it('should fire a scroll event when scrollback is cleared', () => {
      return new Promise<void>(async r => {
        await term.writeP('\n'.repeat(INIT_ROWS));
        term.onScroll(() => r());
        term.clear();
      });
    });
    it('should fire a key event after a keypress DOM event', (done) => {
      term.onKey(e => {
        assert.equal(typeof e.key, 'string');
        assert.equal(e.domEvent instanceof Object, true);
        done();
      });
      const evKeyPress = {
        preventDefault: () => { },
        stopPropagation: () => { },
        type: 'keypress',
        keyCode: 13
      } as KeyboardEvent;
      term.keyPress(evKeyPress);
    });
    it('should fire a key event after a keydown DOM event', (done) => {
      term.onKey(e => {
        assert.equal(typeof e.key, 'string');
        assert.equal(e.domEvent instanceof Object, true);
        done();
      });
      (term as any).textarea = { value: '' };
      const evKeyDown = {
        preventDefault: () => { },
        stopPropagation: () => { },
        type: 'keydown',
        keyCode: 13
      } as KeyboardEvent;
      term.keyDown(evKeyDown);
    });
    it('should fire the onResize event', (done) => {
      term.onResize(e => {
        assert.equal(typeof e.cols, 'number');
        assert.equal(typeof e.rows, 'number');
        done();
      });
      term.resize(1, 1);
    });
    it('should fire the onScroll event', (done) => {
      term.onScroll(e => {
        assert.equal(typeof e, 'number');
        done();
      });
      term.scroll(DEFAULT_ATTR_DATA.clone());
    });
    it('should fire the onTitleChange event', (done) => {
      term.onTitleChange(e => {
        assert.equal(e, 'title');
        done();
      });
      term.write('\x1b]2;title\x07');
    });
    it('should fire the onBell event', (done) => {
      term.onBell(e => {
        done();
      });
      term.write('\x07');
    });
  });

  describe('_keyDownSeen gate (IME insertText ordering)', () => {
    const modifiers = [
      { keyCode: 16, key: 'Shift' },
      { keyCode: 17, key: 'Control' },
      { keyCode: 18, key: 'Alt' },
      { keyCode: 91, key: 'Meta' }
    ];

    beforeEach(() => {
      term.clearSelection = () => { };
      (term as any).textarea = { value: '' };
    });
    it('should not arm the gate on a modifier-only keydown, keeping the first IME insertText deliverable', () => {
      // macOS IMEs deliver insertText before the character keydown while a modifier is held (#5887,
      // #6144): if the modifier's keydown arms the gate, the first press is dropped.
      for (const modifier of modifiers) {
        term.keyDown({ preventDefault: () => { }, stopPropagation: () => { }, type: 'keydown', keyCode: modifier.keyCode, key: modifier.key } as KeyboardEvent);
        assert.equal(term.inputEvent({ data: '？', inputType: 'insertText', composed: true } as InputEvent), true, modifier.key);
      }
    });
    it('should still arm the gate on a character keydown so regular insertText stays deduped', () => {
      term.keyDown({ preventDefault: () => { }, stopPropagation: () => { }, type: 'keydown', keyCode: 65, key: 'a' } as KeyboardEvent);
      assert.equal(term.inputEvent({ data: 'a', inputType: 'insertText', composed: true } as InputEvent), false);
    });
    it('should keep the gate armed when a modifier keydown follows a character keydown', () => {
      for (const modifier of modifiers) {
        term.keyDown({ preventDefault: () => { }, stopPropagation: () => { }, type: 'keydown', keyCode: 65, key: 'a' } as KeyboardEvent);
        term.keyDown({ preventDefault: () => { }, stopPropagation: () => { }, type: 'keydown', keyCode: modifier.keyCode, key: modifier.key } as KeyboardEvent);
        assert.equal(term.inputEvent({ data: 'a', inputType: 'insertText', composed: true } as InputEvent), false, modifier.key);
      }
    });
  });

  describe('attachCustomKeyEventHandler', () => {
    const evKeyDown = {
      preventDefault: () => { },
      stopPropagation: () => { },
      type: 'keydown',
      keyCode: 77
    } as KeyboardEvent;
    const evKeyPress = {
      preventDefault: () => { },
      stopPropagation: () => { },
      type: 'keypress',
      keyCode: 77
    } as KeyboardEvent;

    beforeEach(() => {
      term.clearSelection = () => { };
    });

    it('should process the keydown/keypress event based on what the handler returns', () => {
      assert.equal(term.keyDown(evKeyDown), true);
      assert.equal(term.keyPress(evKeyPress), true);
      term.attachCustomKeyEventHandler(ev => ev.keyCode === 77);
      assert.equal(term.keyDown(evKeyDown), true);
      assert.equal(term.keyPress(evKeyPress), true);
      term.attachCustomKeyEventHandler(ev => ev.keyCode !== 77);
      assert.equal(term.keyDown(evKeyDown), false);
      assert.equal(term.keyPress(evKeyPress), false);
    });

    it('should alive after reset(ESC c Full Reset (RIS))', () => {
      term.attachCustomKeyEventHandler(ev => ev.keyCode !== 77);
      assert.equal(term.keyDown(evKeyDown), false);
      assert.equal(term.keyPress(evKeyPress), false);
      term.reset();
      assert.equal(term.keyDown(evKeyDown), false);
      assert.equal(term.keyPress(evKeyPress), false);
    });
  });

  describe('clear', () => {
    it('should clear a buffer equal to rows', () => {
      const promptLine = term.buffer.lines.get(term.buffer.ybase + term.buffer.y);
      term.clear();
      assert.equal(term.buffer.y, 0);
      assert.equal(term.buffer.ybase, 0);
      assert.equal(term.buffer.ydisp, 0);
      assert.equal(term.buffer.lines.length, term.rows);
      assert.deepEqual(term.buffer.lines.get(0), promptLine);
      for (let i = 1; i < term.rows; i++) {
        assert.deepEqual(term.buffer.lines.get(i), term.buffer.getBlankLine(DEFAULT_ATTR_DATA));
      }
    });
    it('should clear a buffer larger than rows', async () => {
      // Fill the buffer with dummy rows
      await term.writeP('test\n'.repeat(term.rows * 2));

      const promptLine = term.buffer.lines.get(term.buffer.ybase + term.buffer.y);
      term.clear();
      assert.equal(term.buffer.y, 0);
      assert.equal(term.buffer.ybase, 0);
      assert.equal(term.buffer.ydisp, 0);
      assert.equal(term.buffer.lines.length, term.rows);
      assert.deepEqual(term.buffer.lines.get(0), promptLine);
      for (let i = 1; i < term.rows; i++) {
        assert.deepEqual(term.buffer.lines.get(i), term.buffer.getBlankLine(DEFAULT_ATTR_DATA));
      }
    });
    it('should not break the prompt when cleared twice', () => {
      const promptLine = term.buffer.lines.get(term.buffer.ybase + term.buffer.y);
      term.clear();
      term.clear();
      assert.equal(term.buffer.y, 0);
      assert.equal(term.buffer.ybase, 0);
      assert.equal(term.buffer.ydisp, 0);
      assert.equal(term.buffer.lines.length, term.rows);
      assert.deepEqual(term.buffer.lines.get(0), promptLine);
      for (let i = 1; i < term.rows; i++) {
        assert.deepEqual(term.buffer.lines.get(i), term.buffer.getBlankLine(DEFAULT_ATTR_DATA));
      }
    });
  });

  describe('paste', () => {
    it('should fire data event', done => {
      term.onData(e => {
        assert.equal(e, 'foo');
        done();
      });
      term.paste('foo');
    });
    it('should sanitize \\n chars', done => {
      term.onData(e => {
        assert.equal(e, '\rfoo\rbar\r');
        done();
      });
      term.paste('\r\nfoo\nbar\r');
    });
    it('should respect bracketed paste mode', () => {
      return new Promise<void>(async r => {
        term.onData(e => {
          assert.equal(e, '\x1b[200~foo\x1b[201~');
          r();
        });
        await term.writeP('\x1b[?2004h');
        term.paste('foo');
      });
    });
  });

  describe('scroll', () => {
    describe('scrollLines', () => {
      let startYDisp: number;
      beforeEach(async () => {
        for (let i = 0; i < INIT_ROWS * 2; i++) {
          await term.writeP('test\r\n');
        }
        startYDisp = INIT_ROWS + 1;
      });
      it('should scroll a single line', () => {
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollLines(-1);
        assert.equal(term.buffer.ydisp, startYDisp - 1);
        term.scrollLines(1);
        assert.equal(term.buffer.ydisp, startYDisp);
      });
      it('should scroll multiple lines', () => {
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollLines(-5);
        assert.equal(term.buffer.ydisp, startYDisp - 5);
        term.scrollLines(5);
        assert.equal(term.buffer.ydisp, startYDisp);
      });
      it('should not scroll beyond the bounds of the buffer', () => {
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollLines(1);
        assert.equal(term.buffer.ydisp, startYDisp);
        for (let i = 0; i < startYDisp; i++) {
          term.scrollLines(-1);
        }
        assert.equal(term.buffer.ydisp, 0);
        term.scrollLines(-1);
        assert.equal(term.buffer.ydisp, 0);
      });
    });

    describe('scrollPages', () => {
      let startYDisp: number;
      beforeEach(async () => {
        for (let i = 0; i < term.rows * 3; i++) {
          await term.writeP('test\r\n');
        }
        startYDisp = (term.rows * 2) + 1;
      });
      it('should scroll a single page', () => {
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollPages(-1);
        assert.equal(term.buffer.ydisp, startYDisp - (term.rows - 1));
        term.scrollPages(1);
        assert.equal(term.buffer.ydisp, startYDisp);
      });
      it('should scroll a multiple pages', () => {
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollPages(-2);
        assert.equal(term.buffer.ydisp, startYDisp - (term.rows - 1) * 2);
        term.scrollPages(2);
        assert.equal(term.buffer.ydisp, startYDisp);
      });
    });

    describe('scrollToTop', () => {
      beforeEach(async () => {
        for (let i = 0; i < term.rows * 3; i++) {
          await term.writeP('test\r\n');
        }
      });
      it('should scroll to the top', () => {
        assert.notEqual(term.buffer.ydisp, 0);
        term.scrollToTop();
        assert.equal(term.buffer.ydisp, 0);
      });
    });

    describe('scrollToBottom', () => {
      let startYDisp: number;
      beforeEach(async () => {
        for (let i = 0; i < term.rows * 3; i++) {
          await term.writeP('test\r\n');
        }
        startYDisp = (term.rows * 2) + 1;
      });
      it('should scroll to the bottom', () => {
        term.scrollLines(-1);
        term.scrollToBottom();
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollPages(-1);
        term.scrollToBottom();
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollToTop();
        term.scrollToBottom();
        assert.equal(term.buffer.ydisp, startYDisp);
      });
    });

    describe('scrollToLine', () => {
      let startYDisp: number;
      beforeEach(async () => {
        for (let i = 0; i < term.rows * 3; i++) {
          await term.writeP('test\r\n');
        }
        startYDisp = (term.rows * 2) + 1;
      });
      it('should scroll to requested line', () => {
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollToLine(0);
        assert.equal(term.buffer.ydisp, 0);
        term.scrollToLine(10);
        assert.equal(term.buffer.ydisp, 10);
        term.scrollToLine(startYDisp);
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollToLine(20);
        assert.equal(term.buffer.ydisp, 20);
      });
      it('should not scroll beyond boundary lines', () => {
        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollToLine(-1);
        assert.equal(term.buffer.ydisp, 0);
        term.scrollToLine(startYDisp + 1);
        assert.equal(term.buffer.ydisp, startYDisp);
      });
    });

    describe('keyPress', () => {
      it('should scroll down, when a key is pressed and terminal is scrolled up', () => {
        const event = {
          type: 'keydown',
          key: 'a',
          keyCode: 65,
          preventDefault: () => { },
          stopPropagation: () => { }
        } as KeyboardEvent;

        term.buffer.ydisp = 0;
        term.buffer.ybase = 40;
        term.keyPress(event);

        // Ensure that now the terminal is scrolled to bottom
        assert.equal(term.buffer.ydisp, term.buffer.ybase);
      });

      it('should not scroll down, when a custom keydown handler prevents the event', async () => {
        // Add some output to the terminal
        await term.writeP('test\r\n'.repeat(term.rows * 3));
        const startYDisp = (term.rows * 2) + 1;
        term.attachCustomKeyEventHandler(() => {
          return false;
        });

        assert.equal(term.buffer.ydisp, startYDisp);
        term.scrollLines(-1);
        assert.equal(term.buffer.ydisp, startYDisp - 1);
        term.keyPress({ keyCode: 0 });
        assert.equal(term.buffer.ydisp, startYDisp - 1);
      });
    });

    describe('keyDown', () => {
      it('should not scroll down on modifier-only input in win32 input mode', async () => {
        term.options.vtExtensions = { win32InputMode: true };
        term.coreService.decPrivateModes.win32InputMode = true;
        (term as any).textarea = { value: '' };

        await term.writeP('test\r\n'.repeat(term.rows * 3));
        const startYDisp = term.buffer.ydisp;
        term.scrollLines(-1);
        const scrolledYDisp = term.buffer.ydisp;
        assert.equal(scrolledYDisp, startYDisp - 1);

        const evKeyDown = {
          type: 'keydown',
          key: 'Control',
          keyCode: 17,
          ctrlKey: true,
          preventDefault: () => { },
          stopPropagation: () => { }
        } as KeyboardEvent;

        const evKeyUp = {
          type: 'keyup',
          key: 'Control',
          keyCode: 17,
          preventDefault: () => { },
          stopPropagation: () => { }
        } as KeyboardEvent;

        term.keyDown(evKeyDown);
        assert.equal(term.buffer.ydisp, scrolledYDisp);
        (term as any)._keyUp(evKeyUp);
        assert.equal(term.buffer.ydisp, scrolledYDisp);
      });
    });

    describe('scroll() function', () => {
      describe('when scrollback > 0', () => {
        it('should create a new line and scroll', () => {
          term.buffer.lines.get(0)!.setCell(0, createCellData(0, 'a', 0));
          term.buffer.lines.get(INIT_ROWS - 1)!.setCell(0, createCellData(0, 'b', 0));
          term.buffer.y = INIT_ROWS - 1; // Move cursor to last line
          term.scroll(DEFAULT_ATTR_DATA.clone());
          assert.equal(term.buffer.lines.length, INIT_ROWS + 1);
          assert.equal(term.buffer.lines.get(0)!.loadCell(0, new CellData()).getChars(), 'a');
          assert.equal(term.buffer.lines.get(INIT_ROWS - 1)!.loadCell(0, new CellData()).getChars(), 'b');
          assert.equal(term.buffer.lines.get(INIT_ROWS)!.loadCell(0, new CellData()).getChars(), '');
        });

        it('should properly scroll inside a scroll region (scrollTop set)', () => {
          term.buffer.lines.get(0)!.setCell(0, createCellData(0, 'a', 0));
          term.buffer.lines.get(1)!.setCell(0, createCellData(0, 'b', 0));
          term.buffer.lines.get(2)!.setCell(0, createCellData(0, 'c', 0));
          term.buffer.y = INIT_ROWS - 1; // Move cursor to last line
          term.buffer.scrollTop = 1;
          term.scroll(DEFAULT_ATTR_DATA.clone());
          assert.equal(term.buffer.lines.length, INIT_ROWS);
          assert.equal(term.buffer.lines.get(0)!.loadCell(0, new CellData()).getChars(), 'a');
          assert.equal(term.buffer.lines.get(1)!.loadCell(0, new CellData()).getChars(), 'c');
        });

        it('should properly scroll inside a scroll region (scrollBottom set)', () => {
          term.buffer.lines.get(0)!.setCell(0, createCellData(0, 'a', 0));
          term.buffer.lines.get(1)!.setCell(0, createCellData(0, 'b', 0));
          term.buffer.lines.get(2)!.setCell(0, createCellData(0, 'c', 0));
          term.buffer.lines.get(3)!.setCell(0, createCellData(0, 'd', 0));
          term.buffer.lines.get(4)!.setCell(0, createCellData(0, 'e', 0));
          term.buffer.y = 3;
          term.buffer.scrollBottom = 3;
          term.scroll(DEFAULT_ATTR_DATA.clone());
          assert.equal(term.buffer.lines.length, INIT_ROWS + 1);
          assert.equal(term.buffer.lines.get(0)!.loadCell(0, new CellData()).getChars(), 'a', '\'a\' should be pushed to the scrollback');
          assert.equal(term.buffer.lines.get(1)!.loadCell(0, new CellData()).getChars(), 'b');
          assert.equal(term.buffer.lines.get(2)!.loadCell(0, new CellData()).getChars(), 'c');
          assert.equal(term.buffer.lines.get(3)!.loadCell(0, new CellData()).getChars(), 'd');
          assert.equal(term.buffer.lines.get(4)!.loadCell(0, new CellData()).getChars(), '', 'a blank line should be added at scrollBottom\'s index');
          assert.equal(term.buffer.lines.get(5)!.loadCell(0, new CellData()).getChars(), 'e');
        });

        it('should properly scroll inside a scroll region (scrollTop and scrollBottom set)', () => {
          term.buffer.lines.get(0)!.setCell(0, createCellData(0, 'a', 0));
          term.buffer.lines.get(1)!.setCell(0, createCellData(0, 'b', 0));
          term.buffer.lines.get(2)!.setCell(0, createCellData(0, 'c', 0));
          term.buffer.lines.get(3)!.setCell(0, createCellData(0, 'd', 0));
          term.buffer.lines.get(4)!.setCell(0, createCellData(0, 'e', 0));
          term.buffer.y = INIT_ROWS - 1; // Move cursor to last line
          term.buffer.scrollTop = 1;
          term.buffer.scrollBottom = 3;
          term.scroll(DEFAULT_ATTR_DATA.clone());
          assert.equal(term.buffer.lines.length, INIT_ROWS);
          assert.equal(term.buffer.lines.get(0)!.loadCell(0, new CellData()).getChars(), 'a');
          assert.equal(term.buffer.lines.get(1)!.loadCell(0, new CellData()).getChars(), 'c', '\'b\' should be removed from the buffer');
          assert.equal(term.buffer.lines.get(2)!.loadCell(0, new CellData()).getChars(), 'd');
          assert.equal(term.buffer.lines.get(3)!.loadCell(0, new CellData()).getChars(), '', 'a blank line should be added at scrollBottom\'s index');
          assert.equal(term.buffer.lines.get(4)!.loadCell(0, new CellData()).getChars(), 'e');
        });
      });

      describe('when scrollback === 0', () => {
        beforeEach(() => {
          term.optionsService.options.scrollback = 0;
          assert.equal(term.buffer.lines.maxLength, INIT_ROWS);
        });

        it('should create a new line and shift everything up', () => {
          term.buffer.lines.get(0)!.setCell(0, createCellData(0, 'a', 0));
          term.buffer.lines.get(1)!.setCell(0, createCellData(0, 'b', 0));
          term.buffer.lines.get(INIT_ROWS - 1)!.setCell(0, createCellData(0, 'c', 0));
          term.buffer.y = INIT_ROWS - 1; // Move cursor to last line
          assert.equal(term.buffer.lines.length, INIT_ROWS);
          term.scroll(DEFAULT_ATTR_DATA.clone());
          assert.equal(term.buffer.lines.length, INIT_ROWS);
          // 'a' gets pushed out of buffer
          assert.equal(term.buffer.lines.get(0)!.loadCell(0, new CellData()).getChars(), 'b');
          assert.equal(term.buffer.lines.get(1)!.loadCell(0, new CellData()).getChars(), '');
          assert.equal(term.buffer.lines.get(INIT_ROWS - 2)!.loadCell(0, new CellData()).getChars(), 'c');
          assert.equal(term.buffer.lines.get(INIT_ROWS - 1)!.loadCell(0, new CellData()).getChars(), '');
        });

        it('should properly scroll inside a scroll region (scrollTop set)', () => {
          term.buffer.lines.get(0)!.setCell(0, createCellData(0, 'a', 0));
          term.buffer.lines.get(1)!.setCell(0, createCellData(0, 'b', 0));
          term.buffer.lines.get(2)!.setCell(0, createCellData(0, 'c', 0));
          term.buffer.y = INIT_ROWS - 1; // Move cursor to last line
          term.buffer.scrollTop = 1;
          term.scroll(DEFAULT_ATTR_DATA.clone());
          assert.equal(term.buffer.lines.length, INIT_ROWS);
          assert.equal(term.buffer.lines.get(0)!.loadCell(0, new CellData()).getChars(), 'a');
          assert.equal(term.buffer.lines.get(1)!.loadCell(0, new CellData()).getChars(), 'c');
        });

        it('should properly scroll inside a scroll region (scrollBottom set)', () => {
          term.buffer.lines.get(0)!.setCell(0, createCellData(0, 'a', 0));
          term.buffer.lines.get(1)!.setCell(0, createCellData(0, 'b', 0));
          term.buffer.lines.get(2)!.setCell(0, createCellData(0, 'c', 0));
          term.buffer.lines.get(3)!.setCell(0, createCellData(0, 'd', 0));
          term.buffer.lines.get(4)!.setCell(0, createCellData(0, 'e', 0));
          term.buffer.y = 3;
          term.buffer.scrollBottom = 3;
          term.scroll(DEFAULT_ATTR_DATA.clone());
          assert.equal(term.buffer.lines.length, INIT_ROWS);
          assert.equal(term.buffer.lines.get(0)!.loadCell(0, new CellData()).getChars(), 'b');
          assert.equal(term.buffer.lines.get(1)!.loadCell(0, new CellData()).getChars(), 'c');
          assert.equal(term.buffer.lines.get(2)!.loadCell(0, new CellData()).getChars(), 'd');
          assert.equal(term.buffer.lines.get(3)!.loadCell(0, new CellData()).getChars(), '', 'a blank line should be added at scrollBottom\'s index');
          assert.equal(term.buffer.lines.get(4)!.loadCell(0, new CellData()).getChars(), 'e');
        });

        it('should properly scroll inside a scroll region (scrollTop and scrollBottom set)', () => {
          term.buffer.lines.get(0)!.setCell(0, createCellData(0, 'a', 0));
          term.buffer.lines.get(1)!.setCell(0, createCellData(0, 'b', 0));
          term.buffer.lines.get(2)!.setCell(0, createCellData(0, 'c', 0));
          term.buffer.lines.get(3)!.setCell(0, createCellData(0, 'd', 0));
          term.buffer.lines.get(4)!.setCell(0, createCellData(0, 'e', 0));
          term.buffer.y = INIT_ROWS - 1; // Move cursor to last line
          term.buffer.scrollTop = 1;
          term.buffer.scrollBottom = 3;
          term.scroll(DEFAULT_ATTR_DATA.clone());
          assert.equal(term.buffer.lines.length, INIT_ROWS);
          assert.equal(term.buffer.lines.get(0)!.loadCell(0, new CellData()).getChars(), 'a');
          assert.equal(term.buffer.lines.get(1)!.loadCell(0, new CellData()).getChars(), 'c', '\'b\' should be removed from the buffer');
          assert.equal(term.buffer.lines.get(2)!.loadCell(0, new CellData()).getChars(), 'd');
          assert.equal(term.buffer.lines.get(3)!.loadCell(0, new CellData()).getChars(), '', 'a blank line should be added at scrollBottom\'s index');
          assert.equal(term.buffer.lines.get(4)!.loadCell(0, new CellData()).getChars(), 'e');
        });
      });
    });
  });

  describe('Third level shift', () => {
    let evKeyDown: any;
    let evKeyPress: any;

    beforeEach(() => {
      term.clearSelection = () => { };
      // term.compositionHelper = {
      //   isComposing: false,
      //   keydown: {
      //     bind: () => {
      //       return () => { return true; };
      //     }
      //   }
      // };
      evKeyDown = {
        preventDefault: () => { },
        stopPropagation: () => { },
        type: 'keydown',
        altKey: null,
        keyCode: null
      };
      evKeyPress = {
        preventDefault: () => { },
        stopPropagation: () => { },
        type: 'keypress',
        altKey: null,
        charCode: null,
        keyCode: null
      };
    });

    describe('with macOptionIsMeta', () => {
      beforeEach(() => {
        term.options.macOptionIsMeta = true;
      });

      it('should interfere with the alt key on keyDown', () => {
        evKeyDown.altKey = true;
        evKeyDown.keyCode = 81;
        assert.equal(term.keyDown(evKeyDown), false);
        evKeyDown.altKey = true;
        evKeyDown.keyCode = 192;
        assert.equal(term.keyDown(evKeyDown), false);
      });
    });

    describe('On Mac OS', () => {
      let originalBrowser: IBrowser;
      beforeEach(() => {
        originalBrowser = term.browser;
        term.browser = { ...originalBrowser, isMac: true };
      });
      afterEach(() => term.browser = originalBrowser);

      it('should not interfere with the alt key on keyDown', () => {
        evKeyDown.altKey = true;
        evKeyDown.keyCode = 81;
        assert.equal(term.keyDown(evKeyDown), true);
        evKeyDown.altKey = true;
        evKeyDown.keyCode = 192;
        term.keyDown(evKeyDown);
        assert.equal(term.keyDown(evKeyDown), true);
      });

      it('should interfere with the alt + arrow keys', () => {
        evKeyDown.altKey = true;
        evKeyDown.keyCode = 37;
        assert.equal(term.keyDown(evKeyDown), false);
        evKeyDown.altKey = true;
        evKeyDown.keyCode = 39;
        assert.equal(term.keyDown(evKeyDown), false);
      });

      it('should emit key with alt + key on keyPress', (done) => {
        const keys = ['@', '@', '\\', '\\', '|', '|'];

        term.onKey(e => {
          if (e.key) {
            const index = keys.indexOf(e.key);
            assert(index !== -1, 'Emitted wrong key: ' + e.key);
            keys.splice(index, 1);
          }
          if (keys.length === 0) done();
        });

        evKeyPress.altKey = true;
        // @
        evKeyPress.charCode = null;
        evKeyPress.keyCode = 64;
        term.keyPress(evKeyPress);
        // Firefox @
        evKeyPress.charCode = 64;
        evKeyPress.keyCode = 0;
        term.keyPress(evKeyPress);
        // \
        evKeyPress.charCode = null;
        evKeyPress.keyCode = 92;
        term.keyPress(evKeyPress);
        // Firefox \
        evKeyPress.charCode = 92;
        evKeyPress.keyCode = 0;
        term.keyPress(evKeyPress);
        // |
        evKeyPress.charCode = null;
        evKeyPress.keyCode = 124;
        term.keyPress(evKeyPress);
        // Firefox |
        evKeyPress.charCode = 124;
        evKeyPress.keyCode = 0;
        term.keyPress(evKeyPress);
      });
    });

    describe('On MS Windows', () => {
      let originalBrowser: IBrowser;
      beforeEach(() => {
        originalBrowser = term.browser;
        term.browser = { ...originalBrowser, isWindows: true };
      });
      afterEach(() => term.browser = originalBrowser);

      it('should not interfere with the alt + ctrl key on keyDown', () => {
        evKeyPress.altKey = true;
        evKeyPress.ctrlKey = true;
        evKeyPress.keyCode = 81;
        assert.equal(term.keyDown(evKeyPress), true);
        evKeyDown.altKey = true;
        evKeyDown.ctrlKey = true;
        evKeyDown.keyCode = 81;
        term.keyDown(evKeyDown);
        assert.equal(term.keyDown(evKeyPress), true);
      });

      it('should interfere with the alt + ctrl + arrow keys', () => {
        evKeyDown.altKey = true;
        evKeyDown.ctrlKey = true;

        evKeyDown.keyCode = 37;
        assert.equal(term.keyDown(evKeyDown), false);
        evKeyDown.keyCode = 39;
        term.keyDown(evKeyDown);
        assert.equal(term.keyDown(evKeyDown), false);
      });

      it('should emit key with alt + ctrl + key on keyPress', (done) => {
        const keys = ['@', '@', '\\', '\\', '|', '|'];

        term.onKey(e => {
          if (e.key) {
            const index = keys.indexOf(e.key);
            assert(index !== -1, 'Emitted wrong key: ' + e.key);
            keys.splice(index, 1);
          }
          if (keys.length === 0) done();
        });

        evKeyPress.altKey = true;
        evKeyPress.ctrlKey = true;

        // @
        evKeyPress.charCode = null;
        evKeyPress.keyCode = 64;
        term.keyPress(evKeyPress);
        // Firefox @
        evKeyPress.charCode = 64;
        evKeyPress.keyCode = 0;
        term.keyPress(evKeyPress);
        // \
        evKeyPress.charCode = null;
        evKeyPress.keyCode = 92;
        term.keyPress(evKeyPress);
        // Firefox \
        evKeyPress.charCode = 92;
        evKeyPress.keyCode = 0;
        term.keyPress(evKeyPress);
        // |
        evKeyPress.charCode = null;
        evKeyPress.keyCode = 124;
        term.keyPress(evKeyPress);
        // Firefox |
        evKeyPress.charCode = 124;
        evKeyPress.keyCode = 0;
        term.keyPress(evKeyPress);
      });
    });
  });

  describe('unicode - surrogates', () => {
    for (let i = 0xDC00; i <= 0xDCF0; i += 0x10) {
      const range = `0x${i.toString(16).toUpperCase()}-0x${(i + 0xF).toString(16).toUpperCase()}`;
      it(`${range}: 2 characters per cell`, async function (): Promise<void> {
        const high = String.fromCharCode(0xD800);
        const cell = new CellData();
        const values: string[] = [];
        for (let j = i; j <= i + 0xF; j++) {
          values.push(high + String.fromCharCode(j));
        }
        await term.writeP(values.join('\r\n'));
        for (let idx = 0; idx < values.length; idx++) {
          const expected = values[idx];
          const tchar = term.buffer.lines.get(idx)!.loadCell(0, cell);
          assert.equal(tchar.getChars(), expected);
          assert.equal(tchar.getChars().length, 2);
          assert.equal(tchar.getWidth(), 1);
          assert.equal(term.buffer.lines.get(idx)!.loadCell(1, cell).getChars(), '');
        }
      });
      it(`${range}: 2 characters at last cell`, async () => {
        const high = String.fromCharCode(0xD800);
        const cell = new CellData();
        const values: string[] = [];
        for (let j = i; j <= i + 0xF; j++) {
          values.push(high + String.fromCharCode(j));
        }
        await term.writeP(values.map((value, idx) => `\x1b[${idx + 1};${term.cols}H${value}`).join(''));
        for (let idx = 0; idx < values.length; idx++) {
          const expected = values[idx];
          assert.equal(term.buffer.lines.get(idx)!.loadCell(term.cols - 1, cell).getChars(), expected);
          assert.equal(term.buffer.lines.get(idx)!.loadCell(term.cols - 1, cell).getChars().length, 2);
          assert.equal(term.buffer.lines.get(idx + 1)!.loadCell(0, cell).getChars(), '');
        }
      });
      it(`${range}: 2 characters per cell over line end with autowrap`, async function (): Promise<void> {
        const high = String.fromCharCode(0xD800);
        const cell = new CellData();
        term.resize(term.cols, 40);
        const values: string[] = [];
        for (let j = i; j <= i + 0xF; j++) {
          values.push(high + String.fromCharCode(j));
        }
        await term.writeP(values.map((value, idx) => `\x1b[${idx * 2 + 1};${term.cols}H` + 'a' + value).join(''));
        for (let idx = 0; idx < values.length; idx++) {
          const expected = values[idx];
          const row = idx * 2;
          assert.equal(term.buffer.lines.get(row)!.loadCell(term.cols - 1, cell).getChars(), 'a');
          assert.equal(term.buffer.lines.get(row + 1)!.loadCell(0, cell).getChars(), expected);
          assert.equal(term.buffer.lines.get(row + 1)!.loadCell(0, cell).getChars().length, 2);
          assert.equal(term.buffer.lines.get(row + 1)!.loadCell(1, cell).getChars(), '');
        }
      });
      it(`${range}: 2 characters per cell over line end without autowrap`, async function (): Promise<void> {
        const high = String.fromCharCode(0xD800);
        const cell = new CellData();
        const values: string[] = [];
        for (let j = i; j <= i + 0xF; j++) {
          const width = wcwidth((0xD800 - 0xD800) * 0x400 + j - 0xDC00 + 0x10000);
          if (width !== 1) {
            continue;
          }
          values.push(high + String.fromCharCode(j));
        }
        await term.writeP('\x1b[?7l' + values.map((value, idx) => `\x1b[${idx + 1};${term.cols}H` + 'a' + value).join(''));
        for (let idx = 0; idx < values.length; idx++) {
          const expected = values[idx];
          assert.equal(term.buffer.lines.get(idx)!.loadCell(term.cols - 1, cell).getChars(), expected);
          assert.equal(term.buffer.lines.get(idx)!.loadCell(term.cols - 1, cell).getChars().length, 2);
          assert.equal(term.buffer.lines.get(idx + 1)!.loadCell(1, cell).getChars(), '');
        }
      });
      it(`${range}: splitted surrogates`, async function (): Promise<void> {
        const high = String.fromCharCode(0xD800);
        const cell = new CellData();
        const values: string[] = [];
        for (let j = i; j <= i + 0xF; j++) {
          values.push(high + String.fromCharCode(j));
        }
        await term.writeP(values.join('\r\n'));
        for (let idx = 0; idx < values.length; idx++) {
          const expected = values[idx];
          const tchar = term.buffer.lines.get(idx)!.loadCell(0, cell);
          assert.equal(tchar.getChars(), expected);
          assert.equal(tchar.getChars().length, 2);
          assert.equal(tchar.getWidth(), 1);
          assert.equal(term.buffer.lines.get(idx)!.loadCell(1, cell).getChars(), '');
        }
      });
    }
  });

  describe('unicode - combining characters', () => {
    const cell = new CellData();
    it('café', async () => {
      await term.writeP('cafe\u0301');
      term.buffer.lines.get(0)!.loadCell(3, cell);
      assert.equal(cell.getChars(), 'e\u0301');
      assert.equal(cell.getChars().length, 2);
      assert.equal(cell.getWidth(), 1);
    });
    it('café - end of line', async () => {
      term.buffer.x = term.cols - 1 - 3;
      await term.writeP('cafe\u0301');
      term.buffer.lines.get(0)!.loadCell(term.cols - 1, cell);
      assert.equal(cell.getChars(), 'e\u0301');
      assert.equal(cell.getChars().length, 2);
      assert.equal(cell.getWidth(), 1);
      term.buffer.lines.get(0)!.loadCell(1, cell);
      assert.equal(cell.getChars(), '');
      assert.equal(cell.getChars().length, 0);
      assert.equal(cell.getWidth(), 1);
    });
    it('multiple combined é', async () => {
      await term.writeP('e\u0301'.repeat(99));
      for (let i = 0; i < term.cols; ++i) {
        term.buffer.lines.get(0)!.loadCell(i, cell);
        assert.equal(cell.getChars(), 'e\u0301');
        assert.equal(cell.getChars().length, 2);
        assert.equal(cell.getWidth(), 1);
      }
      term.buffer.lines.get(1)!.loadCell(0, cell);
      assert.equal(cell.getChars(), 'e\u0301');
      assert.equal(cell.getChars().length, 2);
      assert.equal(cell.getWidth(), 1);
    });
    it('multiple surrogate with combined', async () => {
      await term.writeP('\uD800\uDC00\u0301'.repeat(99));
      for (let i = 0; i < term.cols; ++i) {
        term.buffer.lines.get(0)!.loadCell(i, cell);
        assert.equal(cell.getChars(), '\uD800\uDC00\u0301');
        assert.equal(cell.getChars().length, 3);
        assert.equal(cell.getWidth(), 1);
      }
      term.buffer.lines.get(1)!.loadCell(0, cell);
      assert.equal(cell.getChars(), '\uD800\uDC00\u0301');
      assert.equal(cell.getChars().length, 3);
      assert.equal(cell.getWidth(), 1);
    });
  });

  describe('unicode - fullwidth characters', () => {
    const cell = new CellData();
    it('cursor movement even', async () => {
      assert.equal(term.buffer.x, 0);
      await term.writeP('￥');
      assert.equal(term.buffer.x, 2);
    });
    it('cursor movement odd', async () => {
      term.buffer.x = 1;
      assert.equal(term.buffer.x, 1);
      await term.writeP('￥');
      assert.equal(term.buffer.x, 3);
    });
    it('line of ￥ even', async () => {
      await term.writeP('￥'.repeat(49));
      for (let i = 0; i < term.cols; ++i) {
        term.buffer.lines.get(0)!.loadCell(i, cell);
        if (i % 2) {
          assert.equal(cell.getChars(), '');
          assert.equal(cell.getChars().length, 0);
          assert.equal(cell.getWidth(), 0);
        } else {
          assert.equal(cell.getChars(), '￥');
          assert.equal(cell.getChars().length, 1);
          assert.equal(cell.getWidth(), 2);
        }
      }
      term.buffer.lines.get(1)!.loadCell(0, cell);
      assert.equal(cell.getChars(), '￥');
      assert.equal(cell.getChars().length, 1);
      assert.equal(cell.getWidth(), 2);
    });
    it('line of ￥ odd', async () => {
      term.buffer.x = 1;
      await term.writeP('￥'.repeat(49));
      for (let i = 1; i < term.cols - 1; ++i) {
        term.buffer.lines.get(0)!.loadCell(i, cell);
        if (!(i % 2)) {
          assert.equal(cell.getChars(), '');
          assert.equal(cell.getChars().length, 0);
          assert.equal(cell.getWidth(), 0);
        } else {
          assert.equal(cell.getChars(), '￥');
          assert.equal(cell.getChars().length, 1);
          assert.equal(cell.getWidth(), 2);
        }
      }
      term.buffer.lines.get(0)!.loadCell(term.cols - 1, cell);
      assert.equal(cell.getChars(), '');
      assert.equal(cell.getChars().length, 0);
      assert.equal(cell.getWidth(), 1);
      term.buffer.lines.get(1)!.loadCell(0, cell);
      assert.equal(cell.getChars(), '￥');
      assert.equal(cell.getChars().length, 1);
      assert.equal(cell.getWidth(), 2);
    });
    it('line of ￥ with combining odd', async () => {
      term.buffer.x = 1;
      await term.writeP('￥\u0301'.repeat(49));
      for (let i = 1; i < term.cols - 1; ++i) {
        term.buffer.lines.get(0)!.loadCell(i, cell);
        if (!(i % 2)) {
          assert.equal(cell.getChars(), '');
          assert.equal(cell.getChars().length, 0);
          assert.equal(cell.getWidth(), 0);
        } else {
          assert.equal(cell.getChars(), '￥\u0301');
          assert.equal(cell.getChars().length, 2);
          assert.equal(cell.getWidth(), 2);
        }
      }
      term.buffer.lines.get(0)!.loadCell(term.cols - 1, cell);
      assert.equal(cell.getChars(), '');
      assert.equal(cell.getChars().length, 0);
      assert.equal(cell.getWidth(), 1);
      term.buffer.lines.get(1)!.loadCell(0, cell);
      assert.equal(cell.getChars(), '￥\u0301');
      assert.equal(cell.getChars().length, 2);
      assert.equal(cell.getWidth(), 2);
    });
    it('line of ￥ with combining even', async () => {
      await term.writeP('￥\u0301'.repeat(49));
      for (let i = 0; i < term.cols; ++i) {
        term.buffer.lines.get(0)!.loadCell(i, cell);
        if (i % 2) {
          assert.equal(cell.getChars(), '');
          assert.equal(cell.getChars().length, 0);
          assert.equal(cell.getWidth(), 0);
        } else {
          assert.equal(cell.getChars(), '￥\u0301');
          assert.equal(cell.getChars().length, 2);
          assert.equal(cell.getWidth(), 2);
        }
      }
      term.buffer.lines.get(1)!.loadCell(0, cell);
      assert.equal(cell.getChars(), '￥\u0301');
      assert.equal(cell.getChars().length, 2);
      assert.equal(cell.getWidth(), 2);
    });
    it('line of surrogate fullwidth with combining odd', async () => {
      term.buffer.x = 1;
      await term.writeP('\ud843\ude6d\u0301'.repeat(49));
      for (let i = 1; i < term.cols - 1; ++i) {
        term.buffer.lines.get(0)!.loadCell(i, cell);
        if (!(i % 2)) {
          assert.equal(cell.getChars(), '');
          assert.equal(cell.getChars().length, 0);
          assert.equal(cell.getWidth(), 0);
        } else {
          assert.equal(cell.getChars(), '\ud843\ude6d\u0301');
          assert.equal(cell.getChars().length, 3);
          assert.equal(cell.getWidth(), 2);
        }
      }
      term.buffer.lines.get(0)!.loadCell(term.cols - 1, cell);
      assert.equal(cell.getChars(), '');
      assert.equal(cell.getChars().length, 0);
      assert.equal(cell.getWidth(), 1);
      term.buffer.lines.get(1)!.loadCell(0, cell);
      assert.equal(cell.getChars(), '\ud843\ude6d\u0301');
      assert.equal(cell.getChars().length, 3);
      assert.equal(cell.getWidth(), 2);
    });
    it('line of surrogate fullwidth with combining even', async () => {
      await term.writeP('\ud843\ude6d\u0301'.repeat(49));
      for (let i = 0; i < term.cols; ++i) {
        term.buffer.lines.get(0)!.loadCell(i, cell);
        if (i % 2) {
          assert.equal(cell.getChars(), '');
          assert.equal(cell.getChars().length, 0);
          assert.equal(cell.getWidth(), 0);
        } else {
          assert.equal(cell.getChars(), '\ud843\ude6d\u0301');
          assert.equal(cell.getChars().length, 3);
          assert.equal(cell.getWidth(), 2);
        }
      }
      term.buffer.lines.get(1)!.loadCell(0, cell);
      assert.equal(cell.getChars(), '\ud843\ude6d\u0301');
      assert.equal(cell.getChars().length, 3);
      assert.equal(cell.getWidth(), 2);
    });
  });

  describe('insert mode', () => {
    const cell = new CellData();
    it('halfwidth - all', async () => {
      await term.writeP('0123456789'.repeat(8).slice(-80));
      term.buffer.x = 10;
      term.buffer.y = 0;
      term.write('\x1b[4h');
      await term.writeP('abcde');
      assert.equal(term.buffer.lines.get(0)!.length, term.cols);
      assert.equal(term.buffer.lines.get(0)!.loadCell(10, cell).getChars(), 'a');
      assert.equal(term.buffer.lines.get(0)!.loadCell(14, cell).getChars(), 'e');
      assert.equal(term.buffer.lines.get(0)!.loadCell(15, cell).getChars(), '0');
      assert.equal(term.buffer.lines.get(0)!.loadCell(79, cell).getChars(), '4');
    });
    it('fullwidth - insert', async () => {
      await term.writeP('0123456789'.repeat(8).slice(-80));
      term.buffer.x = 10;
      term.buffer.y = 0;
      term.write('\x1b[4h');
      await term.writeP('￥￥￥');
      assert.equal(term.buffer.lines.get(0)!.length, term.cols);
      assert.equal(term.buffer.lines.get(0)!.loadCell(10, cell).getChars(), '￥');
      assert.equal(term.buffer.lines.get(0)!.loadCell(11, cell).getChars(), '');
      assert.equal(term.buffer.lines.get(0)!.loadCell(14, cell).getChars(), '￥');
      assert.equal(term.buffer.lines.get(0)!.loadCell(15, cell).getChars(), '');
      assert.equal(term.buffer.lines.get(0)!.loadCell(79, cell).getChars(), '3');
    });
    it('fullwidth - right border', async () => {
      await term.writeP('￥'.repeat(40));
      term.buffer.x = 10;
      term.buffer.y = 0;
      term.write('\x1b[4h');
      await term.writeP('a');
      assert.equal(term.buffer.lines.get(0)!.length, term.cols);
      assert.equal(term.buffer.lines.get(0)!.loadCell(10, cell).getChars(), 'a');
      assert.equal(term.buffer.lines.get(0)!.loadCell(11, cell).getChars(), '￥');
      assert.equal(term.buffer.lines.get(0)!.loadCell(79, cell).getChars(), '');  // fullwidth char got replaced
      await term.writeP('b');
      assert.equal(term.buffer.lines.get(0)!.length, term.cols);
      assert.equal(term.buffer.lines.get(0)!.loadCell(11, cell).getChars(), 'b');
      assert.equal(term.buffer.lines.get(0)!.loadCell(12, cell).getChars(), '￥');
      assert.equal(term.buffer.lines.get(0)!.loadCell(79, cell).getChars(), '');  // empty cell after fullwidth
    });
  });

  describe('Windows Pty', () => {
    it('should mark lines as wrapped when the line ends in a non-null character after a LF', async () => {
      const data = [
        'aaaaaaaaaa\n\r', // cannot wrap as it's the first
        'aaaaaaaaa\n\r',  // wrapped (windows mode only)
        'aaaaaaaaa'       // not wrapped
      ];

      const normalTerminal = new TestTerminal({ rows: 5, cols: 10, windowsPty: {} });
      await normalTerminal.writeP(data.join(''));
      assert.equal(normalTerminal.buffer.lines.get(0)!.isWrapped, false);
      assert.equal(normalTerminal.buffer.lines.get(1)!.isWrapped, false);
      assert.equal(normalTerminal.buffer.lines.get(2)!.isWrapped, false);

      const windowsModeTerminal = new TestTerminal({ rows: 5, cols: 10, windowsPty: { backend: 'conpty', buildNumber: 19000 } });
      await windowsModeTerminal.writeP(data.join(''));
      assert.equal(windowsModeTerminal.buffer.lines.get(0)!.isWrapped, false);
      assert.equal(windowsModeTerminal.buffer.lines.get(1)!.isWrapped, true, 'This line should wrap in Windows mode as the previous line ends in a non-null character');
      assert.equal(windowsModeTerminal.buffer.lines.get(2)!.isWrapped, false);
    });

    it('should mark lines as wrapped when the line ends in a non-null character after a CUP', async () => {
      const data = [
        'aaaaaaaaaa\x1b[2;1H', // cannot wrap as it's the first
        'aaaaaaaaa\x1b[3;1H',  // wrapped (windows mode only)
        'aaaaaaaaa'             // not wrapped
      ];

      const normalTerminal = new TestTerminal({ rows: 5, cols: 10, windowsPty: {} });
      await normalTerminal.writeP(data.join(''));
      assert.equal(normalTerminal.buffer.lines.get(0)!.isWrapped, false);
      assert.equal(normalTerminal.buffer.lines.get(1)!.isWrapped, false);
      assert.equal(normalTerminal.buffer.lines.get(2)!.isWrapped, false);

      const windowsModeTerminal = new TestTerminal({ rows: 5, cols: 10, windowsPty: { backend: 'conpty', buildNumber: 19000 } });
      await windowsModeTerminal.writeP(data.join(''));
      assert.equal(windowsModeTerminal.buffer.lines.get(0)!.isWrapped, false);
      assert.equal(windowsModeTerminal.buffer.lines.get(1)!.isWrapped, true, 'This line should wrap in Windows mode as the previous line ends in a non-null character');
      assert.equal(windowsModeTerminal.buffer.lines.get(2)!.isWrapped, false);
    });
  });
  it('convertEol setting', async () => {
    // not converting
    const termNotConverting = new TestTerminal({ cols: 15, rows: 10 });
    await termNotConverting.writeP('Hello\nWorld');
    assert.equal(termNotConverting.buffer.lines.get(0)!.translateToString(false), 'Hello          ');
    assert.equal(termNotConverting.buffer.lines.get(1)!.translateToString(false), '     World     ');
    assert.equal(termNotConverting.buffer.lines.get(0)!.translateToString(true), 'Hello');
    assert.equal(termNotConverting.buffer.lines.get(1)!.translateToString(true), '     World');

    // converting
    const termConverting = new TestTerminal({ cols: 15, rows: 10, convertEol: true });
    await termConverting.writeP('Hello\nWorld');
    assert.equal(termConverting.buffer.lines.get(0)!.translateToString(false), 'Hello          ');
    assert.equal(termConverting.buffer.lines.get(1)!.translateToString(false), 'World          ');
    assert.equal(termConverting.buffer.lines.get(0)!.translateToString(true), 'Hello');
    assert.equal(termConverting.buffer.lines.get(1)!.translateToString(true), 'World');
  });

  describe('resize', () => {
    it('keeps parsing later writes when it happens during an async parser handler', async () => {
      let resolveHandler!: (value: boolean) => void;
      term.registerOscHandler(1337, () => new Promise<boolean>(resolve => { resolveHandler = resolve; }));
      const callbacks: string[] = [];
      term.write('\x1b]1337;File=inline=1:AAAA\x07', () => { callbacks.push('osc'); });
      term.write('second', () => { callbacks.push('second'); });
      term.resize(39, 10);
      term.write('third', () => { callbacks.push('third'); });
      resolveHandler(true);
      await term.writeP('');
      assert.equal(term.buffer.lines.get(0)!.translateToString(true), 'secondthird');
      assert.deepEqual(callbacks, ['osc', 'second', 'third']);
    });
  });

  describe('scrollback pages', () => {
    const row = (text: string): IScrollbackRow => ({ cells: [{ text, width: 1 }] });
    let terminal: TestTerminal;

    beforeEach(() => { terminal = new TestTerminal({ cols: 10, rows: 2, scrollback: 6 }); });
    afterEach(() => terminal.dispose());

    function head(): IMarker {
      return terminal.registerMarker(-terminal.buffer.ybase - terminal.buffer.y);
    }

    function contents(): string[] {
      const lines = terminal.buffer.lines;
      return Array.from({ length: lines.length }, (_, index) => lines.get(index)!.translateToString(true));
    }

    it('supports the public scrollback operations with default API options', async () => {
      const api = new Terminal({ cols: 10, rows: 2, scrollback: 6 });
      try {
        await new Promise<void>(resolve => api.write('A\r\nB\r\nC', resolve));
        assert.equal(api.normalScrollbackRowsAdded, 1);
        api.setScrollbackViewport({ getRange: () => ({ rows: 6, offset: 3 }), requestPage: () => {} });
        const marker = api.registerMarker(-api.buffer.normal.baseY - api.buffer.normal.cursorY);
        assert.equal(await api.editScrollback([row('P')], { columns: 10, direction: 'older', head: marker }), 'inserted');
        api.scrollToTop();
        assert.isTrue(api.setScrollbackWindowActive(true));
        assert.equal(await api.replaceScrollback([row('Q'), row('R')], { columns: 10, viewport: 0 }), 'inserted');
        await api.clearScrollback();
        assert.equal(api.buffer.normal.baseY, 0);
        assert.equal(api.buffer.normal.getLine(0)?.translateToString(true), 'B');
      } finally {
        api.dispose();
      }
    });

    it('counts normal output scrolling during writes and preserves the count across reset', async () => {
      const api = new Terminal({ cols: 4, rows: 3, scrollback: 3 });
      const writeCount = (data: string): Promise<number> => new Promise(resolve => {
        api.write(data, () => resolve(api.normalScrollbackRowsAdded));
      });
      try {
        assert.equal(api.normalScrollbackRowsAdded, 0);
        assert.equal(await writeCount('a\r\nb\r\ncdefg'), 1); // Soft wrap at the bottom.
        assert.equal(await writeCount('\r\nd\r\ne\r\nf'), 4); // Includes a trimmed row.
        api.scrollToTop();
        assert.isTrue(api.setScrollbackWindowActive(true));
        assert.equal(await writeCount('\r\ng\r\nh'), 6);
        assert.equal(api.buffer.normal.baseY, 3);
        assert.equal(await writeCount('\x1b[?1049h\r\n\r\n\r\n\x1b[?1049l'), 6);
        assert.equal(await writeCount('\x1b[2;3r\x1b[3;1H\n'), 6); // Scroll within margins.
        assert.equal(await writeCount('\x1b[r\x1b[L\x1b[M'), 6); // Insert and delete lines.
        api.resize(2, 3);
        api.reset();
        assert.equal(api.normalScrollbackRowsAdded, 6);
        assert.equal(await writeCount('\n\n\n'), 7);
      } finally {
        api.dispose();
      }
    });

    it('prepends through ITerminal and preserves markers, viewport and saved cursor', async () => {
      const core: ITerminal = terminal;
      await terminal.writeP('A\r\nB\x1b7\r\nC');
      core.scrollToTop();
      const marker = head();
      assert.equal(await core.editScrollback([{ cells: [{ text: '文', width: 2 }] }], { columns: 10, direction: 'older', head: marker }), 'inserted');
      assert.deepEqual(contents(), ['文', 'A', 'B', 'C']);
      assert.equal(terminal.buffer.lines.get(0)!.getWidth(1), 0);
      assert.deepEqual([marker.line, core.buffer.ydisp, core.buffer.ybase], [1, 1, 2]);
      await terminal.writeP('\x1b8!');
      assert.deepEqual(contents(), ['文', 'A', 'B!', 'C']);
    });

    it('leaves rows unchanged on stale anchors, invalid pages and insufficient capacity', async () => {
      await terminal.writeP('A\r\nB\r\nC');
      const anchor = { columns: 10, direction: 'older', head: head() } as const;
      assert.equal(await terminal.editScrollback([row('X')], { ...anchor, columns: 9 }), 'stale');
      assert.equal(await terminal.editScrollback([], anchor), 'invalid');
      assert.equal(await terminal.editScrollback([row('A'), row('\x1b')], anchor), 'invalid');
      assert.equal(await terminal.editScrollback(Array(6).fill(row('X')), anchor), 'capacity');
      assert.deepEqual(contents(), ['A', 'B', 'C']);
      assert.equal(anchor.head.line, 0);
    });

    it('rejects malformed page shapes without changing the resident rows', async () => {
      await terminal.writeP('A\r\nB\r\nC');
      const anchor = { columns: 10, direction: 'older', head: head() } as const;
      const malformedPages = [
        null,
        {},
        [null, row('D')],
        [{ cells: null }, row('D')],
        [{ cells: [null] }, row('D')],
        [row('D'), { cells: [{ text: 'X', width: 1, foreground: null }] }],
        [row('D'), { cells: [{ text: 'X', width: 1, bold: 'yes' }] }]
      ];
      for (const page of malformedPages as unknown as ReadonlyArray<ReadonlyArray<IScrollbackRow>>) {
        assert.equal(await terminal.editScrollback(page, anchor), 'invalid');
        assert.equal(await terminal.replaceScrollback(page, { columns: 10, viewport: 0 }), 'invalid');
        assert.deepEqual(contents(), ['A', 'B', 'C']);
        assert.equal(anchor.head.line, 0);
      }
    });

    it('resumes retaining live rows after the scrollback capacity changes while detached', async () => {
      const api = new Terminal({ cols: 10, rows: 2, scrollback: 5 });
      const write = (data: string): Promise<void> => new Promise(resolve => api.write(data, resolve));
      try {
        await write('A\r\nB\r\nC\r\nD');
        api.scrollToTop();
        assert.isTrue(api.setScrollbackWindowActive(true));
        api.options.scrollback = 0;
        api.options.scrollback = 5;
        await write('\r\nE\r\nF\r\nG');
        const normal = api.buffer.normal;
        assert.equal(normal.baseY, 3);
        assert.deepEqual(Array.from({ length: normal.length }, (_, i) => normal.getLine(i)?.translateToString(true)), ['C', 'D', 'E', 'F', 'G']);
      } finally {
        api.dispose();
      }
    });

    it('replaces history repeatedly, preserving live input, markers and the saved cursor', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD\x1b7');
      const archived = head();
      const live = terminal.registerMarker(0);
      const options = { columns: 10, viewport: 1 };
      assert.equal(await terminal.replaceScrollback([row('X'), row('Y')], options), 'invalid');
      assert.equal(await terminal.replaceScrollback(Array(7).fill(row('X')), options), 'capacity');
      assert.deepEqual(contents(), ['A', 'B', 'C', 'D']);

      const core: ITerminal = terminal;
      assert.equal(await core.replaceScrollback([row('P'), row('Q'), row('R')], options), 'inserted');
      assert.deepEqual(contents(), ['P', 'Q', 'R', 'C', 'D']);
      assert.isTrue(archived.isDisposed);
      assert.deepEqual([terminal.buffer.ydisp, terminal.buffer.ybase, live.line], [1, 3, 4]);

      const input: string[] = [];
      terminal.onData(data => input.push(data));
      terminal.input('k');
      const pending = terminal.writeP('\x1b[1;1H!\x1b8?');
      const next = terminal.replaceScrollback([row('X'), row('Y')], { ...options, viewport: 0 });
      await pending;
      assert.equal(await next, 'inserted');
      assert.deepEqual(input, ['k']);
      assert.deepEqual(contents(), ['X', 'Y', '!', 'D?']);
      assert.deepEqual([terminal.buffer.ydisp, terminal.buffer.ybase, live.line], [0, 2, 3]);

      assert.equal(await core.replaceScrollback([], { ...options, viewport: 0 }), 'inserted');
      assert.deepEqual(contents(), ['!', 'D?']);
      assert.deepEqual([terminal.buffer.ydisp, terminal.buffer.ybase, live.line], [0, 0, 1]);
      await terminal.writeP('\r\nE');
      assert.deepEqual(contents(), ['!', 'D?', 'E']);
      assert.equal(terminal.buffer.ydisp, 1);
    });

    it('cancels a queued replacement across a resize even if the original size returns', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD');
      let release!: (handled: boolean) => void;
      let started!: () => void;
      const ready = new Promise<void>(resolve => { started = resolve; });
      terminal.registerOscHandler(1337, () => new Promise<boolean>(resolve => { release = resolve; started(); }));
      terminal.write('\x1b]1337;pause\x07');
      await ready;
      const options = { columns: 10, viewport: 0 };
      const replacement = terminal.replaceScrollback([row('P'), row('Q')], options);
      terminal.resize(10, 3);
      terminal.resize(10, 2);
      assert.equal(await replacement, 'stale');
      assert.equal(await terminal.replaceScrollback([row('X'), row('Y')], options), 'stale');
      const pending = terminal.writeP('!');
      release(true);
      await pending;
      assert.deepEqual(contents(), ['A', 'B', 'C', 'D!']);
      assert.equal(await terminal.replaceScrollback([row('X'), row('Y')], options), 'inserted');
      assert.deepEqual(contents(), ['X', 'Y', 'C', 'D!']);
    });

    it('allows a complete large viewport only for replacement and bounds its lookbehind', async () => {
      terminal.optionsService.options.scrollback = 600;
      terminal.resize(512, 256);
      const line = { cells: Array.from({ length: terminal.cols }, () => ({ text: 'x', width: 1 as const })) };
      const page = Array<IScrollbackRow>(260).fill(line);
      const options = { columns: terminal.cols, viewport: 4 };
      assert.equal(await terminal.editScrollback(page, { columns: terminal.cols, direction: 'older', head: head() }), 'invalid');
      assert.equal(await terminal.replaceScrollback(Array<IScrollbackRow>(513).fill(line), options), 'invalid');
      assert.equal(await terminal.replaceScrollback(page, options), 'inserted');
      assert.deepEqual([terminal.buffer.ydisp, terminal.buffer.ybase], [4, 260]);
      assert.equal(terminal.buffer.lines.get(259)?.translateToString(true), 'x'.repeat(512));
    });

    it('clears history between writes without affecting a partial parser sequence or live markers', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD\x1b7');
      const archived = head();
      const live = terminal.registerMarker(0);
      terminal.write('!\x1b[31');
      const cleared = terminal.clearScrollback();
      const after = terminal.writeP('m?\r\nE');

      await cleared;
      await after;
      assert.deepEqual(contents(), ['C', 'D!?', 'E']);
      assert.equal(terminal.buffer.lines.get(1)?.loadCell(2, new CellData()).getFgColor(), 1);
      assert.isTrue(archived.isDisposed);
      assert.equal(live.line, 1);
      assert.equal(terminal.buffer.savedY, 1);
      assert.equal(terminal.buffer.ydisp, 1);
    });

    it('clears detached normal history while leaving the alternate screen visible', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD');
      terminal.scrollToTop();
      assert.isTrue(terminal.setScrollbackWindowActive(true));
      await terminal.writeP('\x1b[?1049h\x1b[1;1HX\r\nY');
      assert.deepEqual(contents(), ['X', 'Y']);
      await terminal.clearScrollback();
      assert.deepEqual(contents(), ['X', 'Y']);
      assert.equal(terminal.buffers.normal.ybase, 0);
      await terminal.writeP('\x1b[?1049l');
      assert.deepEqual(contents(), ['C', 'D']);
      await terminal.writeP('!');
      assert.deepEqual(contents(), ['C', 'D!']);
    });

    it('rejects a queued clear when the terminal is disposed', async () => {
      const clearing = terminal.clearScrollback();
      terminal.dispose();
      await clearing.then(
        () => assert.fail('Disposed terminal fulfilled a queued scrollback clear'),
        (error: unknown) => assert.instanceOf(error, Error)
      );
    });

    it('pages both ways around visible rows while input and output use the live screen', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD\r\nE\r\nF');
      assert.isFalse(terminal.setScrollbackWindowActive(true));
      terminal.scrollToTop();
      assert.isTrue(terminal.setScrollbackWindowActive(true));
      const marker = head();
      const removed = terminal.registerMarker(-2);
      const options = { columns: 10, direction: 'older', discard: 1 } as const;
      assert.equal(await terminal.editScrollback([row('0')], options), 'inserted');
      assert.deepEqual(contents(), ['0', 'A', 'B', 'C', 'E', 'F']);
      assert.isTrue(removed.isDisposed);
      assert.equal(marker.line, 1);
      assert.equal(terminal.buffer.ydisp, 1);

      const input: string[] = [];
      terminal.onData(data => input.push(data));
      terminal.input('q');
      await terminal.writeP('\r\nG\r\nH');
      assert.deepEqual(input, ['q']);
      assert.deepEqual(contents(), ['0', 'A', 'B', 'C', 'G', 'H']);
      assert.equal(terminal.buffer.ydisp, 2);

      assert.equal(await terminal.editScrollback([row('D')], { ...options, direction: 'newer' }), 'inserted');
      assert.deepEqual(contents(), ['A', 'B', 'C', 'D', 'G', 'H']);
      assert.equal(terminal.buffer.ydisp, 1);
      assert.equal(marker.line, 0);
      assert.isTrue(terminal.setScrollbackWindowActive(false));
      terminal.scrollToBottom();
      await terminal.writeP('\r\nI');
      assert.equal(terminal.buffer.ydisp, terminal.buffer.ybase);
      assert.deepEqual(contents(), ['A', 'B', 'C', 'D', 'G', 'H', 'I']);
    });

    it('publishes the complete edit before discarded marker callbacks can clear the terminal', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD\r\nE\r\nF');
      terminal.scrollToTop();
      assert.isTrue(terminal.setScrollbackWindowActive(true));

      const retained = head();
      const removed = terminal.registerMarker(-2);
      let state: { lines: string[], base: number, viewport: number, retained: number } | undefined;
      removed.onDispose(() => {
        state = { lines: contents(), base: terminal.buffer.ybase, viewport: terminal.buffer.ydisp, retained: retained.line };
        terminal.clear();
      });
      const options = { columns: 10, direction: 'older', discard: 1 } as const;
      assert.equal(await terminal.editScrollback([row('0'), row('1')], options), 'inserted');
      assert.deepEqual(state, { lines: ['0', '1', 'A', 'B', 'C', 'E', 'F'], base: 5, viewport: 2, retained: 2 });
      assert.deepEqual(contents(), ['F', '']);
      assert.equal(terminal.buffer.ybase, 0);
    });

    it('accepts newer archive pages with a wrapped live row beyond the archive', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD\r\nE\r\nF');
      terminal.scrollToLine(1);
      assert.isTrue(terminal.setScrollbackWindowActive(true));
      await terminal.writeP('\r\n0123456789abcdefghijK');
      assert.isTrue(terminal.buffer.lines.get(terminal.buffer.ybase)!.isWrapped);

      const options = { columns: 10, direction: 'newer', discard: 1 } as const;
      assert.equal(await terminal.editScrollback([row('E')], options), 'inserted');
      assert.deepEqual(contents(), ['B', 'C', 'D', 'E', 'abcdefghij', 'K']);
      assert.equal(terminal.buffer.ydisp, 0);
    });

    it('follows live markers while output scrolls under a detached archive', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD\r\nE\r\nF');
      terminal.scrollToTop();
      assert.isTrue(terminal.setScrollbackWindowActive(true));
      const archive = head();
      const removed = terminal.registerMarker(-1);
      const live = terminal.registerMarker(0);
      await terminal.writeP('\r\nG');
      assert.isTrue(removed.isDisposed);
      assert.equal(live.line, 4);
      assert.equal(archive.line, 0);
      assert.deepEqual(contents(), ['A', 'B', 'C', 'D', 'F', 'G']);
    });

    it('keeps a normal history window detached when clearing the alternate screen', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD');
      terminal.scrollToTop();
      assert.isTrue(terminal.setScrollbackWindowActive(true));
      await terminal.writeP('\x1b[?1049hX');
      terminal.clear();
      await terminal.writeP('\x1b[?1049l\x1b[2;1H\r\nE');
      assert.deepEqual(contents(), ['A', 'B', 'D', 'E']);
      assert.equal(terminal.buffer.ydisp, 0);
    });

    it('keeps the normal history window detached after ED3 in the alternate screen', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD');
      terminal.scrollToTop();
      assert.isTrue(terminal.setScrollbackWindowActive(true));
      await terminal.writeP('\x1b[?1049hX');
      const alternate = contents();
      await terminal.writeP('\x1b[3J');
      assert.deepEqual(contents(), alternate);
      await terminal.writeP('\x1b[?1049l\x1b[2;1H\r\nE');
      assert.deepEqual(contents(), ['A', 'B', 'D', 'E']);
      assert.equal(terminal.buffer.ydisp, 0);
    });

    it('keeps alternate-screen writes separate and drops the archive before normal-buffer reflow', async () => {
      await terminal.writeP('A\r\nB\r\nC\r\nD');
      terminal.scrollToTop();
      assert.isTrue(terminal.setScrollbackWindowActive(true));
      const marker = head();
      await terminal.writeP('\x1b[?1049hX\r\nY\r\nZ');
      const options = { columns: 10, direction: 'older', discard: 0 } as const;
      assert.equal(await terminal.editScrollback([row('0')], options), 'stale');
      assert.deepEqual(contents(), ['Y', 'Z']);
      await terminal.writeP('\x1b[?1049l');
      assert.deepEqual(contents(), ['A', 'B', 'C', 'D']);
      terminal.resize(11, 2);
      assert.isTrue(marker.isDisposed);
      assert.deepEqual(contents(), ['C', 'D']);
      assert.deepEqual([terminal.buffer.ydisp, terminal.buffer.ybase], [0, 0]);
      await terminal.writeP('\r\nE');
      assert.deepEqual(contents(), ['C', 'D', 'E']);
    });

    it('keeps the current viewport and wrap boundaries intact on a rejected shift', async () => {
      await terminal.writeP('0123456789B\r\nC\r\nD\r\nE\r\nF');
      terminal.scrollToTop();
      assert.isTrue(terminal.setScrollbackWindowActive(true));
      const options = { columns: 10, direction: 'newer', discard: 1 } as const;
      assert.equal(await terminal.editScrollback([row('X')], options), 'stale');
      terminal.scrollToLine(1);
      assert.isTrue(terminal.buffer.lines.get(1)!.isWrapped);
      assert.equal(await terminal.editScrollback([row('X')], options), 'invalid');
      assert.deepEqual(contents(), ['0123456789', 'B', 'C', 'D', 'E', 'F']);
      assert.equal(terminal.buffer.ydisp, 1);
    });

    it('releases an aborted page while reserving its queue slot until the parser resumes', async () => {
      await terminal.writeP('A\r\nB\r\nC');
      let release!: (handled: boolean) => void;
      let started!: () => void;
      const ready = new Promise<void>(resolve => { started = resolve; });
      terminal.registerOscHandler(1337, () => new Promise<boolean>(resolve => { release = resolve; started(); }));
      terminal.write('\x1b]1337;pause\x07');
      await ready;
      const controller = new AbortController();
      const anchor = { columns: 10, direction: 'older', head: head() } as const;
      const first = terminal.editScrollback([row('X')], { ...anchor, signal: controller.signal });
      assert.equal(await terminal.editScrollback([row('Y')], anchor), 'stale');
      controller.abort();
      assert.equal(await first, 'stale');
      assert.equal(await terminal.editScrollback([row('Y')], anchor), 'stale');
      const continuation = terminal.writeP('');
      release(true);
      await continuation;
      assert.equal(await terminal.editScrollback([row('Z')], anchor), 'inserted');
      assert.deepEqual(contents(), ['Z', 'A', 'B', 'C']);
    });

    it('cancels a page at resize and preserves writes behind a paused parser', async () => {
      terminal.resize(10, 3);
      await terminal.writeP('first\r\nsecond\r\nthird\r\nfourth');
      const { ybase, y } = terminal.buffer;
      const head = terminal.registerMarker(-ybase - y);
      let releaseHandler!: (value: boolean) => void;
      terminal.registerOscHandler(1337, () => new Promise<boolean>(resolve => { releaseHandler = resolve; }));
      terminal.write('\x1b]1337;pause\x07');
      const page = terminal.editScrollback([{ cells: [{ text: 'P', width: 1 }] }], { columns: 10, direction: 'older', head });
      const tail = terminal.writeP('!');
      terminal.resize(9, 3);

      assert.equal(await page, 'stale');
      assert.equal(head.line, 0);
      releaseHandler(true);
      await tail;
      assert.equal(terminal.buffer.lines.get(0)?.translateToString(true), 'first');
      assert.equal(terminal.buffer.lines.get(3)?.translateToString(true), 'fourth!');
    });
  });

  // FIXME: move to common/CoreTerminal.test once the trimming is moved over
  describe('marker lifecycle', () => {
    // create a 10x5 terminal with markers on every line
    // to test marker lifecycle under various terminal actions
    let markers: IMarker[];
    let disposeStack: IMarker[];
    let term: TestTerminal;
    beforeEach(async () => {
      term = new TestTerminal({});
      markers = [];
      disposeStack = [];
      term.optionsService.options.scrollback = 1;
      term.resize(10, 5);
      markers.push(term.buffers.active.addMarker(term.buffers.active.y));
      await term.writeP('\x1b[r0\r\n');
      markers.push(term.buffers.active.addMarker(term.buffers.active.y));
      await term.writeP('1\r\n');
      markers.push(term.buffers.active.addMarker(term.buffers.active.y));
      await term.writeP('2\r\n');
      markers.push(term.buffers.active.addMarker(term.buffers.active.y));
      await term.writeP('3\r\n');
      markers.push(term.buffers.active.addMarker(term.buffers.active.y));
      await term.writeP('4');
      for (let i = 0; i < markers.length; ++i) {
        const marker = markers[i];
        marker.onDispose(() => disposeStack.push(marker));
      }
    });
    it('initial', () => {
      assert.deepEqual(markers.map(m => m.line), [0, 1, 2, 3, 4]);
    });
    it('should dispose on normal trim off the top', async () => {
      // moves top line into scrollback
      await term.writeP('\n');
      assert.deepEqual(disposeStack, []);
      // trims first marker
      await term.writeP('\n');
      assert.deepEqual(disposeStack, [markers[0]]);
      // trims second marker
      await term.writeP('\n');
      assert.deepEqual(disposeStack, [markers[0], markers[1]]);
      // trimmed marker objs should be disposed
      assert.deepEqual(disposeStack.map(el => el.isDisposed), [true, true]);
      // trimmed markers should contain line -1
      assert.deepEqual(disposeStack.map(el => el.line), [-1, -1]);
    });
    it('should dispose on DL', async () => {
      await term.writeP('\x1b[3;1H');  // move cursor to 0, 2
      await term.writeP('\x1b[2M');    // delete 2 lines
      assert.deepEqual(disposeStack, [markers[2], markers[3]]);
    });
    it('should dispose on IL', async () => {
      await term.writeP('\x1b[3;1H');  // move cursor to 0, 2
      await term.writeP('\x1b[2L');    // insert 2 lines
      assert.deepEqual(disposeStack, [markers[4], markers[3]]);
      assert.deepEqual(markers.map(el => el.line), [0, 1, 4, -1, -1]);
    });
    it('should dispose on resize', () => {
      term.resize(10, 2);
      assert.deepEqual(disposeStack, [markers[0], markers[1]]);
      assert.deepEqual(markers.map(el => el.line), [-1, -1, 0, 1, 2]);
    });
  });

  describe('options', () => {
    beforeEach(async () => {
      term = new TestTerminal({});
    });
    it('get options', () => {
      assert.equal(term.options.cols, 80);
      assert.equal(term.options.rows, 24);
    });
    it('set options', async () => {
      term.options.cols = 40;
      assert.equal(term.options.cols, 40);
      term.options.rows = 20;
      assert.equal(term.options.rows, 20);
    });
  });
});
