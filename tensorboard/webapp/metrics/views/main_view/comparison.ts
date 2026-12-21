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

export interface Observation {
  step: number;
  value: number;
}

export type Series = readonly Observation[];

export type ComparisonMode =
  | 'common'
  | 'cursor'
  | 'step'
  | 'latest'
  | 'minimum'
  | 'maximum'
  | 'mean';

export interface ComparisonQuery {
  mode: ComparisonMode;
  step: number | null;
  end: number;
}

export interface Sample {
  value: number | null;
  detail: string;
  comparable: boolean;
}

export interface ComparisonRow {
  id: string;
  name: string;
  color: string;
  baseline: boolean;
  cells: Array<Sample & {delta: number | null}>;
}

// Most series are already monotonic. Keep those references intact, including
// when a cursor moves. For restarted runs, the last event at a step wins.
export function orderObservations(series: Series): Series {
  let previous = -Infinity;
  for (const {step} of series) {
    if (!Number.isFinite(step) || step <= previous) {
      const byStep = new Map<number, Observation>();
      for (const point of series) {
        if (Number.isFinite(point.step)) byStep.set(point.step, point);
      }
      return [...byStep.values()].sort((a, b) => a.step - b.step);
    }
    previous = step;
  }
  return series;
}

function lowerBound(series: Series, x: number): number {
  let lo = 0;
  let hi = series.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (series[mid].step < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Find an actual intersection of logged steps, not the minimum last step.
// The pointers only walk backwards, requiring no copy of the step sets.
export function latestCommonStep(all: readonly Series[]): number | null {
  if (!all.length) return null;
  const indexes = all.map((s) => s.length - 1);
  let candidate = Infinity;
  let matching = 0;
  for (let i = 0; ; i = (i + 1) % all.length) {
    const series = all[i];
    let j = indexes[i];
    while (
      j >= 0 &&
      (series[j].step > candidate || !Number.isFinite(series[j].value))
    ) {
      j--;
    }
    if (j < 0) return null;
    indexes[i] = j;
    if (series[j].step < candidate) {
      candidate = series[j].step;
      matching = 0;
    }
    if (++matching === all.length) return candidate;
  }
}

export function unavailable(detail: string): Sample {
  return {value: null, detail, comparable: false};
}

export function sampleSeries(
  series: Series,
  {mode, step, end}: ComparisonQuery
): Sample {
  if (!series.length) return unavailable('No data');
  const first = series[0];
  const last = series[series.length - 1];
  let point = last;
  let comparable = true;
  if (mode === 'minimum' || mode === 'maximum') {
    let best: Observation | undefined;
    for (const p of series) {
      if (
        Number.isFinite(p.value) &&
        (!best ||
          (mode === 'minimum' ? p.value < best.value : p.value > best.value))
      ) {
        best = p;
      }
    }
    if (!best) return unavailable('No finite values');
    point = best;
  } else if (mode !== 'latest') {
    if (step === null) return unavailable('No common step');
    if (mode === 'mean' && step > end) return unavailable('Invalid interval');
    if (step < first.step) return unavailable('Starts at ' + first.step);
    if ((mode === 'mean' ? end : step) > last.step)
      return unavailable('Ends at ' + last.step);
    const next = lowerBound(series, step);
    if (mode === 'mean') {
      let sum = 0;
      let count = 0;
      for (let i = next; i < series.length && series[i].step <= end; i++) {
        if (!Number.isFinite(series[i].value)) continue;
        sum += series[i].value;
        count++;
      }
      if (!count) return unavailable('No finite values');
      return {value: sum / count, detail: 'n = ' + count, comparable: true};
    }
    point = series[next];
    if (point.step !== step) {
      comparable = false;
      const prev = series[next - 1];
      if (step - prev.step <= point.step - step) point = prev;
    }
  }
  const detail = (comparable ? 'Step ' : 'Nearest ') + point.step;
  return Number.isFinite(point.value)
    ? {value: point.value, detail, comparable}
    : unavailable('Nonfinite · ' + detail);
}

export function difference(sample: Sample, baseline?: Sample): number | null {
  return sample.comparable &&
    sample.value !== null &&
    baseline?.comparable &&
    baseline.value !== null
    ? sample.value - baseline.value
    : null;
}

export function sortComparison(
  rows: ComparisonRow[],
  index: number,
  key: 'value' | 'delta',
  ascending: boolean
) {
  return rows.sort((a, b) => {
    if (a.baseline !== b.baseline) return a.baseline ? -1 : 1;
    const x = a.cells[index][key];
    const y = b.cells[index][key];
    if (x === null || y === null)
      return Number(x === null) - Number(y === null);
    return ascending ? x - y : y - x;
  });
}

type Field = number | string | null;

function csvField(value: Field): string {
  if (typeof value !== 'string') return String(value ?? '');
  // Keep names and tags literal when the CSV is opened in a spreadsheet.
  const text = /^\s*[=+@-]/.test(value) ? "'" + value : value;
  return '"' + text.replace(/"/g, '""') + '"';
}

function markdownField(value: Field): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\|`*_<>\[\]]/g, '\\$&');
}

export function exportComparison(
  rows: readonly ComparisonRow[],
  tags: readonly string[],
  query: ComparisonQuery,
  format: 'csv' | 'md'
): string {
  const heading = [
    'Run ID',
    'Baseline',
    'Mode',
    'From step',
    'To step',
    ...tags.flatMap((name) => [name, name + ' sample', name + ' Δ']),
  ];
  const records: Field[][] = rows.map((row) => [
    row.id,
    row.baseline ? 'Yes' : '',
    query.mode,
    query.step,
    query.mode === 'mean' ? query.end : null,
    ...row.cells.flatMap((cell) => [cell.value, cell.detail, cell.delta]),
  ]);
  if (format === 'csv') {
    return [heading, ...records]
      .map((fields) => fields.map(csvField).join(','))
      .join('\r\n');
  }
  return [heading, heading.map(() => '---'), ...records]
    .map((fields) => '| ' + fields.map(markdownField).join(' | ') + ' |')
    .join('\n');
}
