/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../Dom';
import { DisposableStore, IDisposable, toDisposable } from '../../common/Lifecycle';

type PointerMoveCallback = (event: PointerEvent) => void;
type OnStopCallback = (release?: PointerEvent) => void;

export class GlobalPointerMoveMonitor implements IDisposable {

  private readonly _hooks = new DisposableStore();
  private _pointerMoveCallback: PointerMoveCallback | null = null;
  private _onStopCallback: OnStopCallback | null = null;

  public dispose(): void {
    this.stopMonitoring(false);
    this._hooks.dispose();
  }

  public stopMonitoring(invokeStopCallback: boolean, release?: PointerEvent): void {
    if (!this.isMonitoring()) {
      return;
    }

    this._hooks.clear();
    this._pointerMoveCallback = null;
    const onStopCallback = this._onStopCallback;
    this._onStopCallback = null;

    if (invokeStopCallback && onStopCallback) {
      onStopCallback(release);
    }
  }

  public isMonitoring(): boolean {
    return !!this._pointerMoveCallback;
  }

  public startMonitoring(
    initialElement: Element,
    pointerId: number,
    initialButtons: number,
    pointerMoveCallback: PointerMoveCallback,
    onStopCallback: OnStopCallback
  ): void {
    if (this.isMonitoring()) {
      this.stopMonitoring(false);
    }
    this._pointerMoveCallback = pointerMoveCallback;
    this._onStopCallback = onStopCallback;

    try {
      initialElement.setPointerCapture(pointerId);
      this._hooks.add(toDisposable(() => {
        try {
          initialElement.releasePointerCapture(pointerId);
        } catch {
          // ignore
        }
      }));
    } catch {
      // The window can still receive events when capture is unavailable.
    }

    // Capture can be lost partway through a drag. Follow the pointer on its
    // window so a release over another element still reaches the monitor.
    const eventSource = dom.getWindow(initialElement);
    let lastMove: PointerEvent | undefined;
    this._hooks.add(dom.addDisposableListener(
      eventSource,
      dom.eventType.POINTER_MOVE,
      (e) => {
        if (e.pointerId !== pointerId) {
          return;
        }
        if (e.buttons !== initialButtons) {
          // A release outside the window may only be observable on re-entry.
          this.stopMonitoring(true, e.buttons === 0 ? lastMove : undefined);
          return;
        }

        lastMove = e;
        e.preventDefault();
        this._pointerMoveCallback!(e);
      },
      true
    ));

    this._hooks.add(dom.addDisposableListener(
      eventSource,
      dom.eventType.POINTER_UP,
      (e: PointerEvent) => {
        if (e.pointerId === pointerId) {
          this.stopMonitoring(true, e);
        }
      },
      true
    ));
    this._hooks.add(dom.addDisposableListener(
      eventSource,
      'pointercancel',
      (e: PointerEvent) => {
        if (e.pointerId === pointerId) {
          this.stopMonitoring(true);
        }
      },
      true
    ));
  }
}
