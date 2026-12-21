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
  ComparisonQuery,
  ComparisonRow,
  difference,
  exportComparison,
  latestCommonStep,
  orderObservations,
  sampleSeries,
  sortComparison,
} from './comparison';

describe('pinned scalar comparison', () => {
  function series(...steps: number[]) {
    return steps.map((step) => ({step, value: step * 2}));
  }
  const fixed: ComparisonQuery = {mode: 'step', step: 10, end: 30};

  it('finds the last finite sample actually present in every run and tag', () => {
    const a = series(0, 3, 5, 10, 20);
    const b = series(0, 3, 5, 8, 17);
    const c = series(3, 5, 8, 10, 20);
    c[1].value = NaN;
    expect(latestCommonStep([a, b, c])).toBe(3);
    expect(latestCommonStep([a, b])).toBe(5);
    expect(latestCommonStep([a])).toBe(20);
    expect(latestCommonStep([a, series(0)])).toBe(0);
    expect(latestCommonStep([a, series(1)])).toBeNull();
    expect(latestCommonStep([a, []])).toBeNull();
    expect(latestCommonStep([])).toBeNull();
  });

  it('preserves sorted series and resolves restarted runs without changing the input', () => {
    const points = series(0, 1, 2);
    expect(orderObservations(points)).toBe(points);
    const restarted = [...points, {step: 1, value: 7}, {step: NaN, value: 2}];
    expect(orderObservations(restarted)).toEqual([
      points[0],
      restarted[3],
      points[2],
    ]);
    expect(restarted.length).toBe(5);
  });

  it('distinguishes exact, nearest and out-of-coverage samples', () => {
    const exact = sampleSeries(series(0, 10, 30), fixed);
    expect(exact.value).toBe(20);
    const near = sampleSeries(series(8, 12), fixed);
    expect(near.value).toBe(16);
    expect(near.detail).toContain('8');
    expect(difference(exact, near)).toBeNull();
    expect(difference(near, exact)).toBeNull();
    expect(difference(exact, {...exact, value: 23})).toBe(-3);
    expect(sampleSeries(series(0, 9), fixed).detail).toBe('Ends at 9');
    expect(sampleSeries(series(11), fixed).detail).toBe('Starts at 11');
    expect(sampleSeries(series(0, 9), fixed).value).toBeNull();
    expect(sampleSeries([], fixed).value).toBeNull();
    expect(sampleSeries([{step: 10, value: NaN}], fixed).value).toBeNull();
  });

  it('reports actual steps for extrema and the last measurement', () => {
    const points = [
      ...series(0, 1),
      {step: 2, value: -3},
      {step: 3, value: NaN},
    ];
    expect(sampleSeries(points, {...fixed, mode: 'minimum'}).value).toBe(-3);
    expect(sampleSeries(points, {...fixed, mode: 'maximum'}).detail).toBe(
      'Step 1'
    );
    expect(sampleSeries(points, {...fixed, mode: 'latest'}).value).toBeNull();
    expect(sampleSeries(series(1, 2), {...fixed, mode: 'latest'}).value).toBe(
      4
    );
  });

  it('includes interval edges, counts observations and rejects partial coverage', () => {
    const query: ComparisonQuery = {...fixed, mode: 'mean'};
    const points = series(0, 10, 15, 30, 45);
    points[2].value = NaN;
    expect(sampleSeries(points, query)).toEqual({
      value: 40,
      detail: 'n = 2',
      comparable: true,
    });
    expect(sampleSeries(series(11, 22, 33), query).value).toBeNull();
    expect(sampleSeries(series(0, 10, 29), query).value).toBeNull();
    expect(sampleSeries(points, {...query, end: 9}).value).toBeNull();
  });

  function row(
    id: string,
    value: number | null,
    baseline = false
  ): ComparisonRow {
    return {
      id,
      name: id,
      baseline,
      color: 'red',
      cells: [
        {
          value,
          delta: value === null || baseline ? null : value - 2,
          detail: 'Step 10',
          comparable: true,
        },
      ],
    };
  }
  it('keeps the baseline first and missing values last in either sort direction', () => {
    const rows = [row('a', 2), row('b', null), row('c', 5), row('d', 3, true)];
    expect(sortComparison(rows, 0, 'value', false).map((r) => r.id)).toEqual([
      'd',
      'c',
      'a',
      'b',
    ]);
    expect(sortComparison(rows, 0, 'delta', true).map((r) => r.id)).toEqual([
      'd',
      'a',
      'c',
      'b',
    ]);
  });

  it('exports reproducible measurements and escapes user-controlled names', () => {
    const rows = [row('=unsafe,"tag"', 1), row('a|b', null)];
    const csv = exportComparison(rows, ['loss'], fixed, 'csv');
    expect(csv).toContain(`"'=unsafe,""tag"""`);
    expect(csv).toContain('"step",10,,1,"Step 10",-1');
    const md = exportComparison(rows, ['loss'], fixed, 'md');
    expect(md).toContain('a\\|b');
    expect(md).toContain('loss Δ');
  });
});
