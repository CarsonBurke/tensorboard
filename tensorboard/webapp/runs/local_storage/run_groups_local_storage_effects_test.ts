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
import {provideMockActions} from '@ngrx/effects/testing';
import {Action, Store} from '@ngrx/store';
import {MockStore} from '@ngrx/store/testing';
import {ReplaySubject, Subscription} from 'rxjs';
import {State} from '../../app_state';
import {
  getActiveRunGroupId,
  getEnvironment,
  getExperimentIdsFromRoute,
  getRunSelectorRegexFilter,
  getSavedRunGroups,
  getUngroupedRunView,
} from '../../selectors';
import {provideMockTbStore} from '../../testing/utils';
import * as runsActions from '../actions';
import {SavedRunGroup} from '../types';
import {RunGroupsDataSource, TEST_ONLY} from './run_groups_data_source';
import {RunGroupsLocalStorageEffects} from './run_groups_local_storage_effects';
import {getNamespace} from './runs_local_storage_effects';

const GROUP: SavedRunGroup = {
  id: '1',
  name: 'PPO',
  regex: 'ppo',
  isLive: true,
  runIds: ['a'],
};
const NAMESPACE = getNamespace('/logs', ['exp'])!;

describe('run groups local storage', () => {
  let actions: ReplaySubject<Action>;
  let store: MockStore<State>;
  let dataSource: RunGroupsDataSource;
  let dispatched: Action[];
  let subscription: Subscription;

  beforeEach(async () => {
    window.localStorage.removeItem(TEST_ONLY.STORAGE_KEY);
    window.sessionStorage.removeItem(TEST_ONLY.ACTIVE_STORAGE_KEY);
    actions = new ReplaySubject<Action>(1);
    await TestBed.configureTestingModule({
      providers: [
        provideMockActions(actions),
        provideMockTbStore(),
        RunGroupsLocalStorageEffects,
      ],
    }).compileComponents();
    store = TestBed.inject<Store<State>>(Store) as MockStore<State>;
    dataSource = TestBed.inject(RunGroupsDataSource);
    dispatched = [];
    subscription = new Subscription();
    store.overrideSelector(getEnvironment, {
      data_location: '/logs',
      window_title: '',
    });
    store.overrideSelector(getExperimentIdsFromRoute, ['exp']);
    store.overrideSelector(getSavedRunGroups, []);
    store.overrideSelector(getActiveRunGroupId, null);
    store.overrideSelector(getRunSelectorRegexFilter, '');
  });

  afterEach(() => {
    subscription.unsubscribe();
    store?.resetSelectors();
    window.localStorage.removeItem(TEST_ONLY.STORAGE_KEY);
    window.sessionStorage.removeItem(TEST_ONLY.ACTIVE_STORAGE_KEY);
  });

  function hydrate() {
    store.refreshState();
    const effects = TestBed.inject(RunGroupsLocalStorageEffects);
    subscription.add(
      effects.hydrateRunGroups$.subscribe((action: Action) =>
        dispatched.push(action)
      )
    );
  }

  it('restores the active group only when the URL still has its filter', () => {
    dataSource.setState(NAMESPACE, {groups: [GROUP], activeGroupId: '1'});
    store.overrideSelector(getRunSelectorRegexFilter, 'ppo');
    hydrate();
    store.overrideSelector(getRunSelectorRegexFilter, 'other');
    hydrate();

    expect(dispatched).toEqual([
      runsActions.runGroupsHydrated({
        groups: [GROUP],
        activeGroupId: '1',
        isFromAnotherTab: false,
      }),
      runsActions.runGroupsHydrated({
        groups: [GROUP],
        activeGroupId: null,
        isFromAnotherTab: false,
      }),
    ]);
  });

  it('picks up groups that another tab saved', () => {
    hydrate();
    dataSource.setState(NAMESPACE, {groups: [GROUP], activeGroupId: '1'});
    window.dispatchEvent(
      new StorageEvent('storage', {key: TEST_ONLY.STORAGE_KEY})
    );

    expect(dispatched).toEqual([
      runsActions.runGroupsHydrated({
        groups: [],
        activeGroupId: null,
        isFromAnotherTab: false,
      }),
      runsActions.runGroupsHydrated({
        groups: [GROUP],
        activeGroupId: null,
        isFromAnotherTab: true,
      }),
    ]);
  });

  it('keeps its own active group when another tab leaves theirs', () => {
    const ungroupedView = {regex: 'x', runIds: ['b']};
    dataSource.setState(NAMESPACE, {
      groups: [GROUP],
      activeGroupId: '1',
      ungroupedView,
    });
    // Tabs share only the local storage.
    window.localStorage.setItem(
      TEST_ONLY.STORAGE_KEY,
      JSON.stringify({
        [NAMESPACE]: {
          groups: [{...GROUP, name: 'Theirs'}],
          activeGroupId: null,
        },
      })
    );
    store.overrideSelector(getRunSelectorRegexFilter, 'ppo');
    hydrate();

    expect(dispatched).toEqual([
      runsActions.runGroupsHydrated({
        groups: [{...GROUP, name: 'Theirs'}],
        activeGroupId: '1',
        ungroupedView,
        isFromAnotherTab: false,
      }),
    ]);
  });

  it('stores the groups of each log directory separately', () => {
    dataSource.setState('other', {groups: [GROUP], activeGroupId: null});
    store.overrideSelector(getSavedRunGroups, [{...GROUP, name: 'Mine'}]);
    store.overrideSelector(getActiveRunGroupId, '1');
    store.overrideSelector(getUngroupedRunView, {regex: 'x', runIds: ['b']});
    store.refreshState();
    subscription.add(
      TestBed.inject(RunGroupsLocalStorageEffects).persistRunGroups$.subscribe()
    );
    actions.next(runsActions.runGroupSaved());

    expect(dataSource.getState(NAMESPACE)).toEqual({
      groups: [{...GROUP, name: 'Mine'}],
      activeGroupId: '1',
      ungroupedView: {regex: 'x', runIds: ['b']},
    });
    expect(dataSource.getState('other').groups).toEqual([GROUP]);
  });

  it('goes without storage when the browser blocks it', () => {
    const storages = (['localStorage', 'sessionStorage'] as const).map((name) =>
      spyOnProperty(window, name).and.throwError('SecurityError')
    );
    expect(() =>
      dataSource.setState(NAMESPACE, {groups: [GROUP], activeGroupId: '1'})
    ).not.toThrow();
    expect(dataSource.getState(NAMESPACE)).toEqual({
      groups: [],
      activeGroupId: null,
    });
    storages.forEach((storage) => storage.and.callThrough());
  });

  it('drops stored groups that it cannot use', () => {
    window.localStorage.setItem(
      TEST_ONLY.STORAGE_KEY,
      JSON.stringify({
        [NAMESPACE]: {
          groups: [null, {id: '2', regex: '('}, {id: '3', regex: 'x'}, GROUP],
        },
      })
    );
    window.sessionStorage.setItem(
      TEST_ONLY.ACTIVE_STORAGE_KEY,
      JSON.stringify({[NAMESPACE]: {activeGroupId: '2'}})
    );
    expect(dataSource.getState(NAMESPACE)).toEqual({
      groups: [
        {id: '3', name: '', regex: 'x', isLive: true, runIds: []},
        GROUP,
      ],
      activeGroupId: null,
    });

    window.localStorage.setItem(TEST_ONLY.STORAGE_KEY, '{');
    expect(dataSource.getState(NAMESPACE).groups).toEqual([]);
  });
});
