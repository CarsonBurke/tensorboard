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
  AxisBound,
  AxisRange,
  DataSeries,
  DataSeriesMetadataMap,
  Extent,
  RendererType,
  Scale,
} from './lib/public_types';
import {ChartUtils} from './lib/utils';

/**
 * Scratch space for the outlier percentiles, reused across calls: this runs
 * for every chart whenever a series is toggled, and a growable boxed array
 * cost more than the selection itself.
 */
let yValues = new Float64Array(0);

/**
 * Capacity above which the scratch space is released instead of retained, so
 * one enormous card does not hold the buffer for the rest of the session.
 */
const MAX_RETAINED_Y_VALUES = 1 << 20;

/**
 * Reorders `values[from..to]` so that index `nth` holds the value a full
 * ascending sort would put there, and returns it.
 *
 * Hoare partitioning around the middle element. Only two order statistics
 * are needed, so sorting would pay O(n log n) for two values; this is O(n)
 * expected. On return the range is partitioned about `nth`, which lets the
 * caller narrow the range for a subsequent, larger `nth`.
 */
function selectNth(
  values: Float64Array,
  nth: number,
  from: number,
  to: number
): number {
  let left = from;
  let right = to;
  while (left < right) {
    const pivot = values[(left + right) >> 1];
    let low = left;
    let high = right;
    while (low <= high) {
      while (values[low] < pivot) low++;
      while (values[high] > pivot) high--;
      if (low <= high) {
        const value = values[low];
        values[low] = values[high];
        values[high] = value;
        low++;
        high--;
      }
    }
    if (nth <= high) {
      right = high;
    } else if (nth >= low) {
      left = low;
    } else {
      // `nth` sits in the run of values equal to the pivot.
      break;
    }
  }
  return values[nth];
}

/**
 * Returns extent, min and max values of each dimensions, of all data series points.
 *
 * When ignoreYOutliers is true, it will calculate extent using values within 5th and 95th
 * quantiles.
 *
 * Note that it excludes auxillary data points and invisible data series.
 */
export function computeDataSeriesExtent(
  data: DataSeries[],
  metadataMap: DataSeriesMetadataMap,
  ignoreYOutliers: boolean,
  isXSafeNumber: (x: number) => boolean,
  isYSafeNumber: (x: number) => boolean,
  xRange?: [number, number]
): {x: [number, number] | undefined; y: [number, number] | undefined} {
  let xMin: number | null = null;
  let xMax: number | null = null;
  let yMin: number | undefined;
  let yMax: number | undefined;
  let yCount = 0;
  const hasXRange = xRange !== undefined;
  const rangeMin = hasXRange ? Math.min(xRange[0], xRange[1]) : -Infinity;
  const rangeMax = hasXRange ? Math.max(xRange[0], xRange[1]) : Infinity;

  for (const {id, points} of data) {
    const meta = metadataMap[id];
    if (!meta || meta.aux || !meta.visible) continue;

    for (let index = 0; index < points.length; index++) {
      const {x, y} = points[index];
      if (hasXRange && (!Number.isFinite(x) || x < rangeMin || x > rangeMax)) {
        continue;
      }
      if (isXSafeNumber(x)) {
        xMin = xMin === null || x < xMin ? x : xMin;
        xMax = xMax === null || x > xMax ? x : xMax;
      }
      if (isYSafeNumber(y)) {
        if (ignoreYOutliers) {
          if (yCount === yValues.length) {
            const grown = new Float64Array(Math.max(1024, yCount * 2));
            grown.set(yValues);
            yValues = grown;
          }
          yValues[yCount++] = y;
        }
        yMin = yMin === undefined || y < yMin ? y : yMin;
        // Keep the last equal maximum, as the stable sort does (including -0).
        yMax = yMax === undefined || y >= yMax ? y : yMax;
      }
    }
  }

  if (ignoreYOutliers && yCount > 2) {
    const lowNth = Math.ceil((yCount - 1) * 0.05);
    const highNth = Math.floor((yCount - 1) * 0.95);
    yMin = selectNth(yValues, lowNth, 0, yCount - 1);
    // Selecting `lowNth` partitioned the array about it, so the larger
    // percentile cannot lie below it.
    yMax = selectNth(yValues, highNth, lowNth, yCount - 1);
  }
  if (yValues.length > MAX_RETAINED_Y_VALUES) {
    yValues = new Float64Array(0);
  }

  return {
    x: xMin !== null && xMax !== null ? [xMin, xMax] : undefined,
    y: yMin !== undefined && yMax !== undefined ? [yMin, yMax] : undefined,
  };
}

/**
 * Returns the X extent [min, max] across all visible non-auxiliary series.
 */
export function computeDataSeriesXExtent(
  data: DataSeries[],
  metadataMap: DataSeriesMetadataMap,
  isXSafeNumber: (x: number) => boolean
): [number, number] | undefined {
  let xMin: number | null = null;
  let xMax: number | null = null;

  for (const {id, points} of data) {
    const meta = metadataMap[id];
    if (!meta || meta.aux || !meta.visible) continue;

    for (let index = 0; index < points.length; index++) {
      const {x} = points[index];
      if (isXSafeNumber(x)) {
        xMin = xMin === null || x < xMin ? x : xMin;
        xMax = xMax === null || x > xMax ? x : xMax;
      }
    }
  }

  return xMin !== null && xMax !== null ? [xMin, xMax] : undefined;
}

function resolveAxisBound(
  bound: AxisBound | null,
  dataXExtent: [number, number] | undefined
): number | null {
  if (!bound || !Number.isFinite(bound.value)) {
    return null;
  }
  if (bound.type === 'value') {
    return bound.value;
  }
  if (!dataXExtent) {
    return null;
  }
  if (bound.type === 'tail') {
    return Math.max(dataXExtent[0], dataXExtent[1] - bound.value);
  }
  return dataXExtent[0] + (bound.value / 100) * (dataXExtent[1] - dataXExtent[0]);
}

/**
 * Resolves an optional AxisRange (supporting absolute values and percentages of
 * the chart's full X span) into concrete numeric bounds `[min, max]`.
 * Returns `null` when no bound is active or when the resolved bounds are
 * inverted (`min >= max`).
 */
export function resolveAxisRange(
  range: AxisRange | null | undefined,
  dataXExtent: [number, number] | undefined,
  isXSafeNumber: (x: number) => boolean = Number.isFinite
): [number | null, number | null] | null {
  if (!range || (range.min === null && range.max === null)) {
    return null;
  }
  const rawMin = resolveAxisBound(range.min, dataXExtent);
  const rawMax = resolveAxisBound(range.max, dataXExtent);
  const min = rawMin !== null && isXSafeNumber(rawMin) ? rawMin : null;
  const max = rawMax !== null && isXSafeNumber(rawMax) ? rawMax : null;
  if (min === null && max === null) {
    return null;
  }
  if (min !== null && max !== null && min >= max) {
    return null;
  }
  return [min, max];
}

/**
 * Computes the default viewBox for a line chart, optionally clipped to
 * `defaultXRange`. When `defaultXRange` is active, Y-axis scaling is computed
 * strictly from points within the visible X range, and any explicitly pinned
 * X bound is preserved rather than rounded outward by `niceDomain`.
 */
export function computeDefaultViewBox(
  data: DataSeries[],
  metadataMap: DataSeriesMetadataMap,
  ignoreYOutliers: boolean,
  xScale: Scale,
  yScale: Scale,
  defaultXRange: AxisRange | null | undefined,
  defaultExtent: Extent
): Extent {
  const hasRange =
    defaultXRange != null &&
    (defaultXRange.min !== null || defaultXRange.max !== null);

  if (hasRange) {
    const needsFullXExtent =
      defaultXRange!.min === null ||
      defaultXRange!.max === null ||
      defaultXRange!.min.type !== 'value' ||
      defaultXRange!.max.type !== 'value';
    const dataXExtent = needsFullXExtent
      ? computeDataSeriesXExtent(data, metadataMap, xScale.isSafeNumber)
      : undefined;
    const resolved = resolveAxisRange(
      defaultXRange,
      dataXExtent,
      xScale.isSafeNumber
    );

    if (resolved) {
      const [minX, maxX] = resolved;
      const filterRange: [number, number] = [
        minX ?? -Infinity,
        maxX ?? Infinity,
      ];
      const dataExtent = computeDataSeriesExtent(
        data,
        metadataMap,
        ignoreYOutliers,
        xScale.isSafeNumber,
        yScale.isSafeNumber,
        filterRange
      );

      let x: [number, number];
      if (minX !== null && maxX !== null) {
        x = [minX, maxX];
      } else if (minX !== null) {
        const right = dataExtent.x?.[1] ?? dataXExtent?.[1];
        if (right !== undefined && minX < right) {
          x = [minX, xScale.niceDomain([minX, right])[1]];
        } else {
          // Keep minX pinned even when all points sit at or before minX.
          const pad = Math.max(1, Math.abs(minX) * 0.1);
          x = [minX, minX + pad];
        }
      } else {
        // maxX !== null
        const boundMax = maxX!;
        const left = dataExtent.x?.[0] ?? dataXExtent?.[0];
        if (left !== undefined && left < boundMax) {
          x = [xScale.niceDomain([left, boundMax])[0], boundMax];
        } else {
          // Keep boundMax pinned and stay within the scale's safe domain
          // (e.g. strictly positive for LOG10).
          const pad = Math.max(1, Math.abs(boundMax) * 0.1);
          const candidateLeft = boundMax - pad;
          const fallbackLeft = xScale.isSafeNumber(candidateLeft)
            ? candidateLeft
            : boundMax * 0.5;
          x = [fallbackLeft, boundMax];
        }
      }

      return {
        x,
        y: yScale.niceDomain(dataExtent.y ?? defaultExtent.y),
      };
    }
  }

  const dataExtent = computeDataSeriesExtent(
    data,
    metadataMap,
    ignoreYOutliers,
    xScale.isSafeNumber,
    yScale.isSafeNumber
  );
  return {
    x: xScale.niceDomain(dataExtent.x ?? defaultExtent.x),
    y: yScale.niceDomain(dataExtent.y ?? defaultExtent.y),
  };
}

export function getRendererType(
  preferredRendererType: RendererType
): RendererType {
  switch (preferredRendererType) {
    case RendererType.SVG:
      return RendererType.SVG;
    case RendererType.WEBGL:
      return ChartUtils.isWebGl2Supported()
        ? RendererType.WEBGL
        : RendererType.SVG;
    case RendererType.UPLOT:
      return RendererType.UPLOT;
    default:
      const _ = preferredRendererType as never;
      throw new Error(`Unknown rendererType: ${preferredRendererType}`);
  }
}
