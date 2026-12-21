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
import {runParameterPattern} from '../../../runs/parameter_pattern';
import {
  PartitionedSeries,
  ScalarCardDataSeries,
  ScalarCardPoint,
  ScalarCardSeriesMetadataMap,
  SeriesType,
} from './scalar_card_types';
import {SeedSettings, validGroupingKey} from './seed_settings';

interface Group {
  id: string;
  label: string;
  runId: string;
}

export interface SeedGrouping {
  settings: SeedSettings;
  bySeries: Map<string, Group>;
  palette: readonly string[];
}

export function groupSeeds(
  settings: SeedSettings,
  partitions: PartitionedSeries[],
  runs: ReadonlyMap<string, {name: string}>,
  experiments: Record<string, string>,
  palette: readonly string[] = []
): SeedGrouping {
  const bySeries = new Map<string, Group>();
  const {pattern} = settings;
  // Imported workspaces can supply parameter names but never regex code.
  if (!validGroupingKey(pattern)) return {settings, bySeries, palette};
  const parameter =
    pattern && pattern !== '*'
      ? new RegExp(runParameterPattern(pattern))
      : null;
  for (const {runId, seriesId, partitionIndex, partitionSize} of partitions) {
    const name = runs.get(runId)?.name;
    if (name === undefined || experiments[runId] === undefined) continue;
    let label = 'All runs';
    if (parameter) {
      const value = parameter.exec(name)?.[1];
      if (!value) continue;
      label = `${pattern}=${value}`;
    } else if (!pattern) {
      label = name.replace(
        /(^|[/,_ .-])seed[=:_-]?\d+(?=$|[/,_ .-])/i,
        '$1seed*'
      );
      if (label === name) continue;
    }
    // Never pool independent experiments or restart partitions by accident.
    const id = JSON.stringify([
      'aggregate',
      experiments[runId],
      label,
      partitionIndex,
    ]);
    if (partitionSize > 1) label += ` · part ${partitionIndex + 1}`;
    bySeries.set(seriesId, {id, label, runId});
  }
  return {settings, bySeries, palette};
}

function quantile(sorted: number[], probability: number) {
  const position = (sorted.length - 1) * probability;
  const start = Math.floor(position);
  const fraction = position - start;
  return (
    sorted[start] * (1 - fraction) + sorted[Math.ceil(position)] * fraction
  );
}

function mean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function center(values: number[], method: SeedSettings['center']) {
  return method === 'mean'
    ? mean(values)
    : quantile(
        values.sort((a, b) => a - b),
        0.5
      );
}

interface Bucket {
  lastRun: number;
  samples: ScalarCardPoint[];
}

/** Exact alignment on loaded steps, before viewport decimation. A missing
 * sample neither contributes a zero nor carries forward the previous value. */
export function aggregateSteps(
  members: ScalarCardDataSeries[],
  settings: SeedSettings
): ScalarCardPoint[] {
  const steps = new Map<number, Bucket>();
  members.forEach(({points}, run) => {
    for (const point of points) {
      if (!Number.isFinite(point.step)) continue;
      const bucket = steps.get(point.step);
      if (!bucket) {
        steps.set(point.step, {lastRun: run, samples: [point]});
      } else if (bucket.lastRun === run) {
        // Match the renderer's last-write-wins policy, even on restarts.
        bucket.samples[bucket.samples.length - 1] = point;
      } else {
        bucket.lastRun = run;
        bucket.samples.push(point);
      }
    }
  });
  const result: ScalarCardPoint[] = [];
  for (const [step, {samples}] of steps) {
    const values: number[] = [];
    const raw: number[] = [];
    for (const sample of samples) {
      if (Number.isFinite(sample.y) && Number.isFinite(sample.value)) {
        values.push(sample.y);
        raw.push(sample.value);
      }
    }
    const support = values.length;
    // A group has no single timestamp. Preserve explicit gaps in the curve.
    const point: ScalarCardPoint = {
      x: step,
      step,
      support,
      wallTime: NaN,
      relativeTimeInMs: NaN,
      y: support ? center(values, settings.center) : NaN,
      value: support ? center(raw, settings.center) : NaN,
    };
    if (support >= 2 && settings.band === 'iqr') {
      if (settings.center !== 'median') values.sort((a, b) => a - b);
      point.band = {
        lower: quantile(values, 0.25),
        upper: quantile(values, 0.75),
      };
    } else if (support >= 2 && settings.band === 'stddev') {
      const avg = mean(values);
      const sd = Math.sqrt(
        values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / support
      );
      point.band = {lower: avg - sd, upper: avg + sd};
    }
    result.push(point);
  }
  return result.sort((a, b) => a.step - b.step);
}

// Different grouping dimensions can share a representative run color.
// Reserve natural colors before assigning spare palette slots, in stable
// group ID order independent of fetch order and the draw stack.
function distinguishGroups(
  groups: ScalarCardDataSeries[],
  labels: ScalarCardSeriesMetadataMap,
  palette: readonly string[]
) {
  const colors = new Set<string>();
  const collisions: string[] = [];
  for (const id of groups.map(({id}) => id).sort()) {
    const preferred = labels[id].color.toLowerCase();
    if (colors.has(preferred)) collisions.push(id);
    else colors.add(preferred);
  }
  let index = 0;
  for (const id of collisions) {
    while (index < palette.length && colors.has(palette[index].toLowerCase())) {
      index++;
    }
    if (index === palette.length) break;
    labels[id].color = palette[index++];
    colors.add(labels[id].color.toLowerCase());
  }
}

interface CachedAggregate {
  members: ScalarCardDataSeries[];
  settings: SeedSettings;
  points: ScalarCardPoint[];
}

/** Keep one generation per card. Color, visibility of individuals and
 * selection order changes reuse groups with unchanged input point arrays. */
export class SeedAggregator {
  private cache = new Map<string, CachedAggregate>();

  render(
    data: ScalarCardDataSeries[],
    metadata: ScalarCardSeriesMetadataMap,
    grouping: SeedGrouping | null
  ) {
    if (!grouping) {
      this.cache.clear();
      return {data, metadata, groups: [] as ScalarCardDataSeries[]};
    }
    const {settings, bySeries} = grouping;
    const groups = new Map<
      string,
      {label: string; members: ScalarCardDataSeries[]; runIds: string[]}
    >();
    const individuals: ScalarCardDataSeries[] = [];
    const labels: ScalarCardSeriesMetadataMap = {};
    const aggregates: ScalarCardDataSeries[] = [];
    for (const series of data) {
      const meta = metadata[series.id];
      if (!meta?.visible || meta.aux) continue;
      const sourceId =
        meta.type === SeriesType.DERIVED ? meta.originalSeriesId : series.id;
      const group = bySeries.get(sourceId);
      if (!group) {
        individuals.push(series);
        labels[series.id] = meta;
        continue;
      }
      let entry = groups.get(group.id);
      if (!entry) {
        entry = {label: group.label, members: [], runIds: []};
        groups.set(group.id, entry);
      }
      entry.members.push(series);
      entry.runIds.push(group.runId);
    }
    const next = new Map<string, CachedAggregate>();
    for (const [id, {label, members, runIds}] of groups) {
      if (members.length === 1) {
        individuals.push(members[0]);
        labels[members[0].id] = metadata[members[0].id];
        continue;
      }
      if (settings.individuals !== 'hide') {
        for (const member of members) {
          individuals.push(member);
          labels[member.id] = {
            ...metadata[member.id],
            opacity: settings.individuals === 'faint' ? 0.25 : 1,
          };
        }
      }
      members.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const cached = this.cache.get(id);
      const points =
        cached &&
        cached.settings.band === settings.band &&
        cached.settings.center === settings.center &&
        members.length === cached.members.length &&
        members.every((series, i) => series.points === cached.members[i].points)
          ? cached.points
          : aggregateSteps(members, settings);
      next.set(id, {members, settings, points});
      aggregates.push({id, points});
      const representative = metadata[members[0].id];
      labels[id] = {
        id,
        type: SeriesType.ORIGINAL,
        displayName: `${label} · ${settings.center}`,
        color: representative.color,
        alias: representative.alias,
        visible: true,
        memberRunIds: runIds,
      };
    }
    this.cache = next;
    if (!aggregates.length) return {data, metadata, groups: aggregates};
    if (aggregates.length > 1)
      distinguishGroups(aggregates, labels, grouping.palette);
    return {
      data: [...individuals, ...aggregates],
      metadata: labels,
      groups: aggregates,
    };
  }
}
