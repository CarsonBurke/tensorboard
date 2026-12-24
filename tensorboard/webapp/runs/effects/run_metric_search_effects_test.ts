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
import {fakeAsync, TestBed, tick} from '@angular/core/testing';
import {provideMockActions} from '@ngrx/effects/testing';
import {Action, Store} from '@ngrx/store';
import {MockStore} from '@ngrx/store/testing';
import {of, Subject, throwError} from 'rxjs';
import {State} from '../../app_state';
import {MetricsDataSource, PluginType} from '../../metrics/data_source';
import {getDashboardRuns, getExperimentIdsFromRoute} from '../../selectors';
import {provideMockTbStore} from '../../testing/utils';
import * as actions from '../actions';
import {buildRun} from '../store/testing';
import {RunMetricSearchEffects} from './run_metric_search_effects';

describe('run metric search effects', () => {
  let actions$: Subject<Action>;
  let store: MockStore<State>;
  let fetchTagMetadata: jasmine.Spy;
  let results: Action[];

  function buildResponse(tags: string[], totalCards: number) {
    return {
      catalog: {
        cards: tags.map((tag) => ({plugin: PluginType.SCALARS, tag})),
        totalCards,
      },
    };
  }

  beforeEach(async () => {
    actions$ = new Subject<Action>();
    fetchTagMetadata = jasmine
      .createSpy()
      .and.returnValue(of(buildResponse(['acc'], 1)));
    await TestBed.configureTestingModule({
      providers: [
        provideMockActions(actions$),
        provideMockTbStore(),
        RunMetricSearchEffects,
        {provide: MetricsDataSource, useValue: {fetchTagMetadata}},
      ],
    }).compileComponents();
    store = TestBed.inject<Store<State>>(Store) as MockStore<State>;
    store.overrideSelector(getExperimentIdsFromRoute, ['exp']);
    store.overrideSelector(
      getDashboardRuns,
      ['a', 'b'].map((id) => ({...buildRun({id}), experimentId: 'exp'}))
    );
    results = [];
    TestBed.inject(RunMetricSearchEffects).searchRunMetrics$.subscribe(
      (action: Action) => results.push(action)
    );
  });

  afterEach(() => {
    store?.resetSelectors();
  });

  const search = (query: string) =>
    actions$.next(actions.runMetricSearchChanged({query}));

  it('lists scalars of the loaded runs at once when nothing is typed', fakeAsync(() => {
    fetchTagMetadata.and.returnValue(of(buildResponse(['acc', 'loss'], 300)));
    search('');
    tick(0);

    expect(fetchTagMetadata).toHaveBeenCalledOnceWith(
      ['exp'],
      jasmine.objectContaining({
        runIds: ['a', 'b'],
        plugins: [PluginType.SCALARS],
      })
    );
    expect(results).toEqual([
      actions.runMetricOptionsLoaded({
        options: {tags: ['acc', 'loss'], total: 300},
      }),
    ]);
  }));

  it('waits for a pause in typing and searches for the literal text', fakeAsync(() => {
    search('lo');
    tick(100);
    search('loss.');
    tick(149);
    expect(fetchTagMetadata).not.toHaveBeenCalled();
    tick(1);

    expect(fetchTagMetadata).toHaveBeenCalledTimes(1);
    expect(fetchTagMetadata.calls.mostRecent().args[1].query).toBe(
      '(?i)loss\\.'
    );
  }));

  it('drops the response to an earlier search', fakeAsync(() => {
    const slow = new Subject();
    fetchTagMetadata.and.returnValues(slow, of(buildResponse(['acc'], 1)));
    search('');
    tick(0);
    search('acc');
    slow.next(buildResponse(['stale'], 1));
    expect(results).toEqual([]);
    tick(150);

    expect(results).toEqual([
      actions.runMetricOptionsLoaded({options: {tags: ['acc'], total: 1}}),
    ]);
  }));

  it('searches again when the first runs are loaded', fakeAsync(() => {
    const runs = ['a'].map((id) => ({...buildRun({id}), experimentId: 'exp'}));
    store.overrideSelector(getDashboardRuns, []);
    store.refreshState();
    fetchTagMetadata.and.returnValues(
      of(buildResponse([], 0)),
      of(buildResponse(['acc'], 1))
    );
    search('');
    tick(0);
    for (const loaded of [runs, [...runs]]) {
      store.overrideSelector(getDashboardRuns, loaded);
      store.refreshState();
    }

    expect(
      fetchTagMetadata.calls.allArgs().map(([, {runIds}]) => runIds)
    ).toEqual([[], ['a']]);
    expect(results[results.length - 1]).toEqual(
      actions.runMetricOptionsLoaded({options: {tags: ['acc'], total: 1}})
    );
  }));

  it('searches again after a request failed', fakeAsync(() => {
    fetchTagMetadata.and.returnValues(
      throwError(() => new Error('offline')),
      of(buildResponse(['acc'], 1))
    );
    search('');
    tick(0);
    expect(results).toEqual([actions.runMetricSearchFailed()]);
    search('');
    tick(0);
    expect(results.slice(1)).toEqual([
      actions.runMetricOptionsLoaded({options: {tags: ['acc'], total: 1}}),
    ]);
  }));
});
