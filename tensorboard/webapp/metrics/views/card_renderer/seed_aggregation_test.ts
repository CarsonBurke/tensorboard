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
import {createScale, ScaleType} from '../../../widgets/line_chart_v2/lib/scale';
import {
  PartitionedSeries,
  ScalarCardDataSeries,
  ScalarCardSeriesMetadataMap,
  SeriesType,
} from './scalar_card_types';
import {aggregateSteps, groupSeeds, SeedAggregator} from './seed_aggregation';
import {bandPath} from './seed_bands_component';
import {
  DEFAULT_SEED_SETTINGS,
  parseSeedSettings,
  SeedSettingsService,
} from './seed_settings';

describe('scalar seed aggregation', () => {
  const settings = {...DEFAULT_SEED_SETTINGS, enabled: true};
  const series = (id: string, pairs: number[][]): ScalarCardDataSeries => ({
    id,
    points: pairs.map(([step, y, value = y]) => ({
      x: step,
      step,
      y,
      value,
      wallTime: step * 100,
      relativeTimeInMs: step,
    })),
  });
  const a = series('a', [
    [0, 2, 5],
    [10, 4, 9],
    [20, NaN],
  ]);
  const b = series('b', [
    [0, 8, 9],
    [5, 6, 1],
    [10, 10, 7],
  ]);
  const partitions: PartitionedSeries[] = [a, b].map(({id, points}) => ({
    runId: id,
    seriesId: id,
    points,
    partitionIndex: 0,
    partitionSize: 1,
  }));
  const runs = new Map([
    ['a', {name: 'm/adam-lr3e-4-seed1'}],
    ['b', {name: 'm/adam-lr3e-4-seed2'}],
  ]);
  const experiments = {a: 'exp', b: 'exp'};

  it('uses exact steps without interpolating missing or finished runs', () => {
    const points = aggregateSteps([a, b], settings);
    expect(points.map((p) => p.step)).toEqual([0, 5, 10, 20]);
    expect(points.map((p) => p.support)).toEqual([2, 1, 2, 0]);
    expect(points[0].y).toBe(5);
    expect(points[0].value).toBe(7);
    expect(points[0].band).toEqual({lower: 3.5, upper: 6.5});
    expect(points[1].band).toBeUndefined();
    expect(points[1].y).toBe(6);
    expect(points[3].y).toBeNaN();
    expect(points[3].band).toBeUndefined();
  });

  it('keeps the final sample at a repeated step within a run', () => {
    const reset = series('reset', [
      [0, 9],
      [2, 0],
      [0, 3],
    ]);
    const points = aggregateSteps([reset, b], {...settings, band: 'stddev'});
    expect(points[0].y).toBe(5.5);
    expect(points[0].support).toBe(2);
    expect(points[0].band).toEqual({lower: 3, upper: 8});
  });

  it('computes independent raw and smoothed medians', () => {
    const point = aggregateSteps([a, b, series('c', [[0, 40, 1]])], {
      ...settings,
      center: 'median',
      band: 'none',
    })[0];
    expect(point.y).toBe(8);
    expect(point.value).toBe(5);
    expect(point.band).toBeUndefined();
  });

  it('distinguishes experiments and reset partitions', () => {
    const separated = groupSeeds(settings, partitions, runs, {
      a: 'first',
      b: 'second',
    }).bySeries;
    expect(separated.get('a')!.id).not.toBe(separated.get('b')!.id);
    const split = groupSeeds(
      settings,
      [partitions[0], {...partitions[1], partitionIndex: 1, partitionSize: 2}],
      runs,
      experiments
    ).bySeries;
    expect(split.get('a')!.id).not.toBe(split.get('b')!.id);
  });

  it('matches complete seed and parameter tokens only', () => {
    const initial = groupSeeds(
      settings,
      partitions,
      runs,
      experiments
    ).bySeries;
    expect(initial.get('a')!.label).toBe('m/adam-lr3e-4-seed*');
    expect(initial.get('a')!.id).toBe(initial.get('b')!.id);
    const params = groupSeeds(
      {...settings, pattern: 'lr'},
      partitions,
      runs,
      experiments
    ).bySeries;
    expect(params.get('a')!.label).toBe('lr=3e-4');
    const unmatched = groupSeeds(
      settings,
      partitions,
      new Map([
        ['a', {name: 'm/notseed1'}],
        ['b', {name: 'm/seed2x'}],
      ]),
      experiments
    );
    expect(unmatched.bySeries.size).toBe(0);
  });

  it('does not pool dotted categorical parameters with a common prefix', () => {
    const names = new Map([
      ['a', {name: 'model=bert.base-seed1'}],
      ['b', {name: 'model=bert.large-seed2'}],
    ]);
    const grouped = groupSeeds(
      {...settings, pattern: 'model'},
      partitions,
      names,
      experiments
    ).bySeries;
    expect(grouped.get('a')!.label).toBe('model=bert.base');
    expect(grouped.get('b')!.label).toBe('model=bert.large');
    expect(grouped.get('a')!.id).not.toBe(grouped.get('b')!.id);
  });

  it('distinguishes aggregate colors without stealing a later group’s color', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const data = ids.map((id) => series(id, [[0, 1]]));
    const palette = ['#FF0000', '#00FF00', '#0000FF'];
    const grouping = groupSeeds(
      {...settings, pattern: 'lr'},
      ids.map((id) => ({...partitions[0], runId: id, seriesId: id})),
      new Map(
        ids.map((id, i) => [
          id,
          {name: `lr${1 + Math.floor(i / 2)}-seed${i % 2}`},
        ])
      ),
      Object.fromEntries(ids.map((id) => [id, 'exp'])),
      palette
    );
    const metadata: ScalarCardSeriesMetadataMap = {};
    for (const id of ids) {
      metadata[id] = {
        id,
        displayName: id,
        alias: null,
        type: SeriesType.ORIGINAL,
        visible: true,
        color: id === 'e' ? '#00ff00' : '#ff0000',
      };
    }
    const renderer = new SeedAggregator();
    for (const input of [data, [...data].reverse()]) {
      const result = renderer.render(input, metadata, grouping);
      const colors = Object.fromEntries(
        result.groups.map(({id}) => [
          result.metadata[id].displayName,
          result.metadata[id].color,
        ])
      );
      expect(colors).toEqual({
        'lr=1 · mean': '#ff0000',
        'lr=2 · mean': '#0000FF',
        'lr=3 · mean': '#00ff00',
      });
      expect(result.metadata['c'].color).toBe('#ff0000');
    }
  });

  it('validates imported settings and discards unexpected fields', () => {
    const service = new SeedSettingsService();
    service.restore({...settings, pattern: '(a+)+'});
    expect(service.value.enabled).toBe(false);
    service.restore({...settings, pattern: '*'});
    expect(service.value.pattern).toBe('*');
    expect(parseSeedSettings({...settings, band: 'bad'})).toBeNull();
    expect(parseSeedSettings({...settings, unknown: 3})).toEqual(settings);
  });

  it('excludes auxiliary runs and caches groups across opacity changes', () => {
    const renderer = new SeedAggregator();
    const grouping = groupSeeds(settings, partitions, runs, experiments);
    const common = {
      displayName: 'run',
      visible: true,
      color: 'red',
      alias: null,
    };
    const labels: ScalarCardSeriesMetadataMap = {
      a: {...common, id: 'a', type: SeriesType.ORIGINAL, aux: true},
      smooth: {
        ...common,
        id: 'smooth',
        type: SeriesType.DERIVED,
        aux: false,
        originalSeriesId: 'a',
      },
      b: {...common, id: 'b', type: SeriesType.ORIGINAL},
    };
    const data = [a, {...a, id: 'smooth'}, b];
    const faint = renderer.render(data, labels, grouping);
    expect(faint.data.length).toBe(3);
    expect(faint.metadata['b'].opacity).toBe(0.25);
    expect(faint.groups[0].points[0].support).toBe(2);
    expect(faint.metadata[faint.groups[0].id].memberRunIds).toEqual(['a', 'b']);
    const hidden = renderer.render(data, labels, {
      ...grouping,
      settings: {...settings, individuals: 'hide'},
    });
    expect(hidden.data.length).toBe(1);
    expect(hidden.data[0].points).toBe(faint.groups[0].points);
    labels['b'].visible = false;
    const unmatched = renderer.render(data, labels, grouping);
    expect(unmatched.groups).toEqual([]);
    expect(unmatched.data).toBe(data);
    expect(unmatched.metadata).toBe(labels);
    expect(renderer.render(data, labels, null).data).toBe(data);
  });

  it('breaks the band across unsupported steps and clips at zero on log axes', () => {
    const points = series('a', [
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
    ]).points;
    for (const p of points) if (p.step !== 2) p.band = {lower: -1, upper: 3};
    const path = bandPath(
      points,
      {x: [0, 4], y: [0.1, 10]},
      {width: 100, height: 100},
      createScale(ScaleType.LINEAR),
      createScale(ScaleType.LOG10)
    );
    expect(path.match(/M/g)?.length).toBe(2);
    expect(path).not.toContain('NaN');
    expect(path).toContain('100.00');
  });
});
