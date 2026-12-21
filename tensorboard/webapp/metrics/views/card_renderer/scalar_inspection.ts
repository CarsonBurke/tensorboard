/* Copyright 2026 The TensorFlow Authors. All Rights Reserved.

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

import {Injectable} from '@angular/core';
import {BehaviorSubject} from 'rxjs';
import {
  ChartSyncService,
  seriesRunId,
} from '../../../widgets/line_chart_v2/chart_sync_service';
import {XAxisType} from '../../types';
import {
  ScalarCardDataSeries,
  ScalarCardPoint,
  ScalarCardSeriesMetadataMap,
} from './scalar_card_types';
import {isDatumVisible} from './utils';

export interface InspectionRow {
  runId: string;
  name: string;
  color: string;
  sample: ScalarCardPoint;
  coverage: 'exact' | 'nearest' | 'ended' | 'starts';
}

export interface InspectionSnapshot {
  tag: string;
  axis: XAxisType;
  x: number;
  smoothing: boolean;
  rows: InspectionRow[];
}

// With partitioning off, step resets leave points in event order. Scan only
// when committing a snapshot, keeping the renderer and hover paths untouched.
// At equal distances prefer the lower coordinate, and at duplicate coordinates
// prefer the most recently logged observation.
function nearest(points: ScalarCardPoint[], cursor?: number) {
  let min = Infinity;
  let max = -Infinity;
  let sample: ScalarCardPoint | undefined;
  let distance = Infinity;
  for (const point of points) {
    if (!Number.isFinite(point.x)) continue;
    min = Math.min(min, point.x);
    max = Math.max(max, point.x);
    const d = cursor === undefined ? -point.x : Math.abs(point.x - cursor);
    if (!sample || d < distance || (d === distance && point.x <= sample.x)) {
      distance = d;
      sample = point;
    }
  }
  return sample && {sample, min, max, distance};
}

/**
 * Freeze only one observation per visible series. A snapshot can outlive its
 * virtualized source card without holding on to the chart or its point arrays.
 */
@Injectable({providedIn: 'root'})
export class ScalarInspection {
  readonly snapshot$ = new BehaviorSubject<InspectionSnapshot | null>(null);

  constructor(private readonly chartSync: ChartSyncService) {}

  freeze(
    tag: string,
    axis: XAxisType,
    series: ScalarCardDataSeries[],
    metadata: ScalarCardSeriesMetadataMap,
    smoothing: boolean,
    cursor?: number
  ) {
    const visible = series.filter(
      (s) => s.points.length && isDatumVisible(s, metadata)
    );
    // Snap once across all visible series. The menu also works without a
    // cursor, in which case it inspects the latest observed coordinate.
    let x = Infinity;
    let distance = Infinity;
    for (const {points} of visible) {
      const candidate = nearest(points, cursor);
      if (!candidate) continue;
      if (
        candidate.distance < distance ||
        (candidate.distance === distance && candidate.sample.x < x)
      ) {
        x = candidate.sample.x;
        distance = candidate.distance;
      }
    }
    if (!Number.isFinite(x)) return;

    const rows: InspectionRow[] = [];
    for (const {id, points} of visible) {
      const observation = nearest(points, x);
      if (!observation) continue;
      const {sample, min, max} = observation;
      const {displayName, color, alias} = metadata[id];
      rows.push({
        runId: seriesRunId(id),
        name: alias
          ? `[${alias.aliasNumber}] ${alias.aliasText}/${displayName}`
          : displayName,
        color,
        sample,
        coverage:
          sample.x === x
            ? 'exact'
            : x < min
            ? 'starts'
            : x > max
            ? 'ended'
            : 'nearest',
      });
    }
    this.chartSync.frozenStep$.next(axis === XAxisType.STEP ? x : null);
    this.snapshot$.next({tag, axis, x, smoothing, rows});
  }

  close() {
    this.chartSync.frozenStep$.next(null);
    this.snapshot$.next(null);
  }
}
