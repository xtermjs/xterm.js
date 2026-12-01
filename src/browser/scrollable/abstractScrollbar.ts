/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../Dom';
import { FastDomNode } from './fastDomNode';
import { GlobalPointerMoveMonitor } from './globalPointerMoveMonitor';
import { StandardWheelEvent } from './mouseEvent';
import { ScrollbarArrow, IScrollbarArrowOptions } from './scrollbarArrow';
import { ScrollbarState } from './scrollbarState';
import { ScrollbarVisibilityController } from './scrollbarVisibilityController';
import { Widget } from './widget';
import * as platform from '../../common/Platform';
import { INewScrollPosition, Scrollable, ScrollbarVisibility } from './scrollable';

/**
 * The orthogonal distance at which a native Windows scrollbar drag resets.
 */
const POINTER_DRAG_RESET_DISTANCE = 140;

export interface ISimplifiedPointerEvent {
  buttons: number;
  pageX: number;
  pageY: number;
}

export interface IScrollbarHost {
  handleMouseWheel(mouseWheelEvent: StandardWheelEvent): void;
  handleDragStart(): void;
  handleDragEnd(): void;
  handleScrollbarScroll?(position: INewScrollPosition, preview: boolean): boolean | Promise<void>;
}

interface IAbstractScrollbarOptions {
  lazyRender: boolean;
  host: IScrollbarHost;
  scrollbarState: ScrollbarState;
  visibility: ScrollbarVisibility;
  extraScrollbarClassName: string;
  scrollable: Scrollable;
  scrollByPage: boolean;
}

export abstract class AbstractScrollbar extends Widget {

  protected _host: IScrollbarHost;
  protected _scrollable: Scrollable;
  protected _scrollByPage: boolean;
  private _lazyRender: boolean;
  protected _scrollbarState: ScrollbarState;
  protected _visibilityController: ScrollbarVisibilityController;
  private _pointerMoveMonitor: GlobalPointerMoveMonitor;
  private _previewPosition?: number;
  private _pendingScroll?: Promise<void>;

  public domNode: FastDomNode<HTMLElement>;
  public slider!: FastDomNode<HTMLElement>;

  protected _shouldRender: boolean;

  constructor(opts: IAbstractScrollbarOptions) {
    super();
    this._lazyRender = opts.lazyRender;
    this._host = opts.host;
    this._scrollable = opts.scrollable;
    this._scrollByPage = opts.scrollByPage;
    this._scrollbarState = opts.scrollbarState;
    this._visibilityController = this._register(new ScrollbarVisibilityController(opts.visibility, 'xterm-visible xterm-scrollbar ' + opts.extraScrollbarClassName, 'xterm-invisible xterm-scrollbar ' + opts.extraScrollbarClassName));
    this._visibilityController.setIsNeeded(this._scrollbarState.isNeeded());
    this._pointerMoveMonitor = this._register(new GlobalPointerMoveMonitor());
    this._shouldRender = true;
    this.domNode = new FastDomNode(document.createElement('div'));
    this.domNode.setAttribute('role', 'presentation');
    this.domNode.setAttribute('aria-hidden', 'true');

    this._visibilityController.setDomNode(this.domNode);
    this.domNode.setPosition('absolute');

    this._register(dom.addDisposableListener(this.domNode.domNode, dom.eventType.POINTER_DOWN, (e: PointerEvent) => this._domNodePointerDown(e)));
  }

  // ----------------- creation

  /**
   * Creates the dom node for an arrow & adds it to the container
   */
  protected _createArrow(opts: IScrollbarArrowOptions): ScrollbarArrow {
    const arrow = this._register(new ScrollbarArrow(opts));
    this.domNode.domNode.appendChild(arrow.bgDomNode);
    this.domNode.domNode.appendChild(arrow.domNode);
    return arrow;
  }

  /**
   * Creates the slider dom node, adds it to the container & hooks up the events
   */
  protected _createSlider(top: number, left: number, width: number | undefined, height: number | undefined): void {
    this.slider = new FastDomNode(document.createElement('div'));
    this.slider.setClassName('xterm-slider');
    this.slider.setPosition('absolute');
    this.slider.setTop(top);
    this.slider.setLeft(left);
    if (typeof width === 'number') {
      this.slider.setWidth(width);
    }
    if (typeof height === 'number') {
      this.slider.setHeight(height);
    }
    this.slider.setLayerHinting(true);
    this.slider.setContain('strict');

    this.domNode.domNode.appendChild(this.slider.domNode);

    this._register(dom.addDisposableListener(
      this.slider.domNode,
      dom.eventType.POINTER_DOWN,
      (e: PointerEvent) => {
        if (e.button === 0) {
          e.preventDefault();
          this._sliderPointerDown(e);
        }
      }
    ));

    this._onclick(this.slider.domNode, e => {
      if (e.leftButton) {
        e.stopPropagation();
      }
    });
  }

  // ----------------- Update state

  protected _handleElementSize(visibleSize: number): boolean {
    if (this._scrollbarState.setVisibleSize(visibleSize)) {
      this._visibilityController.setIsNeeded(this._scrollbarState.isNeeded());
      this._shouldRender = true;
      if (!this._lazyRender) {
        this.render();
      }
    }
    return this._shouldRender;
  }

  protected _handleElementScrollSize(elementScrollSize: number): boolean {
    if (this._scrollbarState.setScrollSize(elementScrollSize)) {
      this._visibilityController.setIsNeeded(this._scrollbarState.isNeeded());
      this._shouldRender = true;
      if (!this._lazyRender) {
        this.render();
      }
    }
    return this._shouldRender;
  }

  protected _handleElementScrollPosition(elementScrollPosition: number): boolean {
    if (this._scrollbarState.setScrollPosition(elementScrollPosition)) {
      this._visibilityController.setIsNeeded(this._scrollbarState.isNeeded());
      this._shouldRender = true;
      if (!this._lazyRender) {
        this.render();
      }
    }
    return this._shouldRender;
  }

  // ----------------- rendering

  public beginReveal(): void {
    this._visibilityController.setShouldBeVisible(true);
  }

  public beginHide(): void {
    this._visibilityController.setShouldBeVisible(false);
  }

  public render(): void {
    if (!this._shouldRender) {
      return;
    }
    this._shouldRender = false;

    this._renderDomNode(this._scrollbarState.getRectangleLargeSize(), this._scrollbarState.getRectangleSmallSize());
    this._updateSlider(this._scrollbarState.getSliderSize(), this._scrollbarState.getArrowSize() + this._displayedSliderPosition());
  }
  // ----------------- DOM events

  private _domNodePointerDown(e: PointerEvent): void {
    if (e.target !== this.domNode.domNode) {
      return;
    }
    this._handlePointerDown(e);
  }

  public delegatePointerDown(e: PointerEvent): void {
    const domTop = this.domNode.domNode.getClientRects()[0].top;
    const sliderStart = domTop + this._displayedSliderPosition();
    const sliderStop = sliderStart + this._scrollbarState.getSliderSize();
    const pointerPos = this._sliderPointerPosition(e);
    if (sliderStart <= pointerPos && pointerPos <= sliderStop) {
      if (e.button === 0) {
        e.preventDefault();
        this._sliderPointerDown(e);
      }
    } else {
      this._handlePointerDown(e);
    }
  }

  private _handlePointerDown(e: PointerEvent): void {
    let offsetX: number;
    let offsetY: number;
    if (e.target === this.domNode.domNode && typeof e.offsetX === 'number' && typeof e.offsetY === 'number') {
      offsetX = e.offsetX;
      offsetY = e.offsetY;
    } else {
      const domNodePosition = dom.getDomNodePagePosition(this.domNode.domNode);
      offsetX = e.pageX - domNodePosition.left;
      offsetY = e.pageY - domNodePosition.top;
    }

    const offset = this._pointerDownRelativePosition(offsetX, offsetY);
    this._setDesiredScrollPositionNow(
      this._scrollByPage
        ? this._scrollbarState.getDesiredScrollPositionFromOffsetPaged(offset)
        : this._scrollbarState.getDesiredScrollPositionFromOffset(offset),
      e.button === 0
    );

    if (e.button === 0) {
      e.preventDefault();
      this._sliderPointerDown(e);
    }
  }

  private _sliderPointerDown(e: PointerEvent): void {
    if (!e.target || !(e.target instanceof Element)) {
      return;
    }
    const initialPointerPosition = this._sliderPointerPosition(e);
    const initialPointerOrthogonalPosition = this._sliderOrthogonalPointerPosition(e);
    const initialScrollbarState = this._scrollbarState.clone();
    if (this._previewPosition !== undefined) {
      initialScrollbarState.setScrollPosition(this._previewPosition);
    }
    let target = this._pendingScroll ? undefined : this._previewPosition;
    const scrollPositionAt = (event: PointerEvent): number =>
      initialScrollbarState.getDesiredScrollPositionFromDelta(this._sliderPointerPosition(event) - initialPointerPosition);
    const windowsResetAt = (event: PointerEvent): number | undefined => {
      const orthogonalDelta = Math.abs(this._sliderOrthogonalPointerPosition(event) - initialPointerOrthogonalPosition);
      return platform.isWindows && orthogonalDelta > POINTER_DRAG_RESET_DISTANCE
        ? initialScrollbarState.getScrollPosition()
        : undefined;
    };
    this.slider.toggleClassName('xterm-active', true);

    this._pointerMoveMonitor.startMonitoring(
      e.target,
      e.pointerId,
      e.buttons,
      event => {
        target = this._setDesiredScrollPositionNow(scrollPositionAt(event), true, windowsResetAt(event));
      },
      release => {
        this.slider.toggleClassName('xterm-active', false);
        this._host.handleDragEnd();
        if (release && (target !== undefined || this._sliderPointerPosition(release) !== initialPointerPosition)) {
          // A logical preview owns the entire drag, even if the release lands
          // on a loaded row that can scroll without a provider request.
          this._setDesiredScrollPositionNow(scrollPositionAt(release), false, target === undefined ? windowsResetAt(release) : undefined);
        } else if (target !== undefined) {
          this._setPreviewPosition(undefined);
        }
      }
    );

    this._host.handleDragStart();
  }

  private _setDesiredScrollPositionNow(position: number, preview: boolean = false, nativePosition: number = position): number | undefined {
    const desiredScrollPosition: INewScrollPosition = {};
    this.writeScrollPosition(desiredScrollPosition, position);
    const handled = this._host.handleScrollbarScroll?.(desiredScrollPosition, preview);
    const pending = handled && typeof handled !== 'boolean' ? handled : undefined;
    this._pendingScroll = pending;
    this._setPreviewPosition(handled && (preview || pending) ? this._scrollbarState.limitScrollPosition(position) : undefined);

    if (pending) {
      const finish = (): void => {
        if (this._pendingScroll === pending) {
          this._pendingScroll = undefined;
          this._setPreviewPosition(undefined);
        }
      };
      void pending.then(finish, finish);
    } else if (!handled) {
      if (nativePosition !== position) {
        this.writeScrollPosition(desiredScrollPosition, nativePosition);
      }
      this._scrollable.setScrollPositionNow(desiredScrollPosition);
    }
    return this._previewPosition;
  }

  private _setPreviewPosition(position: number | undefined): void {
    if (this._previewPosition !== position) {
      this._previewPosition = position;
      this._shouldRender = true;
      this.render();
    }
  }

  private _displayedSliderPosition(): number {
    return this._previewPosition === undefined
      ? this._scrollbarState.getSliderPosition()
      : this._scrollbarState.getSliderPositionForScrollPosition(this._previewPosition);
  }

  public updateScrollbarSize(scrollbarSize: number): void {
    this._updateScrollbarSize(scrollbarSize);
    this._scrollbarState.setScrollbarSize(scrollbarSize);
    this._shouldRender = true;
    if (!this._lazyRender) {
      this.render();
    }
  }

  public isNeeded(): boolean {
    return this._scrollbarState.isNeeded();
  }

  // ----------------- Overwrite these

  protected abstract _renderDomNode(largeSize: number, smallSize: number): void;
  protected abstract _updateSlider(sliderSize: number, sliderPosition: number): void;

  protected abstract _pointerDownRelativePosition(offsetX: number, offsetY: number): number;
  protected abstract _sliderPointerPosition(e: ISimplifiedPointerEvent): number;
  protected abstract _sliderOrthogonalPointerPosition(e: ISimplifiedPointerEvent): number;
  protected abstract _updateScrollbarSize(size: number): void;

  public abstract writeScrollPosition(target: INewScrollPosition, scrollPosition: number): void;
}
