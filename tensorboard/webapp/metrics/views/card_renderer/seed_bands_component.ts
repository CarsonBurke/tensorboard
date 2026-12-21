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
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
} from '@angular/core';
import {
  Dimension,
  Extent,
  Scale,
} from '../../../widgets/line_chart_v2/lib/public_types';
import {
  ScalarCardDataSeries,
  ScalarCardPoint,
  ScalarCardSeriesMetadataMap,
} from './scalar_card_types';

/** Keep one envelope per pixel, but never bridge unsupported intervals. */
export function bandPath(
  points: ScalarCardPoint[],
  extent: Extent,
  size: Dimension,
  xScale: Scale,
  yScale: Scale
) {
  if (size.width <= 0 || size.height <= 0) return '';
  // Include a neighbor at each viewport edge for clipping.
  let low = 0;
  let high = points.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (points[mid].x < extent.x[0]) low = mid + 1;
    else high = mid;
  }
  const xRange: [number, number] = [0, size.width];
  const yRange: [number, number] = [size.height, 0];
  let path = '';
  const top: string[] = [];
  const bottom: string[] = [];
  let pixel = NaN;
  let upper = -Infinity;
  let lower = Infinity;
  function flushPixel() {
    if (Number.isFinite(pixel)) {
      top.push(
        `${pixel},${yScale.forward(extent.y, yRange, upper).toFixed(2)}`
      );
      bottom.push(
        `${pixel},${yScale.forward(extent.y, yRange, lower).toFixed(2)}`
      );
    }
    pixel = NaN;
    upper = -Infinity;
    lower = Infinity;
  }
  function flushSegment() {
    flushPixel();
    if (top.length > 1)
      path += `M${top.join('L')}L${bottom.reverse().join('L')}Z`;
    top.length = bottom.length = 0;
  }
  for (let i = Math.max(0, low - 1); i < points.length; i++) {
    const {x, band} = points[i];
    if (
      !band ||
      !yScale.isSafeNumber(band.upper) ||
      !Number.isFinite(band.lower)
    ) {
      flushSegment();
    } else {
      const next = Math.round(xScale.forward(extent.x, xRange, x));
      if (next !== pixel) flushPixel();
      pixel = next;
      upper = Math.max(upper, band.upper);
      // An interval crossing zero on a log axis extends below the viewport.
      lower = Math.min(
        lower,
        yScale.isSafeNumber(band.lower) ? band.lower : extent.y[0]
      );
    }
    if (x > extent.x[1]) break;
  }
  flushSegment();
  return path;
}

@Component({
  standalone: false,
  selector: 'metrics-seed-bands',
  template: `<svg width="100%" height="100%" aria-hidden="true">
    <path
      *ngFor="let item of paths"
      [attr.d]="item.path"
      [attr.fill]="item.color"
      fill-opacity="0.18"
    ></path>
  </svg>`,
  styles: [
    `
      :host {
        display: block;
        position: absolute;
        inset: 0;
        pointer-events: none;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeedBandsComponent implements OnChanges {
  @Input() groups!: ScalarCardDataSeries[];
  @Input() metadata!: ScalarCardSeriesMetadataMap;
  @Input() extent!: Extent;
  @Input() size!: Dimension;
  @Input() xScale!: Scale;
  @Input() yScale!: Scale;
  paths: Array<{color: string; path: string}> = [];

  ngOnChanges() {
    this.paths = this.groups.map(({id, points}) => ({
      color: this.metadata[id].color,
      path: bandPath(points, this.extent, this.size, this.xScale, this.yScale),
    }));
  }
}
