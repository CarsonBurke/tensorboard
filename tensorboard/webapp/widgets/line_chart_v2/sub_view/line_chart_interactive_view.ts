/* Copyright 2020 The TensorFlow Authors. All Rights Reserved.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
==============================================================================*/
import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
  ConnectedPosition,
  Overlay,
  RepositionScrollStrategy,
} from '@angular/cdk/overlay';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
  Injectable,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  TemplateRef,
  ViewChild,
} from '@angular/core';
import {
  BehaviorSubject,
  fromEvent,
  merge,
  Observable,
  of,
  Subject,
  timer,
} from 'rxjs';
import {
  distinctUntilChanged,
  filter,
  map,
  shareReplay,
  switchMap,
  takeUntil,
  tap,
} from 'rxjs/operators';
import {MouseEventButtons} from '../../../util/dom';
import {ChartSyncService} from '../chart_sync_service';
import {
  DataSeries,
  DataSeriesMetadata,
  DataSeriesMetadataMap,
  Dimension,
  Extent,
  InteractionState,
  Point,
  Rect,
  Scale,
} from '../lib/public_types';
import {computeDataSeriesExtent} from '../line_chart_internal_utils';
import {getScaleRangeFromDomDim} from './chart_view_utils';
import {
  findClosestIndex,
  getProposedViewExtentOnZoom,
} from './line_chart_interactive_utils';

export interface TooltipDatum<
  Metadata extends DataSeriesMetadata = DataSeriesMetadata,
  PointDatum extends Point = Point
> {
  id: string;
  metadata: Metadata;
  closestPointIndex: number;
  dataPoint: PointDatum;
  domPoint: Point;
}

const SCROLL_ZOOM_SPEED_FACTOR = 0.01;
// Minimum horizontal drag width (px) to engage X-only auto-Y zoom.
const HORIZONTAL_ZOOM_MIN_WIDTH_PX = 12;
// Vertical drag slack (px) below which a horizontal drag auto-fits Y.
const HORIZONTAL_ZOOM_MAX_HEIGHT_PX = 18;
// Upper height cap (px) for the aspect-ratio horizontal zoom heuristic so
// deliberate 2D box drags on wide charts are never hijacked.
const HORIZONTAL_ZOOM_ASPECT_MAX_HEIGHT_PX = 36;
const HORIZONTAL_ZOOM_ASPECT_RATIO = 5;

/**
 * Inputs the cursored data is derived from. Typed against the component so a
 * renamed input cannot silently stop triggering the recompute.
 */
const CURSORED_DATA_INPUTS: Array<keyof LineChartInteractiveViewComponent> = [
  'seriesData',
  'seriesMetadataMap',
  'viewExtent',
  'xScale',
  'yScale',
  'domDim',
];

export function scrollStrategyFactory(
  overlay: Overlay
): RepositionScrollStrategy {
  return overlay.scrollStrategies.reposition();
}

export interface TooltipTemplateContext {
  cursorLocationInDataCoord: {x: number; y: number};
  data: TooltipDatum[];
}

export type TooltipTemplate = TemplateRef<TooltipTemplateContext>;

/**
 * Shares a single pair of window keydown/keyup listeners across all mounted
 * charts (instead of 2 Zone-patched listeners per chart). Listeners are
 * attached outside Angular's zone and automatically torn down when the last
 * subscriber unsubscribes via `refCount: true`.
 */
@Injectable({providedIn: 'root'})
export class PanModifierKeyService {
  readonly specialKeyPressed$: Observable<boolean>;

  constructor(ngZone: NgZone) {
    this.specialKeyPressed$ = new Observable<boolean>((subscriber) => {
      return ngZone.runOutsideAngular(() => {
        const sub = merge(
          fromEvent<KeyboardEvent>(window, 'keydown', {passive: true}).pipe(
            map((event) => Boolean(event.shiftKey || event.altKey))
          ),
          fromEvent<KeyboardEvent>(window, 'keyup', {passive: true}).pipe(
            map((event) => Boolean(event.shiftKey || event.altKey))
          ),
          fromEvent<FocusEvent>(window, 'blur', {passive: true}).pipe(
            map(() => false)
          )
        )
          .pipe(distinctUntilChanged())
          .subscribe(subscriber);
        return () => sub.unsubscribe();
      });
    }).pipe(shareReplay({bufferSize: 1, refCount: true}));
  }
}

@Component({
  standalone: false,
  selector: 'line-chart-interactive-view',
  templateUrl: './line_chart_interactive_view.ng.html',
  styleUrls: ['./line_chart_interactive_view.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: RepositionScrollStrategy,
      useFactory: scrollStrategyFactory,
      deps: [Overlay],
    },
  ],
})
export class LineChartInteractiveViewComponent
  implements OnChanges, OnDestroy, AfterViewInit
{
  @ViewChild('dots', {static: true, read: ElementRef})
  dotsContainer!: ElementRef<SVGElement>;

  @ViewChild(CdkConnectedOverlay)
  overlay!: CdkConnectedOverlay;

  @Input()
  seriesData!: DataSeries[];

  @Input()
  seriesMetadataMap!: DataSeriesMetadataMap;

  @Input()
  viewExtent!: Extent;

  @Input()
  xScale!: Scale;

  @Input()
  yScale!: Scale;

  @Input()
  domDim!: Dimension;

  @Input()
  tooltipOriginEl!: CdkOverlayOrigin;

  @Input()
  tooltipTemplate?: TooltipTemplate;

  @Input() disableTooltip?: boolean;

  @Input() ignoreYOutliers: boolean = false;

  @Input() enableChartSync: boolean = false;

  @Input() chartSyncId?: symbol;

  @Output()
  onViewExtentChange = new EventEmitter<{dataExtent: Extent}>();

  @Output()
  onViewExtentReset = new EventEmitter<void>();

  @Output()
  onInteractionStateChange = new EventEmitter<InteractionState>();

  readonly InteractionState = InteractionState;

  readonly state = new BehaviorSubject<InteractionState>(InteractionState.NONE);

  // Whether alt or shiftKey is pressed down.
  specialKeyPressed: boolean = false;

  // Gray box that shows when user drags with mouse down
  zoomBoxInUiCoordinate: Rect = {x: 0, width: 0, height: 0, y: 0};
  isHorizontalDragZoom: boolean = false;
  syncedCrosshairX: number | null = null;

  readonly tooltipPositions: ConnectedPosition[] = [
    // Prefer align at bottom edge of the line chart
    {
      offsetY: 5,
      originX: 'start',
      overlayX: 'start',
      originY: 'bottom',
      overlayY: 'top',
    },
    // bottom, right aligned
    {
      offsetY: 5,
      originX: 'end',
      overlayX: 'end',
      originY: 'bottom',
      overlayY: 'top',
    },
    // Then top left
    {
      offsetY: -15,
      originX: 'start',
      overlayX: 'start',
      originY: 'top',
      overlayY: 'bottom',
    },
    // then top, right aligned
    {
      offsetY: -15,
      originX: 'end',
      overlayX: 'end',
      originY: 'top',
      overlayY: 'bottom',
    },
    // then right
    {
      offsetX: 5,
      originX: 'end',
      overlayX: 'start',
      originY: 'top',
      overlayY: 'top',
    },
    // then left
    {
      offsetX: -5,
      originX: 'start',
      overlayX: 'end',
      originY: 'top',
      overlayY: 'top',
    },
  ];

  cursorLocationInDataCoord: {x: number; y: number} | null = null;
  cursorLocation: {x: number; y: number} | null = null;
  cursoredData: TooltipDatum[] = [];
  tooltipDisplayAttached: boolean = false;

  @HostBinding('class.show-zoom-instruction')
  showZoomInstruction: boolean = false;

  private dragStartCoord: {x: number; y: number} | null = null;
  private isCursorInside = false;
  private syncedHoverDataX: number | null = null;
  // Set when an input changed while the cursored data was not observable, so
  // the recompute can be deferred until it becomes observable again.
  private cursoredDataStale = false;
  private readonly ngUnsubscribe = new Subject<void>();

  constructor(
    private readonly changeDetector: ChangeDetectorRef,
    readonly scrollStrategy: RepositionScrollStrategy,
    private readonly ngZone: NgZone,
    private readonly panModifierKeys: PanModifierKeyService,
    private readonly chartSync: ChartSyncService
  ) {}

  ngAfterViewInit() {
    this.state.pipe(takeUntil(this.ngUnsubscribe)).subscribe((state) => {
      if (state === InteractionState.NONE && this.cursoredDataStale) {
        this.updateCursoredDataAndTooltipVisibility();
      }
      this.onInteractionStateChange.emit(state);
    });
    // dblclick event cannot be prevented. Using css to disallow selecting instead.
    fromEvent<MouseEvent>(this.dotsContainer.nativeElement, 'dblclick', {
      passive: true,
    })
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe(() => {
        this.onViewExtentReset.emit();
        this.state.next(InteractionState.NONE);
        this.changeDetector.markForCheck();
      });

    this.panModifierKeys.specialKeyPressed$
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe((newState) => {
        if (newState !== this.specialKeyPressed) {
          this.specialKeyPressed = newState;
          this.changeDetector.detectChanges();
        }
      });

    fromEvent<MouseEvent>(this.dotsContainer.nativeElement, 'mousedown', {
      passive: true,
    })
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe((event) => {
        const prevState = this.state.getValue();
        const nextState = this.shouldPan(event)
          ? InteractionState.PANNING
          : InteractionState.DRAG_ZOOMING;

        // Override the dragStartCoord and zoomBox only when started to zoom.
        // For instance, if you press left button then right, drag zoom should start at
        // the left button down so the second mousedown is ignored.
        if (
          prevState === InteractionState.NONE &&
          nextState === InteractionState.DRAG_ZOOMING
        ) {
          this.dragStartCoord = {x: event.offsetX, y: event.offsetY};
          this.isHorizontalDragZoom = false;
          this.zoomBoxInUiCoordinate = {
            x: event.offsetX,
            width: 0,
            y: event.offsetY,
            height: 0,
          };
        }

        if (this.chartSyncId) {
          this.chartSync.clearHover(this.chartSyncId);
        }

        if (prevState !== nextState) {
          this.state.next(nextState);
          this.changeDetector.markForCheck();
        }
      });

    fromEvent<MouseEvent>(this.dotsContainer.nativeElement, 'mouseup', {
      passive: true,
    })
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe((event) => {
        const leftClicked =
          (event.buttons & MouseEventButtons.LEFT) === MouseEventButtons.LEFT;
        this.dragStartCoord = null;
        const wasHorizontalDragZoom = this.isHorizontalDragZoom;
        this.isHorizontalDragZoom = false;

        const zoomBox = this.zoomBoxInUiCoordinate;
        if (
          !leftClicked &&
          this.state.getValue() === InteractionState.DRAG_ZOOMING &&
          zoomBox.width > 0 &&
          (wasHorizontalDragZoom || zoomBox.height > 0)
        ) {
          const xMin = this.getDataX(zoomBox.x);
          const xMax = this.getDataX(zoomBox.x + zoomBox.width);
          let yRange: [number, number];
          if (wasHorizontalDragZoom) {
            const yExtent = computeDataSeriesExtent(
              this.seriesData,
              this.seriesMetadataMap,
              this.ignoreYOutliers,
              this.xScale.isSafeNumber,
              this.yScale.isSafeNumber,
              [xMin, xMax]
            ).y;
            yRange = yExtent ? this.yScale.niceDomain(yExtent) : this.viewExtent.y;
          } else {
            const yMin = this.getDataY(zoomBox.y + zoomBox.height);
            const yMax = this.getDataY(zoomBox.y);
            yRange = [yMin, yMax];
          }

          this.onViewExtentChange.emit({
            dataExtent: {
              x: [xMin, xMax],
              y: yRange,
            },
          });
        }
        if (this.state.getValue() !== InteractionState.NONE) {
          this.state.next(InteractionState.NONE);
          this.changeDetector.markForCheck();
        }
      });

    fromEvent<MouseEvent>(this.dotsContainer.nativeElement, 'mouseenter', {
      passive: true,
    })
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe((event) => {
        this.isCursorInside = true;
        this.syncedHoverDataX = null;
        this.syncedCrosshairX = null;
        this.updateTooltip(event);
        this.broadcastHoverLocation();
        this.changeDetector.markForCheck();
      });

    fromEvent<MouseEvent>(this.dotsContainer.nativeElement, 'mouseleave', {
      passive: true,
    })
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe((event) => {
        this.dragStartCoord = null;
        this.isHorizontalDragZoom = false;
        this.isCursorInside = false;
        if (this.chartSyncId) {
          this.chartSync.clearHover(this.chartSyncId);
        }
        this.updateTooltip(event);
        this.state.next(InteractionState.NONE);
        this.changeDetector.markForCheck();
      });

    // Run high-frequency mousemove and cross-chart crosshair updates outside
    // Angular's zone so hovering a chart only updates interactive overlays
    // instead of ticking the entire app.
    this.ngZone.runOutsideAngular(() => {
      this.chartSync.hoverState$
        .pipe(takeUntil(this.ngUnsubscribe))
        .subscribe((hover) => {
          if (
            !this.enableChartSync ||
            !hover ||
            hover.sourceId === this.chartSyncId ||
            this.isCursorInside
          ) {
            this.syncedHoverDataX = null;
            if (this.syncedCrosshairX !== null) {
              this.syncedCrosshairX = null;
              this.changeDetector.detectChanges();
            }
            return;
          }
          this.syncedHoverDataX = hover.x;
          const nextX = this.computeSyncedCrosshairX(hover.x);
          if (nextX !== this.syncedCrosshairX) {
            this.syncedCrosshairX = nextX;
            this.changeDetector.detectChanges();
          }
        });

      fromEvent<MouseEvent>(this.dotsContainer.nativeElement, 'mousemove', {
        passive: true,
      })
        .pipe(takeUntil(this.ngUnsubscribe))
        .subscribe((event) => {
          switch (this.state.getValue()) {
            case InteractionState.SCROLL_ZOOMING: {
              this.ngZone.run(() => {
                this.state.next(InteractionState.NONE);
                this.updateTooltip(event);
                this.broadcastHoverLocation();
                this.changeDetector.markForCheck();
              });
              break;
            }
            case InteractionState.NONE: {
              const wasAttached = this.tooltipDisplayAttached;
              this.updateTooltip(event);
              this.broadcastHoverLocation();
              if (this.tooltipDisplayAttached && !wasAttached) {
                // Re-enter NgZone on false -> true overlay attachment so CDK's
                // afterNextRender positioning runs on ApplicationRef.tick().
                this.ngZone.run(() => {
                  this.changeDetector.markForCheck();
                });
              } else {
                this.changeDetector.detectChanges();
              }
              break;
            }
            case InteractionState.PANNING: {
              const deltaX = -event.movementX;
              const deltaY = -event.movementY;
              const {width: domWidth, height: domHeight} = this.domDim;
              const xMin = this.getDataX(deltaX);
              const xMax = this.getDataX(domWidth + deltaX);
              const yMin = this.getDataY(domHeight + deltaY);
              const yMax = this.getDataY(deltaY);
              this.ngZone.run(() => {
                this.onViewExtentChange.emit({
                  dataExtent: {
                    x: [xMin, xMax],
                    y: [yMin, yMax],
                  },
                });
              });
              break;
            }
            case InteractionState.DRAG_ZOOMING:
              if (!this.dragStartCoord) {
                break;
              }
              const minX = Math.min(this.dragStartCoord.x, event.offsetX);
              const maxX = Math.max(this.dragStartCoord.x, event.offsetX);
              const minY = Math.min(this.dragStartCoord.y, event.offsetY);
              const maxY = Math.max(this.dragStartCoord.y, event.offsetY);
              const rawWidth = maxX - minX;
              const rawHeight = maxY - minY;
              this.isHorizontalDragZoom =
                rawWidth >= HORIZONTAL_ZOOM_MIN_WIDTH_PX &&
                (rawHeight < HORIZONTAL_ZOOM_MAX_HEIGHT_PX ||
                  (rawHeight < HORIZONTAL_ZOOM_ASPECT_MAX_HEIGHT_PX &&
                    rawWidth > rawHeight * HORIZONTAL_ZOOM_ASPECT_RATIO));
              this.zoomBoxInUiCoordinate = this.isHorizontalDragZoom
                ? {
                    x: minX,
                    width: rawWidth,
                    y: 0,
                    height: this.domDim.height,
                  }
                : {
                    x: minX,
                    width: rawWidth,
                    y: minY,
                    height: rawHeight,
                  };
              this.changeDetector.detectChanges();
              break;
          }
        });
    });

    fromEvent<WheelEvent>(this.dotsContainer.nativeElement, 'wheel', {
      passive: false,
    })
      .pipe(
        takeUntil(this.ngUnsubscribe),
        switchMap((event: WheelEvent) => {
          const shouldZoom = !event.ctrlKey && !event.shiftKey && event.altKey;
          this.showZoomInstruction = !shouldZoom;
          this.changeDetector.markForCheck();

          if (shouldZoom) {
            event.preventDefault();
            return of(event);
          }
          return timer(3000).pipe(
            tap(() => {
              this.showZoomInstruction = false;
              this.changeDetector.markForCheck();
            }),
            map(() => null)
          );
        }),
        filter((eventOrNull) => Boolean(eventOrNull))
      )
      .subscribe((eventOrNull) => {
        const event = eventOrNull!;
        this.onViewExtentChange.emit({
          dataExtent: getProposedViewExtentOnZoom(
            event,
            this.viewExtent,
            this.domDim,
            SCROLL_ZOOM_SPEED_FACTOR,
            this.xScale,
            this.yScale
          ),
        });

        if (this.state.getValue() !== InteractionState.SCROLL_ZOOMING) {
          this.state.next(InteractionState.SCROLL_ZOOMING);
          this.changeDetector.markForCheck();
        }
      });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['enableChartSync'] && !this.enableChartSync) {
      this.syncedHoverDataX = null;
      this.syncedCrosshairX = null;
    } else if (
      this.syncedHoverDataX !== null &&
      (changes['viewExtent'] || changes['xScale'] || changes['domDim'])
    ) {
      this.syncedCrosshairX = this.computeSyncedCrosshairX(
        this.syncedHoverDataX
      );
    }

    if (!CURSORED_DATA_INPUTS.some((input) => input in changes)) {
      return;
    }

    if (!this.isCursorInside) {
      // Without a cursor there is nothing to show; `cursoredData` is already
      // empty and `mouseenter` recomputes it when the cursor comes back.
      return;
    }

    if (this.state.getValue() !== InteractionState.NONE) {
      // Neither the tooltip nor the cursor dots are rendered mid-interaction,
      // while panning and zooming change `viewExtent` on every frame. Defer the
      // recompute (a bisect and two objects per series) until the interaction
      // ends; the `state` subscription above flushes it.
      this.cursoredDataStale = true;
      return;
    }

    this.updateCursoredDataAndTooltipVisibility();
  }

  ngOnDestroy() {
    if (this.chartSyncId) {
      this.chartSync.clearHover(this.chartSyncId);
    }
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  private broadcastHoverLocation(): void {
    if (
      !this.enableChartSync ||
      !this.chartSyncId ||
      !this.isCursorInside ||
      !this.cursorLocationInDataCoord
    ) {
      return;
    }
    this.chartSync.setHover(
      this.cursorLocationInDataCoord.x,
      this.chartSyncId
    );
  }

  private computeSyncedCrosshairX(dataX: number): number | null {
    if (
      !this.domDim ||
      this.domDim.width <= 0 ||
      !this.viewExtent ||
      !this.xScale ||
      !this.xScale.isSafeNumber(dataX)
    ) {
      return null;
    }
    const domX = this.getDomX(dataX);
    if (!Number.isFinite(domX) || domX < 0 || domX > this.domDim.width) {
      return null;
    }
    return domX;
  }

  private shouldPan(event: MouseEvent | KeyboardEvent): boolean {
    const specialKeyEngaged = event.shiftKey || event.altKey;

    if (event instanceof KeyboardEvent) {
      return specialKeyEngaged;
    }

    const leftClicked =
      (event.buttons & MouseEventButtons.LEFT) === MouseEventButtons.LEFT;
    const middleClicked =
      (event.buttons & MouseEventButtons.MIDDLE) === MouseEventButtons.MIDDLE;

    // Ignore right/forward/back clicks.
    if (!leftClicked && !middleClicked) return false;
    // At this point, either left or middle is clicked, but if both are clicked, left
    // takes precedence.
    return (middleClicked && !leftClicked) || specialKeyEngaged;
  }

  trackBySeriesName(index: number, datum: TooltipDatum) {
    return datum.id;
  }

  getDomX(uiCoord: number): number {
    return this.xScale.forward(
      this.viewExtent.x,
      getScaleRangeFromDomDim(this.domDim, 'x'),
      uiCoord
    );
  }

  private getDataX(uiCoord: number): number {
    return this.xScale.reverse(
      this.viewExtent.x,
      getScaleRangeFromDomDim(this.domDim, 'x'),
      uiCoord
    );
  }

  getDomY(uiCoord: number): number {
    return this.yScale.forward(
      this.viewExtent.y,
      getScaleRangeFromDomDim(this.domDim, 'y'),
      uiCoord
    );
  }

  private getDataY(uiCoord: number): number {
    return this.yScale.reverse(
      this.viewExtent.y,
      getScaleRangeFromDomDim(this.domDim, 'y'),
      uiCoord
    );
  }

  shouldRenderTooltipPoint(point: Point | null): boolean {
    return point !== null && !isNaN(point.x) && !isNaN(point.y);
  }

  private updateTooltip(event: MouseEvent) {
    this.cursorLocationInDataCoord = {
      x: this.getDataX(event.offsetX),
      y: this.getDataY(event.offsetY),
    };
    this.cursorLocation = {
      x: event.offsetX,
      y: event.offsetY,
    };
    this.updateCursoredDataAndTooltipVisibility();
  }

  onTooltipDisplayDetached() {
    this.tooltipDisplayAttached = false;
  }

  private updateCursoredDataAndTooltipVisibility() {
    this.cursoredDataStale = false;
    const cursorLoc = this.cursorLocationInDataCoord;
    if (cursorLoc === null) {
      this.cursoredData = [];
      this.tooltipDisplayAttached = false;
      return;
    }

    if (!this.isCursorInside) {
      this.cursoredData = [];
      this.tooltipDisplayAttached = false;
      return;
    }

    const cursoredData: TooltipDatum[] = [];
    for (let i = 0; i < this.seriesData.length; i++) {
      const seriesDatum = this.seriesData[i];
      if (seriesDatum.points.length === 0) continue;
      const metadata = this.seriesMetadataMap[seriesDatum.id];
      if (!metadata || !metadata.visible || Boolean(metadata.aux)) continue;
      const index = findClosestIndex(seriesDatum.points, cursorLoc.x);
      const dataPoint = seriesDatum.points[index];
      cursoredData.push({
        id: seriesDatum.id,
        closestPointIndex: index,
        dataPoint,
        domPoint: {
          x: this.getDomX(dataPoint.x),
          y: this.getDomY(dataPoint.y),
        },
        metadata,
      });
    }
    this.cursoredData = cursoredData;
    this.tooltipDisplayAttached = cursoredData.length > 0;
  }
}
