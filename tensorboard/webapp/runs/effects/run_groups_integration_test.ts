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
import {TestBed} from '@angular/core/testing';
import {EffectsModule} from '@ngrx/effects';
import {Action, ActionReducer, Store, StoreModule} from '@ngrx/store';
import {Observable, of} from 'rxjs';
import {buildExperimentRouteFromId} from '../../app_routing/testing';
import {State} from '../../app_state';
import {getActiveRunGroupId, getRunSelectionMap} from '../../selectors';
import {buildMockState} from '../../testing/utils';
import * as actions from '../actions';
import {
  Run,
  RunPageRequest,
  RunsDataSource,
} from '../data_source/runs_data_source_types';
import {RunGroupsLocalStorageEffects} from '../local_storage/run_groups_local_storage_effects';
import {RunsLocalStorageEffects} from '../local_storage/runs_local_storage_effects';
import {reducers} from '../store/runs_reducers';
import {RUNS_FEATURE_KEY} from '../store/runs_types';
import {RunsEffects} from './runs_effects';

const WINDOW = {offset: 0, limit: 3};

/** Every reducer and effect that takes part in keeping a group up to date. */
describe('run groups with paged runs', () => {
  let names: string[];
  let store: Store<State>;

  function fetchRunsPage(
    experimentId: string,
    {query, names: exact, offset, limit}: RunPageRequest
  ): Observable<{runs: Run[]; total: number}> {
    const matches = names.filter(
      (name) =>
        // The backend knows the flag, which JavaScript does not.
        new RegExp(query.replace('(?i)', ''), 'i').test(name) &&
        (!exact || exact.includes(name))
    );
    return of({
      runs: matches
        .slice(offset, limit ? offset + limit : undefined)
        .map((name) => ({id: `${experimentId}/${name}`, name, startTime: 1})),
      total: matches.length,
    });
  }

  /** Opens the page anew, with the filter that its URL has. */
  function openPage(regexFilter = '') {
    TestBed.resetTestingModule();
    const initialState = buildMockState({
      core: {environment: {data_location: '/logs', window_title: ''}},
      app_routing: {activeRoute: buildExperimentRouteFromId('e')},
      runs: {
        data: {regexFilter},
        ui: {catalogWindow: WINDOW, selectionRestored: false},
      } as any,
    });
    const allReducers = Object.fromEntries(
      Object.entries(initialState).map(([key, initial]) => [
        key,
        key === RUNS_FEATURE_KEY ? reducers : (state = initial) => state,
      ])
    ) as Record<string, ActionReducer<any, Action>>;
    TestBed.configureTestingModule({
      imports: [
        StoreModule.forRoot(allReducers, {initialState}),
        EffectsModule.forRoot([
          RunsEffects,
          RunsLocalStorageEffects,
          RunGroupsLocalStorageEffects,
        ]),
      ],
      providers: [{provide: RunsDataSource, useValue: {fetchRunsPage}}],
    });
    store = TestBed.inject(Store);
    reload();
  }

  function reload() {
    store.dispatch(actions.runCatalogWindowChanged(WINDOW));
  }

  function select(runNames: string[]) {
    const wanted = new Set(runNames);
    for (const name of new Set([...getSelected(), ...runNames])) {
      if (getSelected().includes(name) !== wanted.has(name)) {
        store.dispatch(actions.runSelectionToggled({runId: `e/${name}`}));
      }
    }
  }

  function saveGroup(regexString: string) {
    store.dispatch(actions.runSelectorRegexFilterChanged({regexString}));
    store.dispatch(actions.runGroupSaved());
  }

  function getSelected(): string[] {
    let selected: string[] = [];
    store
      .select(getRunSelectionMap)
      .subscribe((selection) => {
        selected = [...selection]
          .filter(([, isSelected]) => isSelected)
          .map(([id]) => id.slice(2));
      })
      .unsubscribe();
    return selected.sort();
  }

  beforeEach(() => {
    window.localStorage.clear();
    names = ['ppo_1', 'ppo_2', 'sac_1', 'sac_2', 'sac_3', 'sac_4'];
    openPage();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('selects every match, and matches that appear later', () => {
    select([]);
    saveGroup('ppo');
    expect(getSelected()).toEqual(['ppo_1', 'ppo_2']);

    names.push('ppo_3');
    reload();
    expect(getSelected()).toEqual(['ppo_1', 'ppo_2', 'ppo_3']);

    names.push('ppo_4');
    openPage('ppo');
    expect(getSelected()).toEqual(['ppo_1', 'ppo_2', 'ppo_3', 'ppo_4']);
  });

  it('keeps picked runs until all of them are selected', () => {
    select([]);
    saveGroup('sac');
    store.dispatch(actions.runSelectionToggled({runId: 'e/sac_2'}));
    reload();
    expect(getSelected()).toEqual(['sac_1', 'sac_3', 'sac_4']);

    store.dispatch(actions.runSelectionToggled({runId: 'e/sac_2'}));
    names.push('sac_5');
    reload();
    expect(getSelected()).toEqual([
      'sac_1',
      'sac_2',
      'sac_3',
      'sac_4',
      'sac_5',
    ]);
  });

  it('keeps picked runs while the list lacks the others', () => {
    select(['sac_1', 'sac_2']);
    saveGroup('sac');
    const all = names;
    names = ['sac_1'];
    reload();
    names = all;
    reload();
    expect(getSelected()).toEqual(['sac_1', 'sac_2']);
  });

  it('follows matches when saved with all of them selected', () => {
    select(['ppo_1', 'ppo_2']);
    saveGroup('ppo');
    names.push('ppo_3');
    reload();
    expect(getSelected()).toEqual(['ppo_1', 'ppo_2', 'ppo_3']);
  });

  it('keeps all runs selected in a group larger than the window', () => {
    select(['sac_1']);
    saveGroup('sac');
    expect(getSelected()).toEqual(['sac_1']);
    store.dispatch(actions.selectAllRuns());
    store.dispatch(actions.runGroupActivated({groupId: null}));
    expect(getSelected()).toEqual(['sac_1']);
    store.dispatch(actions.runGroupActivated({groupId: '1'}));
    expect(getSelected()).toEqual(['sac_1', 'sac_2', 'sac_3', 'sac_4']);
  });

  it('returns to the ungrouped selection after opening the page anew', () => {
    select(['ppo_1', 'sac_4']);
    saveGroup('ppo_2');
    expect(getSelected()).toEqual(['ppo_2']);

    openPage('ppo_2');
    expect(getSelected()).toEqual(['ppo_2']);
    store.dispatch(actions.runGroupActivated({groupId: null}));
    expect(getSelected()).toEqual(['ppo_1', 'sac_4']);

    store.dispatch(actions.runGroupActivated({groupId: '1'}));
    // Without the filter in the URL, the group is not active.
    openPage();
    let activeId: string | null = '1';
    store
      .select(getActiveRunGroupId)
      .subscribe((id) => (activeId = id))
      .unsubscribe();
    expect(activeId).toBeNull();
    expect(getSelected()).toEqual(['ppo_1', 'sac_4']);
  });

  it('restores picked runs without the stored selection', () => {
    select(['sac_1', 'sac_4']);
    saveGroup('sac');
    window.localStorage.removeItem('_tb_run_state.v1');
    openPage('sac');
    expect(getSelected()).toEqual(['sac_1', 'sac_4']);
  });
});
