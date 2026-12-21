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
import {Action, createReducer, on} from '@ngrx/store';
import {isValidRegex} from '../../util/matcher';
import * as runsActions from '../actions';
import {SavedRunGroup} from '../types';
import {RunId, RunsState} from './runs_types';

/** Whether the name in a run id, which is `<experiment id>/<name>`, matches. */
function createIdMatcher(regex: string): (id: RunId) => boolean {
  const matcher = new RegExp(regex, 'i');
  // Not every selected run is loaded, so its metadata may not be there yet.
  return (id) => matcher.test(id.slice(id.indexOf('/') + 1));
}

function getSelectedRunIds({ui}: RunsState): RunId[] {
  return [...ui.selectionState]
    .filter(([, selected]) => selected)
    .map(([id]) => id);
}

/** Selects exactly `runIds`, in that order. */
function withSelection(state: RunsState, runIds: RunId[]): RunsState {
  const selectionState = new Map<RunId, boolean>();
  for (const id of state.ui.selectionState.keys()) {
    selectionState.set(id, false);
  }
  for (const id of runIds) {
    // Selected entries iterate in selection order.
    selectionState.delete(id);
    selectionState.set(id, true);
  }
  return {...state, ui: {...state.ui, selectionState}};
}

function withFilter(state: RunsState, regexFilter: string): RunsState {
  return {
    data: {...state.data, regexFilter},
    ui: {
      ...state.ui,
      catalogWindow: {...(state.ui.catalogWindow ?? {limit: 100}), offset: 0},
    },
  };
}

function withGroup(state: RunsState, group: SavedRunGroup): RunsState {
  return {
    ...state,
    ui: {
      ...state.ui,
      savedRunGroups: state.ui.savedRunGroups.map((other) =>
        other.id === group.id ? group : other
      ),
    },
  };
}

function findGroup(
  {ui}: RunsState,
  groupId: string | null
): SavedRunGroup | undefined {
  return ui.savedRunGroups.find(({id}) => id === groupId);
}

function activate(state: RunsState, groupId: string | null): RunsState {
  const {ui, data} = state;
  if (groupId === ui.activeRunGroupId) return state;
  let group = findGroup(state, groupId);
  if (groupId !== null && !group) return state;

  let next: RunsState = {...state, ui: {...ui, activeRunGroupId: groupId}};
  if (ui.activeRunGroupId === null) {
    next.ui.ungroupedView = {
      regex: data.regexFilter,
      runIds: getSelectedRunIds(state),
    };
  }
  if (group && !group.runIds.length && !group.isLive) {
    // Nobody returns to a group to see none of it.
    group = {...group, isLive: true};
    next = withGroup(next, group);
  }
  const {regex, runIds} = group ?? ui.ungroupedView;
  return withSelection(withFilter(next, regex), runIds);
}

/** Records what the user selected by hand in the active group. */
function rememberSelection(state: RunsState): RunsState {
  const group = findGroup(state, state.ui.activeRunGroupId);
  if (!group) return state;
  const {catalog, regexFilter} = state.data;
  let runIds = getSelectedRunIds(state);
  if (runIds.length && catalog && catalog.query !== regexFilter) {
    // Until its list arrives, the page still shows the runs of the last filter.
    // Those that are not in the group cannot be added to it.
    const known = new Set(group.runIds);
    const isMatch = createIdMatcher(group.regex);
    runIds = runIds.filter((id) => known.has(id) || isMatch(id));
    const isUnchanged =
      runIds.length === known.size && runIds.every((id) => known.has(id));
    if (!runIds.length || isUnchanged) return state;
  }
  // Whether that is every match is known once the matches are.
  return withGroup(state, {...group, runIds, isLive: false});
}

const reducer = createReducer<RunsState>(
  // Only ever called with the state of the other reducers.
  undefined as unknown as RunsState,
  on(runsActions.runGroupSaved, (state): RunsState => {
    const regex = state.data.regexFilter;
    if (!regex || !isValidRegex(regex)) return state;
    const {savedRunGroups} = state.ui;
    const existing = savedRunGroups.find((group) => group.regex === regex);
    if (existing) return activate(state, existing.id);

    const runIds = getSelectedRunIds(state).filter(createIdMatcher(regex));
    const group: SavedRunGroup = {
      id: String(Math.max(0, ...savedRunGroups.map(({id}) => Number(id))) + 1),
      name: '',
      regex,
      isLive: !runIds.length,
      runIds,
    };
    const next = activate(
      {
        ...state,
        ui: {...state.ui, savedRunGroups: [...savedRunGroups, group]},
      },
      group.id
    );
    // The filter now has a home. Going back should not show it again.
    next.ui.ungroupedView = {...next.ui.ungroupedView, regex: ''};
    return next;
  }),
  on(runsActions.runGroupActivated, (state, {groupId}) =>
    activate(state, groupId)
  ),
  on(runsActions.runGroupEdited, (state, {groupId, name, regex}): RunsState => {
    const group = findGroup(state, groupId);
    if (!group || !regex || !isValidRegex(regex)) return state;
    if (group.regex === regex) return withGroup(state, {...group, name});
    const next = withGroup(state, {
      ...group,
      name,
      regex,
      isLive: true,
      // The rest of the matches follow.
      runIds: group.runIds.filter(createIdMatcher(regex)),
    });
    return state.ui.activeRunGroupId === groupId
      ? withFilter(next, regex)
      : next;
  }),
  on(runsActions.runGroupDeleted, (state, {groupId}): RunsState => {
    const {savedRunGroups, activeRunGroupId} = state.ui;
    return {
      ...state,
      ui: {
        ...state.ui,
        savedRunGroups: savedRunGroups.filter(({id}) => id !== groupId),
        // The filter and the selection stay, so that saving undoes this.
        activeRunGroupId:
          activeRunGroupId === groupId ? null : activeRunGroupId,
      },
    };
  }),
  on(
    runsActions.runGroupMatchesLoaded,
    (state, {groupId, regex, runIds}): RunsState => {
      const group = findGroup(state, groupId);
      if (group?.regex !== regex) return state;
      const picked = new Set(group.runIds);
      const isLive =
        group.isLive ||
        (runIds.length > 0 && runIds.every((id) => picked.has(id)));
      if (!isLive) return state;
      // Runs that were there keep their place, and with it their color.
      const matches = new Set(runIds);
      return withGroup(state, {
        ...group,
        isLive,
        runIds: [
          ...new Set([
            ...group.runIds.filter((id) => matches.has(id)),
            ...runIds,
          ]),
        ],
      });
    }
  ),
  on(
    runsActions.runGroupsHydrated,
    (state, {groups, activeGroupId, ungroupedView}): RunsState => ({
      ...state,
      ui: {
        ...state.ui,
        savedRunGroups: groups,
        activeRunGroupId: activeGroupId,
        ungroupedView:
          state.ui.activeRunGroupId === null
            ? ungroupedView ?? {regex: '', runIds: getSelectedRunIds(state)}
            : state.ui.ungroupedView,
      },
    })
  ),
  on(
    runsActions.runSelectionToggled,
    runsActions.singleRunSelected,
    runsActions.runPageSelectionToggled,
    rememberSelection
  )
);

/**
 * Saved groups tie the filter, which is data, to the selection, which is UI
 * state, so they are reduced on top of both.
 *
 * The runs of the active group are the selection. Users change both at once,
 * and whatever else would change the selection, such as new runs that are
 * selected by default or a restored selection, does not apply to the group.
 */
export function reduceRunGroups(
  previous: RunsState | undefined,
  state: RunsState,
  action: Action
): RunsState {
  const next = reducer(state, action);
  const {activeRunGroupId, selectionState} = next.ui;
  if (activeRunGroupId === null) return next;
  const group = findGroup(next, activeRunGroupId);
  // However the filter changed, another one is no longer that of the group.
  if (group?.regex !== next.data.regexFilter) {
    return {...next, ui: {...next.ui, activeRunGroupId: null}};
  }
  if (
    previous?.ui.selectionState === selectionState &&
    findGroup(previous, activeRunGroupId) === group
  ) {
    return next;
  }
  const selected = getSelectedRunIds(next);
  return selected.length === group.runIds.length &&
    selected.every((id, index) => id === group.runIds[index])
    ? next
    : withSelection(next, group.runIds);
}
