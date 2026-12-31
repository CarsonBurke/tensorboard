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

import {RendererType, ScaleType} from './lib/public_types';
import {createScale} from './lib/scale';
import {buildMetadata, buildSeries} from './lib/testing';
import {ChartUtils} from './lib/utils';
import {
  computeDataSeriesExtent,
  computeDataSeriesXExtent,
  computeDefaultViewBox,
  getRendererType,
  resolveAxisRange,
} from './line_chart_internal_utils';

function isFinite(x: number): boolean {
  return Number.isFinite(x);
}

describe('line_chart_v2/line_chart_internal_utils test', () => {
  describe('#computeDataSeriesExtent', () => {
    it('matches sorted bounds with and without outlier filtering', () => {
      let seed = 1;
      const points = Array.from({length: 1001}, (_, x) => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return {x, y: x % 11 === 0 ? NaN : (seed % 1000) - 500};
      });
      const sorted = points
        .map(({y}) => y)
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
      for (const ignoreOutliers of [false, true]) {
        const actual = computeDataSeriesExtent(
          [buildSeries({id: 'foo', points})],
          {foo: buildMetadata({id: 'foo'})},
          ignoreOutliers,
          isFinite,
          isFinite
        );
        const lo = ignoreOutliers ? Math.ceil((sorted.length - 1) * 0.05) : 0;
        const hi = ignoreOutliers
          ? Math.floor((sorted.length - 1) * 0.95)
          : sorted.length - 1;
        expect(actual).toEqual({x: [0, 1000], y: [sorted[lo], sorted[hi]]});
      }
    });

    it('preserves stable bounds for signed zero', () => {
      for (const values of [
        [0, -0],
        [-0, 0],
      ]) {
        for (const ignoreOutliers of [false, true]) {
          const actual = computeDataSeriesExtent(
            [buildSeries({id: 'foo', points: values.map((y, x) => ({x, y}))})],
            {foo: buildMetadata({id: 'foo'})},
            ignoreOutliers,
            isFinite,
            isFinite
          );
          expect(Object.is(actual.y![0], values[0])).toBeTrue();
          expect(Object.is(actual.y![1], values[1])).toBeTrue();
        }
      }
    });

    it('returns min and max from all series', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({
            id: 'foo',
            points: [
              {x: 1, y: 100},
              {x: 2, y: -10},
              {x: 3, y: -100},
            ],
          }),
          buildSeries({
            id: 'bar',
            points: [
              {x: -100, y: 0},
              {x: 0, y: -1},
              {x: -1000, y: 1},
            ],
          }),
        ],
        {
          foo: buildMetadata({id: 'foo', visible: true}),
          bar: buildMetadata({id: 'bar', visible: true}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({x: [-1000, 3], y: [-100, 100]});
    });

    it('handles single dataSeries point', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({
            id: 'foo',
            points: [{x: 1, y: -1}],
          }),
        ],
        {
          foo: buildMetadata({id: 'foo', visible: true}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({x: [1, 1], y: [-1, -1]});
    });

    it('handles two dataSeries point', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({
            id: 'foo',
            points: [{x: 1, y: -1}],
          }),
          buildSeries({
            id: 'bar',
            points: [{x: -10, y: 10}],
          }),
        ],
        {
          foo: buildMetadata({id: 'foo', visible: true}),
          bar: buildMetadata({id: 'bar', visible: true}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({x: [-10, 1], y: [-1, 10]});
    });

    it('ignores dataseries that is visibility=false', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({
            id: 'foo',
            points: [
              {x: 1, y: -1},
              {x: 2, y: -10},
              {x: 3, y: 100},
            ],
          }),
          buildSeries({
            id: 'bar',
            points: [
              {x: -100, y: 0},
              {x: -1000, y: 1},
            ],
          }),
        ],
        {
          foo: buildMetadata({id: 'foo', visible: true}),
          bar: buildMetadata({id: 'bar', visible: false}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({x: [1, 3], y: [-10, 100]});
    });

    it('ignores dataseries that is aux', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({
            id: 'foo',
            points: [
              {x: 1, y: -1},
              {x: 2, y: -10},
              {x: 3, y: 100},
            ],
          }),
          buildSeries({
            id: 'bar',
            points: [
              {x: -100, y: 0},
              {x: -1000, y: 1},
            ],
          }),
        ],
        {
          foo: buildMetadata({id: 'foo', visible: true, aux: true}),
          bar: buildMetadata({id: 'bar'}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({x: [-1000, -100], y: [0, 1]});
    });

    it('ignores dataseries without metadata', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({id: 'foo', points: [{x: 1, y: -1}]}),
          buildSeries({
            id: 'bar',
            points: [
              {x: -100, y: 0},
              {x: -1000, y: 1},
            ],
          }),
        ],
        {
          bar: buildMetadata({id: 'bar'}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({x: [-1000, -100], y: [0, 1]});
    });

    it('filters out NaN and infinity', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({
            id: 'foo',
            points: [
              {x: 1, y: -1},
              {x: 2, y: Infinity},
              {x: 3, y: NaN},
              {x: 4, y: -1},
            ],
          }),
        ],
        {
          foo: buildMetadata({id: 'foo'}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({x: [1, 4], y: [-1, -1]});
    });

    it('returns undefined when nothing is visible', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({
            id: 'foo',
            points: [
              {x: 1, y: -1},
              {x: 2, y: -10},
              {x: 3, y: 100},
            ],
          }),
          buildSeries({
            id: 'bar',
            points: [
              {x: -100, y: 0},
              {x: -1000, y: 1},
            ],
          }),
        ],
        {
          foo: buildMetadata({id: 'foo', visible: false}),
          bar: buildMetadata({id: 'bar', visible: false}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({
        x: undefined,
        y: undefined,
      });
    });

    it('returns undefined when dataSeries is empty', () => {
      const actual = computeDataSeriesExtent([], {}, false, isFinite, isFinite);

      expect(actual).toEqual({
        x: undefined,
        y: undefined,
      });
    });

    it('returns undefined when dataSeries is all NaN', () => {
      const actual = computeDataSeriesExtent(
        [
          buildSeries({
            id: 'foo',
            points: [
              {x: NaN, y: NaN},
              {x: NaN, y: NaN},
            ],
          }),
        ],
        {
          foo: buildMetadata({id: 'foo', visible: true}),
        },
        false,
        isFinite,
        isFinite
      );

      expect(actual).toEqual({
        x: undefined,
        y: undefined,
      });
    });

    describe('ignoreOutlier', () => {
      it('filters out outliers in y-extent', () => {
        const actual = computeDataSeriesExtent(
          [
            buildSeries({
              id: 'bar',
              points: [
                {x: 1, y: -100},
                {x: 2, y: 100},
                {x: 3, y: -5},
              ],
            }),
            buildSeries({
              id: 'foo',
              points: [
                {x: 3, y: -5},
                {x: 4, y: 0},
                {x: 5, y: 5},
              ],
            }),
          ],
          {
            foo: buildMetadata({id: 'foo', visible: true}),
            bar: buildMetadata({id: 'bar', visible: true}),
          },
          true,
          isFinite,
          isFinite
        );

        expect(actual).toEqual({
          x: [1, 5],
          y: [-5, 5],
        });
      });

      it('does not filter out values when we have two values', () => {
        const actual = computeDataSeriesExtent(
          [
            buildSeries({
              id: 'foo',
              points: [
                {x: 0, y: NaN},
                {x: 1, y: -100},
                {x: 2, y: 100},
              ],
            }),
          ],
          {
            foo: buildMetadata({id: 'foo', visible: true}),
          },
          true,
          isFinite,
          isFinite
        );

        expect(actual).toEqual({
          x: [0, 2],
          y: [-100, 100],
        });
      });

      it('does not filter out values when they are constant', () => {
        const actual = computeDataSeriesExtent(
          [
            buildSeries({
              id: 'foo',
              points: [
                {x: 0, y: 1},
                {x: 1, y: 1},
                {x: 2, y: 1},
              ],
            }),
          ],
          {
            foo: buildMetadata({id: 'foo', visible: true}),
          },
          true,
          isFinite,
          isFinite
        );

        expect(actual).toEqual({
          x: [0, 2],
          y: [1, 1],
        });
      });

      it('filter out single outlier in values of constant', () => {
        const actual = computeDataSeriesExtent(
          [
            buildSeries({
              id: 'foo',
              points: [
                {x: -1, y: 0},
                {x: 0, y: 1},
                {x: 1, y: 1},
                {x: 2, y: 1},
              ],
            }),
          ],
          {
            foo: buildMetadata({id: 'foo', visible: true}),
          },
          true,
          isFinite,
          isFinite
        );

        expect(actual).toEqual({
          x: [-1, 2],
          y: [1, 1],
        });
      });
    });

    describe('filter for safe value', () => {
      it('calculates extent after filtering based on safeValue predicate', () => {
        const actual = computeDataSeriesExtent(
          [
            buildSeries({
              id: 'foo',
              points: [
                {x: -1, y: 0},
                {x: 0, y: 1},
                {x: 1, y: 2},
                {x: 2, y: 3},
              ],
            }),
          ],
          {
            foo: buildMetadata({id: 'foo', visible: true}),
          },
          true,
          (x: number) => x > 0,
          (y: number) => y < 1
        );

        expect(actual).toEqual({
          x: [1, 2],
          y: [0, 0],
        });
      });

      it('supports usages with line chart scale', () => {
        const xScale = createScale(ScaleType.LOG10);
        const yScale = createScale(ScaleType.LINEAR);

        const actual = computeDataSeriesExtent(
          [
            buildSeries({
              id: 'foo',
              points: [
                {x: -Infinity, y: -100},
                {x: -100, y: NaN},
                {x: 0, y: Infinity},
                {x: 1, y: 2},
                {x: 2, y: 3},
              ],
            }),
          ],
          {
            foo: buildMetadata({id: 'foo', visible: true}),
          },
          false,
          xScale.isSafeNumber,
          yScale.isSafeNumber
        );

        expect(actual).toEqual({
          // Filtered out non-positive values when calculating the extent
          x: [1, 2],
          // Filtered out NaN and non-finite values.
          y: [-100, 3],
        });
      });
    });
  });

  describe('#getRendererType', () => {
    it('returns svg when preferred svg', () => {
      expect(getRendererType(RendererType.SVG)).toBe(RendererType.SVG);
    });

    it('returns webgl if webgl2 is supported', () => {
      spyOn(ChartUtils, 'isWebGl2Supported').and.returnValue(true);
      expect(getRendererType(RendererType.WEBGL)).toBe(RendererType.WEBGL);
    });

    it('returns svg if webgl2 is not supported', () => {
      spyOn(ChartUtils, 'isWebGl2Supported').and.returnValue(false);
      expect(getRendererType(RendererType.WEBGL)).toBe(RendererType.SVG);
    });
  });

  describe('#computeDefaultViewBox with defaultXRange', () => {
    const xScale = createScale(ScaleType.LINEAR);
    const yScale = createScale(ScaleType.LINEAR);
    const defaultExtent = {x: [0, 1] as [number, number], y: [0, 1] as [number, number]};

    const series = [
      buildSeries({
        id: 'run1',
        points: [
          {x: 0, y: 1000},
          {x: 1000, y: 500},
          {x: 10000, y: 2},
          {x: 20000, y: 1},
          {x: 50000, y: 0.5},
        ],
      }),
    ];
    const metadata = {run1: buildMetadata({id: 'run1', visible: true})};

    it('clips min step and auto-scales Y strictly to visible points', () => {
      const vb = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {min: {type: 'value', value: 10000}, max: null},
        defaultExtent
      );
      expect(vb.x[0]).toBe(10000);
      expect(vb.x[1]).toBeGreaterThanOrEqual(50000);
      expect(vb.y[1]).toBeLessThan(10);
      expect(vb.y[0]).toBeLessThanOrEqual(0.5);
    });

    it('pins both min and max when both are specified', () => {
      const vb = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {
          min: {type: 'value', value: 10000},
          max: {type: 'value', value: 20000},
        },
        defaultExtent
      );
      expect(vb.x).toEqual([10000, 20000]);
      expect(vb.y[0]).toBeLessThanOrEqual(1);
      expect(vb.y[1]).toBeGreaterThanOrEqual(2);
      expect(vb.y[1]).toBeLessThan(10);
    });

    it('resolves percentage bounds against each chart X span', () => {
      expect(computeDataSeriesXExtent(series, metadata, isFinite)).toEqual([
        0, 50000,
      ]);
      expect(
        resolveAxisRange({min: {type: 'percent', value: 20}, max: null}, [
          0, 50000,
        ])
      ).toEqual([10000, null]);

      const vb = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {min: {type: 'percent', value: 20}, max: null},
        defaultExtent
      );
      expect(vb.x[0]).toBe(10000);
      expect(vb.y[1]).toBeLessThan(10);
    });

    it('handles min past all available steps without crashing', () => {
      const vb = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {min: {type: 'value', value: 100000}, max: null},
        defaultExtent
      );
      expect(vb.x[0]).toBe(100000);
      expect(vb.x[1]).toBeGreaterThan(100000);
    });

    it('ignores inverted resolved bounds and falls back to full data extent', () => {
      expect(
        resolveAxisRange(
          {min: {type: 'value', value: 30000}, max: {type: 'value', value: 10000}},
          [0, 50000]
        )
      ).toBeNull();
    });

    it('keeps boundary pinned at min=100% and max=0%', () => {
      const vbMin100 = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {min: {type: 'percent', value: 100}, max: null},
        defaultExtent
      );
      expect(vbMin100.x[0]).toBe(50000);
      expect(vbMin100.x[1]).toBeGreaterThan(50000);

      const vbMax0 = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {min: null, max: {type: 'percent', value: 0}},
        defaultExtent
      );
      expect(vbMax0.x[1]).toBe(0);
      expect(vbMax0.x[0]).toBeLessThan(0);
    });

    it('respects max-only bounds and LOG10 xScale safe numbers', () => {
      const vbMax = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {min: null, max: {type: 'value', value: 20000}},
        defaultExtent
      );
      expect(vbMax.x[0]).toBeLessThanOrEqual(0);
      expect(vbMax.x[1]).toBe(20000);

      const logXScale = createScale(ScaleType.LOG10);
      const vbLog = computeDefaultViewBox(
        [
          buildSeries({
            id: 'run1',
            points: [
              {x: 1, y: 10},
              {x: 10, y: 5},
            ],
          }),
        ],
        metadata,
        false,
        logXScale,
        yScale,
        {min: null, max: {type: 'value', value: 0.5}},
        defaultExtent
      );
      expect(vbLog.x[0]).toBeGreaterThan(0);
      expect(vbLog.x[1]).toBe(0.5);
    });

    it('resolves tail window bounds relative to latest step and clamps to start', () => {
      const vbTail = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {min: {type: 'tail', value: 30000}, max: null},
        defaultExtent
      );
      expect(vbTail.x[0]).toBe(20000);
      expect(vbTail.x[1]).toBeGreaterThanOrEqual(50000);
      expect(vbTail.y[1]).toBeLessThan(10);

      // Clamps to dataXMin when tail width exceeds run length.
      const vbLongTail = computeDefaultViewBox(
        series,
        metadata,
        false,
        xScale,
        yScale,
        {min: {type: 'tail', value: 100000}, max: null},
        defaultExtent
      );
      expect(vbLongTail.x[0]).toBe(0);
    });
  });
});
