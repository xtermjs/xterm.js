/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { assert } from 'chai';
import { MessageChannelTimer } from './Async';

describe('MessageChannelTimer', () => {
  let timer: MessageChannelTimer;

  beforeEach(() => {
    timer = new MessageChannelTimer();
  });

  afterEach(() => {
    timer.dispose();
  });

  it('should run the runner as a macrotask', done => {
    let ran = false;
    timer.cancelAndSet(() => {
      ran = true;
      done();
    });
    assert.isFalse(ran, 'runner must not run synchronously');
  });

  it('should only run the latest runner when rescheduled before the task runs', done => {
    const calls: number[] = [];
    timer.cancelAndSet(() => calls.push(1));
    timer.cancelAndSet(() => {
      calls.push(2);
      assert.deepEqual(calls, [2]);
      done();
    });
  });

  it('should not run a cancelled runner', done => {
    timer.cancelAndSet(() => done(new Error('cancelled runner must not run')));
    timer.cancel();
    setTimeout(done, 20);
  });

  it('should not run after dispose and should reject further scheduling', done => {
    timer.cancelAndSet(() => done(new Error('disposed runner must not run')));
    timer.dispose();
    assert.throws(() => timer.cancelAndSet(() => { }), /disposed MessageChannelTimer/);
    setTimeout(done, 20);
  });
});
