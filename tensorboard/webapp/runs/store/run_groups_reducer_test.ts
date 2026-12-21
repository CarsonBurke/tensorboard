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
import {Action} from '@ngrx/store';
import * as actions from '../actions';
import {SavedRunGroup} from '../types';
import {reducers} from './runs_reducers';
import {RunsState} from './runs_types';
import {buildRun, buildRunsState} from './testing';

function buildGroup(override: Partial<SavedRunGroup> = {}): SavedRunGroup {
  return {
    id: '1',
    name: '',
    regex: 'ppo',
    isLive: false,
    runIds: ['ppo_1'],
    ...override,
  };
}

const RUN_IDS = ['ppo_1', 'ppo_2', 'sac_1', 'sac_2'];

function buildState(
  selected: string[],
  regexFilter = '',
  groups: SavedRunGroup[] = [],
  activeRunGroupId: string | null = null
): RunsState {
  return buildRunsState(
    {
      runIds: {eid: RUN_IDS},
      runIdToExpId: Object.fromEntries(RUN_IDS.map((id) => [id, 'eid'])),
      runMetadata: Object.fromEntries(
        RUN_IDS.map((id) => [id, buildRun({id, name: id})])
      ),
      regexFilter,
    },
    {
      selectionState: new Map(RUN_IDS.map((id) => [id, selected.includes(id)])),
      savedRunGroups: groups,
      activeRunGroupId,
    }
  );
}

function reduce(state: RunsState, ...all: Action[]): RunsState {
  return all.reduce((next, action) => reducers(next, action), state);
}

function getSelected({ui}: RunsState): string[] {
  return [...ui.selectionState].filter(([, on]) => on).map(([id]) => id);
}

describe('run groups', () => {
  it('saves the filter with the matching selection and activates it', () => {
    const state = reduce(
      buildState(['ppo_1', 'sac_1'], 'ppo'),
      actions.runGroupSaved()
    );

    expect(state.ui.savedRunGroups).toEqual([buildGroup()]);
    expect(state.ui.activeRunGroupId).toBe('1');
    expect(getSelected(state)).toEqual(['ppo_1']);
  });

  it('follows new matches when all or none of them were selected', () => {
    const loaded = (runIds: string[]) =>
      actions.runGroupMatchesLoaded({groupId: '1', regex: 'ppo', runIds});
    for (const selected of [[], ['ppo_1', 'ppo_2']]) {
      const state = reduce(
        buildState(selected, 'ppo'),
        actions.runGroupSaved(),
        loaded(['ppo_1', 'ppo_2']),
        loaded(['ppo_1', 'ppo_2', 'ppo_3'])
      );
      expect(getSelected(state)).toEqual(['ppo_1', 'ppo_2', 'ppo_3']);
    }
  });

  it('keeps runs that are selected but not loaded', () => {
    const state = reduce(
      buildState([], 'ppo', [buildGroup()], '1'),
      actions.runPageSelectionToggled({runIds: ['ppo_1', 'eid/ppo_9']})
    );
    expect(state.ui.savedRunGroups[0].runIds).toEqual(['ppo_1', 'eid/ppo_9']);
  });

  it('adds no run of the last filter that does not match', () => {
    const state = buildState(['ppo_1'], 'ppo', [buildGroup()], '1');
    const toggle = actions.runSelectionToggled({runId: 'sac_1'});
    state.data.catalog = {
      query: '',
      runIds: RUN_IDS,
      totals: {eid: 4},
      offset: 0,
    };
    expect(getSelected(reduce(state, toggle))).toEqual(['ppo_1']);
    expect(
      getSelected(reduce(state, actions.singleRunSelected({runId: 'sac_1'})))
    ).toEqual(['ppo_1']);

    // Such a click does not stop the group from following new runs either.
    const live = buildGroup({isLive: true});
    const liveState = {
      ...state,
      ui: {...state.ui, savedRunGroups: [live]},
    };
    expect(reduce(liveState, toggle).ui.savedRunGroups).toEqual([live]);

    // Runs that do match can be picked already.
    const add = actions.runSelectionToggled({runId: 'ppo_2'});
    const remove = actions.runSelectionToggled({runId: 'ppo_1'});
    expect(getSelected(reduce(state, add))).toEqual(['ppo_1', 'ppo_2']);
    expect(getSelected(reduce(state, add, remove))).toEqual(['ppo_2']);
    expect(getSelected(reduce(state, remove))).toEqual([]);

    state.data.catalog = {...state.data.catalog, query: 'ppo'};
    expect(getSelected(reduce(state, toggle))).toEqual(['ppo_1', 'sac_1']);
  });

  it('keeps its runs when something else changes the selection', () => {
    const state = reduce(
      buildState(['ppo_1'], 'ppo', [buildGroup()], '1'),
      actions.runLocalStorageHydrated({
        runIds: RUN_IDS,
        selection: {ppo_1: false, sac_1: true},
        selectionOrder: ['ppo_1', 'sac_1'],
        colorOverrides: {},
        restoredSelection: true,
      })
    );
    expect(getSelected(state)).toEqual(['ppo_1']);
  });

  it('restores the active group and what to return to from it', () => {
    const state = reduce(
      buildState(['ppo_2'], 'ppo'),
      actions.runGroupsHydrated({
        groups: [buildGroup()],
        activeGroupId: '1',
        ungroupedView: {regex: 'x', runIds: ['sac_1']},
        isFromAnotherTab: false,
      })
    );
    expect(getSelected(state)).toEqual(['ppo_1']);

    const ungrouped = reduce(state, actions.runGroupActivated({groupId: null}));
    expect(ungrouped.data.regexFilter).toBe('x');
    expect(getSelected(ungrouped)).toEqual(['sac_1']);
  });

  it('does not save an empty, invalid or already saved filter', () => {
    for (const regex of ['', '(']) {
      const state = reduce(buildState([], regex), actions.runGroupSaved());
      expect(state.ui.savedRunGroups).toEqual([]);
    }
    const state = reduce(
      buildState([], 'ppo', [buildGroup()]),
      actions.runGroupSaved()
    );
    expect(state.ui.savedRunGroups.length).toBe(1);
    expect(state.ui.activeRunGroupId).toBe('1');
  });

  it('switches filter and selection, and returns to the ungrouped view', () => {
    const groups = [
      buildGroup(),
      buildGroup({id: '2', regex: 'sac', runIds: ['sac_2', 'sac_1']}),
    ];
    let state = reduce(
      buildState(['ppo_2', 'sac_1'], '_', groups),
      actions.runGroupActivated({groupId: '1'})
    );
    expect(state.data.regexFilter).toBe('ppo');
    expect(getSelected(state)).toEqual(['ppo_1']);

    state = reduce(state, actions.runGroupActivated({groupId: '2'}));
    expect(state.data.regexFilter).toBe('sac');
    expect(getSelected(state)).toEqual(['sac_2', 'sac_1']);

    state = reduce(state, actions.runGroupActivated({groupId: null}));
    expect(state.data.regexFilter).toBe('_');
    expect(getSelected(state)).toEqual(['ppo_2', 'sac_1']);
  });

  it('keeps the colors of runs when switching back and forth', () => {
    const groups = [
      buildGroup(),
      buildGroup({id: '2', regex: 'sac', runIds: ['sac_1']}),
    ];
    const first = reduce(
      buildState([], '', groups),
      actions.runGroupActivated({groupId: '1'})
    );
    const again = reduce(
      first,
      actions.runGroupActivated({groupId: '2'}),
      actions.runGroupActivated({groupId: '1'})
    );
    expect(again.data.colorIdToPaletteIndex).toEqual(
      first.data.colorIdToPaletteIndex
    );
  });

  it('remembers runs that the user toggles in the active group', () => {
    let state = reduce(
      buildState(['ppo_1'], 'ppo', [buildGroup()], '1'),
      actions.runSelectionToggled({runId: 'ppo_2'})
    );
    expect(state.ui.savedRunGroups[0].runIds).toEqual(['ppo_1', 'ppo_2']);

    state = reduce(state, actions.runSelectionToggled({runId: 'ppo_1'}));
    expect(state.ui.savedRunGroups[0].runIds).toEqual(['ppo_2']);
    expect(state.ui.savedRunGroups[0].isLive).toBe(false);
  });

  it('leaves the group when the filter changes, without changing it', () => {
    const state = reduce(
      buildState(['ppo_1'], 'ppo', [buildGroup()], '1'),
      actions.runSelectorRegexFilterChanged({regexString: 'pp'})
    );
    expect(state.ui.activeRunGroupId).toBeNull();
    expect(state.ui.savedRunGroups).toEqual([buildGroup()]);
  });

  it('adds new matches to a live group after the runs it had', () => {
    const live = buildGroup({isLive: true, runIds: ['ppo_2']});
    const state = reduce(
      buildState(['ppo_2'], 'ppo', [live], '1'),
      actions.runGroupMatchesLoaded({
        groupId: '1',
        regex: 'ppo',
        runIds: ['ppo_1', 'ppo_2'],
      })
    );
    expect(state.ui.savedRunGroups[0].runIds).toEqual(['ppo_2', 'ppo_1']);
    expect(getSelected(state)).toEqual(['ppo_2', 'ppo_1']);
  });

  it('ignores matches for a group with picked runs', () => {
    const before = buildState(['ppo_1'], 'ppo', [buildGroup()], '1');
    const state = reduce(
      before,
      actions.runGroupMatchesLoaded({
        groupId: '1',
        regex: 'ppo',
        runIds: ['ppo_2'],
      })
    );
    expect(state.ui.savedRunGroups).toEqual(before.ui.savedRunGroups);
    expect(getSelected(state)).toEqual(['ppo_1']);
  });

  it('renames without touching the runs, and refilters the active group', () => {
    const before = buildState(['ppo_1'], 'ppo', [buildGroup()], '1');
    let state = reduce(
      before,
      actions.runGroupEdited({groupId: '1', name: 'PPO', regex: 'ppo'})
    );
    expect(state.ui.savedRunGroups).toEqual([buildGroup({name: 'PPO'})]);

    state = reduce(
      state,
      actions.runGroupEdited({groupId: '1', name: 'SAC', regex: 'sac'})
    );
    expect(state.ui.savedRunGroups).toEqual([
      buildGroup({name: 'SAC', regex: 'sac', isLive: true, runIds: []}),
    ]);
    expect(state.data.regexFilter).toBe('sac');
    expect(state.ui.activeRunGroupId).toBe('1');
  });

  it('keeps the filter and the selection when the active group goes', () => {
    const state = reduce(
      buildState(['ppo_1'], 'ppo', [buildGroup()], '1'),
      actions.runGroupDeleted({groupId: '1'})
    );
    expect(state.ui.savedRunGroups).toEqual([]);
    expect(state.ui.activeRunGroupId).toBeNull();
    expect(state.data.regexFilter).toBe('ppo');
    expect(getSelected(state)).toEqual(['ppo_1']);
  });
});
