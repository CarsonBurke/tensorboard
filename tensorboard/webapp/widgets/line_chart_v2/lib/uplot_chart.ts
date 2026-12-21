/* Copyright 2026 The TensorFlow Authors. All Rights Reserved.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
==============================================================================*/

import * as uPlotModule from 'uplot';
import {
  DataSeries,
  DataSeriesMetadataMap,
  Dimension,
  Extent,
} from './internal_types';
import {Chart, ChartCallbacks, UPlotChartOptions} from './chart_types';
import {ScaleType} from './scale_types';

const MAX_POINTS_PER_PIXEL = 4;
const DIMMED_SERIES_ALPHA = 0.12;

type UPlotConstructor = {
  new (
    options: uPlotModule.Options,
    data: unknown,
    target: HTMLElement
  ): uPlotModule;
};

// uPlot is published as CommonJS (`export =`). Bazel's ESM bundler exposes
// that value as either the namespace itself or its `default` property.
const UPlot =
  (uPlotModule as unknown as {default?: UPlotConstructor}).default ??
  (uPlotModule as unknown as UPlotConstructor);

// Mode 2 keeps each series' x coordinates independent. This is important for
// TensorBoard: runs can have different sampling steps and timestamps, so
// constructing one union x-axis would multiply memory by the number of runs.
type PlotData = [null, ...Array<[number[], Array<number | null>]>];

function scaleDistribution(type: ScaleType): 1 | 3 {
  return type === ScaleType.LOG10 ? 3 : 1;
}

const monotonicXCache = new WeakMap<
  ReadonlyArray<{x: number; y: number}>,
  boolean
>();

function isMonotonicX(points: ReadonlyArray<{x: number; y: number}>): boolean {
  const cached = monotonicXCache.get(points);
  if (cached !== undefined) return cached;
  let prev = -Infinity;
  let monotonic = true;
  for (let i = 0; i < points.length; i++) {
    const x = points[i].x;
    if (!Number.isFinite(x) || x < prev) {
      monotonic = false;
      break;
    }
    prev = x;
  }
  monotonicXCache.set(points, monotonic);
  return monotonic;
}

/** First index i with points[i].x >= target (or points.length). */
function lowerBoundX(
  points: ReadonlyArray<{x: number; y: number}>,
  target: number
): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].x < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** First index i with points[i].x > target (or points.length). */
function upperBoundX(
  points: ReadonlyArray<{x: number; y: number}>,
  target: number
): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].x <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Canvas time-series chart backed by uPlot.
 *
 * Axes and interaction remain TensorBoard-owned. uPlot is used only for the
 * high-volume line rasterization, which keeps its DOM surface small and makes
 * visibility/style changes cheap.
 */
export class UPlotChart implements Chart {
  private readonly callbacks: ChartCallbacks;
  private readonly container: HTMLElement;
  private dimensions: Dimension;
  private data: DataSeries[] = [];
  private metadata: DataSeriesMetadataMap = {};
  private viewBox: Extent = {x: [0, 1], y: [0, 1]};
  private xScaleType = ScaleType.LINEAR;
  private yScaleType = ScaleType.LINEAR;
  private plot: uPlotModule | null = null;
  private disposed = false;
  private highlightedSeriesPredicate: ((seriesId: string) => boolean) | null =
    null;

  // True when any visible series exceeded the decimation budget on the last
  // build, so zooming/panning in X must re-decimate to the visible slice.
  private hasDenseVisibleSeries = false;
  // Series ids whose points were skipped in makePlotData because they were
  // hidden; flipping them visible triggers a data refresh.
  private skippedHiddenSeries = new Set<string>();

  // Batch coalescing state so metadata + data + viewBox produce 1 canvas draw.
  private batchDepth = 0;
  private pendingRecreate = false;
  private pendingSeriesSync = false;
  private pendingPreviousData: DataSeries[] | null = null;
  private pendingDataRefresh = false;
  private pendingMetadataSync = false;
  private pendingScaleUpdate = false;

  constructor(options: UPlotChartOptions) {
    this.callbacks = options.callbacks;
    this.container = options.container;
    this.dimensions = options.domDimension;
    this.recreate();
  }

  batch(fn: () => void): void {
    if (this.disposed) return;
    this.batchDepth++;
    try {
      fn();
    } finally {
      this.batchDepth--;
      if (this.batchDepth === 0) {
        this.flushBatch();
      }
    }
  }

  private flushBatch(): void {
    if (this.disposed) return;
    const recreate = this.pendingRecreate;
    const seriesSync = this.pendingSeriesSync;
    const previousData = this.pendingPreviousData;
    const dataRefresh = this.pendingDataRefresh;
    const metadataSync = this.pendingMetadataSync;
    const scaleUpdate = this.pendingScaleUpdate;

    this.pendingRecreate = false;
    this.pendingSeriesSync = false;
    this.pendingPreviousData = null;
    this.pendingDataRefresh = false;
    this.pendingMetadataSync = false;
    this.pendingScaleUpdate = false;

    if (recreate || !this.plot || this.data.length === 0) {
      if (recreate || seriesSync || dataRefresh || this.data.length === 0) {
        this.recreate();
      }
      return;
    }

    if (!seriesSync && !metadataSync && !dataRefresh && !scaleUpdate) {
      return;
    }

    this.plot.batch(() => {
      if (seriesSync && previousData) {
        this.syncPlotSeries(previousData, this.data);
      }
      if (metadataSync) {
        this.applySeriesMetadata();
      }
      if (dataRefresh) {
        this.plot!.setData(
          this.makePlotData() as unknown as uPlotModule.AlignedData,
          false
        );
      }
      if (scaleUpdate) {
        this.plot!.setScale('x', {
          min: this.viewBox.x[0],
          max: this.viewBox.x[1],
        });
        this.plot!.setScale('y', {
          min: this.viewBox.y[0],
          max: this.viewBox.y[1],
        });
      }
    });
  }

  resize(dim: Dimension): void {
    if (this.disposed) return;
    const widthChanged = this.dimensions.width !== dim.width;
    this.dimensions = dim;
    if (!this.plot) return;
    this.plot.batch(() => {
      if (widthChanged && this.hasDenseVisibleSeries) {
        this.plot!.setData(
          this.makePlotData() as unknown as uPlotModule.AlignedData,
          false
        );
      }
      this.plot!.setSize({width: dim.width, height: dim.height});
    });
  }

  setMetadata(metadataMap: DataSeriesMetadataMap): void {
    if (this.disposed) return;
    this.metadata = metadataMap;
    let revealedHiddenSeries = false;
    if (this.skippedHiddenSeries.size > 0) {
      for (const id of this.skippedHiddenSeries) {
        if (this.metadata[id]?.visible) {
          revealedHiddenSeries = true;
          break;
        }
      }
    }
    if (this.batchDepth > 0) {
      this.pendingMetadataSync = true;
      if (revealedHiddenSeries) {
        this.pendingDataRefresh = true;
      }
      return;
    }
    if (!this.plot) return;
    this.plot.batch(() => {
      this.applySeriesMetadata();
      if (revealedHiddenSeries) {
        this.plot!.setData(
          this.makePlotData() as unknown as uPlotModule.AlignedData,
          false
        );
      }
      // Style changes do not invalidate geometry. Stroke callbacks read the
      // current metadata for both lines and points on the next draw.
      this.plot!.redraw(false);
    });
  }

  setViewBox(extent: Extent): void {
    if (this.disposed) return;
    const xChanged =
      extent.x[0] !== this.viewBox.x[0] || extent.x[1] !== this.viewBox.x[1];
    this.viewBox = extent;
    if (this.batchDepth > 0) {
      this.pendingScaleUpdate = true;
      if (xChanged && this.hasDenseVisibleSeries) {
        this.pendingDataRefresh = true;
      }
      return;
    }
    if (!this.plot) return;
    this.plot.batch(() => {
      if (xChanged && this.hasDenseVisibleSeries) {
        this.plot!.setData(
          this.makePlotData() as unknown as uPlotModule.AlignedData,
          false
        );
      }
      this.plot!.setScale('x', {min: extent.x[0], max: extent.x[1]});
      this.plot!.setScale('y', {min: extent.y[0], max: extent.y[1]});
    });
  }

  setData(data: DataSeries[]): void {
    if (this.disposed) return;
    const previousData = this.data;
    this.data = data;
    if (this.batchDepth > 0) {
      if (!this.plot || data.length === 0) {
        this.pendingRecreate = true;
      } else {
        if (!this.pendingSeriesSync) {
          this.pendingPreviousData = previousData;
        }
        this.pendingSeriesSync = true;
        this.pendingDataRefresh = true;
      }
      return;
    }
    if (!this.plot || data.length === 0) {
      this.recreate();
      return;
    }

    this.plot.batch(() => {
      this.syncPlotSeries(previousData, data);
      this.plot!.setData(
        this.makePlotData() as unknown as uPlotModule.AlignedData,
        false
      );
      // setData(..., false) invalidates paths but deliberately does not paint.
      // An unchanged domain (e.g. while zoomed) must still show new samples.
      this.plot!.redraw(false);
    });
  }

  setXScaleType(type: ScaleType): void {
    if (this.xScaleType === type) return;
    this.xScaleType = type;
    if (this.batchDepth > 0) {
      this.pendingRecreate = true;
      return;
    }
    this.recreate();
  }

  setYScaleType(type: ScaleType): void {
    if (this.yScaleType === type) return;
    this.yScaleType = type;
    if (this.batchDepth > 0) {
      this.pendingRecreate = true;
      return;
    }
    this.recreate();
  }

  setUseDarkMode(_useDarkMode: boolean): void {
    // Line colors are owned by metadata. The chart surface is transparent and
    // inherits the card background, so a theme change needs no canvas clear.
  }

  setHighlightedSeriesPredicate(
    predicate: ((seriesId: string) => boolean) | null
  ): void {
    if (this.disposed) return;
    if (this.highlightedSeriesPredicate === predicate) return;
    this.highlightedSeriesPredicate = predicate;
    if (this.batchDepth > 0) {
      this.pendingMetadataSync = true;
      return;
    }
    if (!this.plot || this.data.length === 0) return;
    this.plot.batch(() => {
      this.applySeriesMetadata();
      this.plot!.redraw(false);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.plot?.destroy();
    this.plot = null;
    this.container.replaceChildren();
  }

  private computeSeriesAlpha(seriesId: string): number {
    const baseAlpha = this.metadata[seriesId]?.opacity ?? 1;
    if (!this.highlightedSeriesPredicate) {
      return baseAlpha;
    }
    return this.highlightedSeriesPredicate(seriesId)
      ? baseAlpha
      : Math.min(baseAlpha, DIMMED_SERIES_ALPHA);
  }

  private applySeriesMetadata(): void {
    if (!this.plot) return;
    for (let index = 0; index < this.data.length; index++) {
      const series = this.plot.series[index + 1];
      if (!series) continue;
      const seriesId = this.data[index].id;
      const metadata = this.metadata[seriesId];
      series.show = metadata?.visible ?? false;
      series.alpha = this.computeSeriesAlpha(seriesId);
      series.dash = metadata?.dash ?? [];
    }
  }

  private syncPlotSeries(previousData: DataSeries[], data: DataSeries[]): void {
    if (!this.plot) return;
    // Keep the canvas and unchanged prefix. uPlot supports changing its
    // series list in place; rebuilding the entire plot causes visible churn
    // whenever another run finishes loading.
    let firstChanged = 0;
    while (
      firstChanged < previousData.length &&
      firstChanged < data.length &&
      previousData[firstChanged].id === data[firstChanged].id
    ) {
      firstChanged++;
    }
    for (let index = previousData.length; index > firstChanged; index--) {
      this.plot.delSeries(index);
    }
    for (let index = firstChanged; index < data.length; index++) {
      this.plot.addSeries(this.makeSeriesOptions(data[index]));
    }
  }

  private recreate(): void {
    if (this.disposed) return;
    this.plot?.destroy();
    this.plot = null;
    this.container.replaceChildren();

    // uPlot's mode-2 initialization requires at least one data series
    // (`series[1]`). With no data there is nothing to draw, so leave the
    // container empty instead of constructing an invalid plot. The plot is
    // (re)created when data arrives via setData().
    if (this.data.length === 0) {
      this.hasDenseVisibleSeries = false;
      this.skippedHiddenSeries.clear();
      return;
    }

    const options: uPlotModule.Options = {
      width: this.dimensions.width,
      height: this.dimensions.height,
      pxAlign: 1,
      scales: {
        x: {
          time: this.xScaleType === ScaleType.TIME,
          distr: scaleDistribution(this.xScaleType),
          auto: false,
          range: () => this.viewBox.x,
        },
        y: {
          distr: scaleDistribution(this.yScaleType),
          auto: false,
          range: () => this.viewBox.y,
        },
      },
      mode: 2,
      series: [
        null as unknown as uPlotModule.Series,
        ...this.data.map((series) => this.makeSeriesOptions(series)),
      ],
      hooks: {draw: [() => this.callbacks.onDrawEnd()]},
      axes: [{show: false}, {show: false}],
      legend: {show: false},
      cursor: {show: false},
      select: {show: false, left: 0, top: 0, width: 0, height: 0},
      // uPlot expects seconds for time scales by default; TensorBoard stores
      // wall time in milliseconds in the chart data.
      ms: this.xScaleType === ScaleType.TIME ? 1e-3 : 1,
    };

    this.plot = new UPlot(options, this.makePlotData(), this.container);
  }

  private makeSeriesOptions(series: DataSeries): uPlotModule.Series {
    const metadata = this.metadata[series.id];
    const stroke = () => this.metadata[series.id]?.color ?? null;
    return {
      label: series.id,
      // Data and metadata arrive independently. Do not display a new run
      // until its visibility and color are known.
      show: metadata?.visible ?? false,
      stroke,
      width: 2,
      dash: metadata?.dash ?? [],
      alpha: this.computeSeriesAlpha(series.id),
      spanGaps: false,
      points: {
        // In mode 2 uPlot does not supply aligned point indices. Explicitly
        // select the lone sample after duplicate-x normalization.
        show: false,
        filter: (plot, index) => {
          const data = plot.data as unknown as PlotData;
          return data[index]![0].length === 1 ? [0] : null;
        },
        stroke,
        fill: stroke,
      },
      facets: [
        {scale: 'x', auto: false},
        {scale: 'y', auto: false},
      ],
    };
  }

  private makePlotData(): PlotData {
    const maxPoints = Math.max(
      4,
      Math.floor(this.dimensions.width * MAX_POINTS_PER_PIXEL)
    );
    const viewXMin = Math.min(this.viewBox.x[0], this.viewBox.x[1]);
    const viewXMax = Math.max(this.viewBox.x[0], this.viewBox.x[1]);
    const hasFiniteViewX =
      Number.isFinite(viewXMin) && Number.isFinite(viewXMax);

    this.hasDenseVisibleSeries = false;
    this.skippedHiddenSeries.clear();

    const result: PlotData = [null];
    for (const series of this.data) {
      const metadata = this.metadata[series.id];
      const points = series.points;
      if (metadata && !metadata.visible) {
        if (points.length > 0) {
          this.skippedHiddenSeries.add(series.id);
        }
        result.push([[], []]);
        continue;
      }

      let sliceStart = 0;
      let sliceEnd = points.length;
      if (points.length > maxPoints) {
        this.hasDenseVisibleSeries = true;
        if (hasFiniteViewX && isMonotonicX(points)) {
          // Include 1 neighbor outside each edge so lines entering/leaving
          // the viewport clip accurately at the plot boundaries.
          const lb = lowerBoundX(points, viewXMin);
          const ub = upperBoundX(points, viewXMax);
          sliceStart = Math.max(0, lb - 1);
          sliceEnd = Math.min(points.length, ub + 1);
        }
      }

      const x: number[] = [];
      const y: Array<number | null> = [];
      this.appendDecimatedSlice(points, sliceStart, sliceEnd, maxPoints, x, y);
      result.push([x, y]);
    }
    return result;
  }

  private pushPoint(
    point: {x: number; y: number},
    x: number[],
    y: Array<number | null>
  ): void {
    if (!Number.isFinite(point.x)) return;
    // uPlot uses null to represent a gap. Preserve repeated timestamps by
    // keeping the last sample, which is the same policy as TensorBoard's
    // existing line-series preparation.
    const val = Number.isFinite(point.y) ? point.y : null;
    if (x.length > 0 && x[x.length - 1] === point.x) {
      y[y.length - 1] = val;
    } else {
      x.push(point.x);
      y.push(val);
    }
  }

  private appendDecimatedSlice(
    points: ReadonlyArray<{x: number; y: number}>,
    sliceStart: number,
    sliceEnd: number,
    maxPoints: number,
    x: number[],
    y: Array<number | null>
  ): void {
    const count = sliceEnd - sliceStart;
    if (count <= 0) return;
    if (count <= maxPoints) {
      for (let i = sliceStart; i < sliceEnd; i++) {
        this.pushPoint(points[i], x, y);
      }
      return;
    }

    // Keep each bucket's endpoints and extrema, plus discontinuities. Gaps
    // may exceed the point budget: dropping them would invent connecting lines.
    const bucketCount = Math.max(1, Math.floor(maxPoints / 4));
    const stride = count / bucketCount;
    let lastEmittedIndex = -1;
    let slowBucketIndices: number[] | null = null;

    for (let bucket = 0; bucket < bucketCount; bucket++) {
      const start = sliceStart + Math.floor(bucket * stride);
      const end =
        bucket === bucketCount - 1
          ? sliceEnd
          : Math.min(sliceEnd, sliceStart + Math.floor((bucket + 1) * stride));
      if (end <= start) continue;

      let minIdx = -1;
      let maxIdx = -1;
      let minVal = Infinity;
      let maxVal = -Infinity;
      let hasGap = false;

      for (let index = start; index < end; index++) {
        const py = points[index].y;
        if (!Number.isFinite(py)) {
          hasGap = true;
          continue;
        }
        if (py < minVal) {
          minVal = py;
          minIdx = index;
        }
        if (py > maxVal) {
          maxVal = py;
          maxIdx = index;
        }
      }

      if (!hasGap) {
        // Zero-allocation fast path: emit start, min/max in index order, end-1.
        const lastIdx = end - 1;
        let midA = minIdx;
        let midB = maxIdx;
        if (midA > midB) {
          const tmp = midA;
          midA = midB;
          midB = tmp;
        }
        if (start > lastEmittedIndex) {
          this.pushPoint(points[start], x, y);
          lastEmittedIndex = start;
        }
        if (midA > lastEmittedIndex && midA !== -1) {
          this.pushPoint(points[midA], x, y);
          lastEmittedIndex = midA;
        }
        if (midB > lastEmittedIndex && midB !== -1) {
          this.pushPoint(points[midB], x, y);
          lastEmittedIndex = midB;
        }
        if (lastIdx > lastEmittedIndex) {
          this.pushPoint(points[lastIdx], x, y);
          lastEmittedIndex = lastIdx;
        }
        continue;
      }

      // Discontinuity path: preserve every NaN/Inf and its immediate neighbors.
      if (!slowBucketIndices) slowBucketIndices = [];
      slowBucketIndices.length = 0;
      slowBucketIndices.push(start, end - 1);
      if (minIdx !== -1) slowBucketIndices.push(minIdx);
      if (maxIdx !== -1) slowBucketIndices.push(maxIdx);
      for (let index = start; index < end; index++) {
        if (!Number.isFinite(points[index].y)) {
          if (index > start) slowBucketIndices.push(index - 1);
          slowBucketIndices.push(index);
          if (index + 1 < end) slowBucketIndices.push(index + 1);
        }
      }
      slowBucketIndices.sort((a, b) => a - b);
      for (let i = 0; i < slowBucketIndices.length; i++) {
        const idx = slowBucketIndices[i];
        if (idx > lastEmittedIndex) {
          this.pushPoint(points[idx], x, y);
          lastEmittedIndex = idx;
        }
      }
    }
  }
}
