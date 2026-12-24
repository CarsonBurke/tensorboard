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
import {
  Action,
  ActionReducer,
  combineReducers,
  createReducer,
  on,
} from '@ngrx/store';
import {areSameRouteKindAndExperiments} from '../../app_routing';
import {stateRehydratedFromUrl} from '../../app_routing/actions';
import {createNamespaceContextedState} from '../../app_routing/namespaced_state_reducer_helper';
import {RouteKind} from '../../app_routing/types';
import * as hparamsActions from '../../hparams/_redux/hparams_actions';
import {DataLoadState} from '../../types/data';
import {hasOwn} from '../../util/lang';
import {composeReducers} from '../../util/ngrx';
import * as runsActions from '../actions';
import {
  catalogCoversAllRuns,
  createRunMetricHeader,
  GroupByKey,
  URLDeserializedState,
} from '../types';
import {
  MAX_NUM_RUNS_TO_ENABLE_BY_DEFAULT,
  RunsDataNamespacedState,
  RunsDataNonNamespacedState,
  RunsDataState,
  RunsState,
  RunsUiNamespacedState,
  RunsUiNonNamespacedState,
  RunsUiState,
} from './runs_types';
import {DEFAULT_PALETTE} from '../../util/colors';
import {reduceRunGroups} from './run_groups_reducer';
import {allocatePaletteIndices, createGroupBy, groupRuns} from './utils';
import {ColumnHeaderType, SortingOrder} from '../../widgets/data_table/types';

/** Assign a stable palette index without keeping a visited-group catalog. */
function catalogColorId(groupId: string): number {
  let hash = 0;
  for (let i = 0; i < groupId.length; i++) {
    hash = (Math.imul(hash, 31) + groupId.charCodeAt(i)) | 0;
  }
  return hash >>> 0;
}

const {
  initialState: dataInitialState,
  reducers: dataNamespaceContextedReducers,
} = createNamespaceContextedState<
  RunsDataNamespacedState,
  RunsDataNonNamespacedState
>(
  {
    runColorOverrideForGroupBy: new Map(),
    defaultRunColorIdForGroupBy: new Map(),
    groupKeyToColorId: new Map(),
    colorIdToPaletteIndex: new Map(),
    initialGroupBy: {key: GroupByKey.RUN},
    userSetGroupByKey: null,
    colorGroupRegexString: '',
    regexFilter: '',
  },
  {
    runIds: {},
    runIdToExpId: {},
    runMetadata: {},
    runsLoadState: {},
  },
  /* onNavigated() */
  (state, oldRoute, newRoute) => {
    if (!areSameRouteKindAndExperiments(oldRoute, newRoute)) {
      return {
        ...state,
        initialGroupBy: {
          key:
            newRoute.routeKind === RouteKind.COMPARE_EXPERIMENT
              ? GroupByKey.EXPERIMENT
              : GroupByKey.RUN,
        },
      };
    }
    return state;
  }
);

const dataReducer: ActionReducer<RunsDataState, Action> = createReducer(
  dataInitialState,
  // Color grouping potentially is an expensive operation and assigning colors
  // on route changes may not actually be effective at all. Because we are
  // using NamespaceContextedState, color assignment and groupBy information
  // should not go out of sync. That is, for a given route, the condition in
  // which the colors get assigned are (1) when user changes groupBy and (2)
  // when new runs are fetched (new runs added or runs removed). Both of those
  // cases are handled by their respective reducer functions and, while there is
  // no strong guarantees at the moment, because we are using
  // NamespaceContextedState, even if new runs are fetched for a route that is
  // not active, refresh of a background experiment data will not result in
  // correct state update.
  //
  // While user can change groupBy state in the URL to trigger (1), that will
  // result in browser postback and the app will rebootstrap anyways.
  //
  // Given above, and given that user can go back and forth in history to cause
  // `stateRehydratedFromUrl` often, it would be computationally wasteful to
  // reassign the color as it will exactly be the same.
  on(stateRehydratedFromUrl, (state, {routeKind, partialState}) => {
    if (
      routeKind !== RouteKind.COMPARE_EXPERIMENT &&
      routeKind !== RouteKind.EXPERIMENT
    ) {
      return state;
    }

    const dehydratedState = partialState as URLDeserializedState;
    const groupBy = dehydratedState.runs.groupBy;
    const regexFilter = dehydratedState.runs.regexFilter ?? '';

    if (!groupBy && dehydratedState.runs.regexFilter === null) {
      return state;
    }

    let {colorGroupRegexString, userSetGroupByKey} = state;
    if (groupBy) {
      const regexString =
        groupBy.key === GroupByKey.REGEX ||
        groupBy.key === GroupByKey.REGEX_BY_EXP
          ? groupBy.regexString
          : state.colorGroupRegexString;
      colorGroupRegexString = regexString;
      userSetGroupByKey = groupBy.key ?? null;
    }

    return {
      ...state,
      colorGroupRegexString,
      regexFilter,
      userSetGroupByKey,
    };
  }),
  on(runsActions.fetchRunsRequested, (state, action) => {
    const nextRunsLoadState = {...state.runsLoadState};
    for (const eid of action.requestedExperimentIds) {
      if (!nextRunsLoadState[eid]) {
        nextRunsLoadState[eid] = {
          lastLoadedTimeInMs: null,
          state: DataLoadState.LOADING,
        };
      } else {
        nextRunsLoadState[eid] = {
          ...nextRunsLoadState[eid],
          state: DataLoadState.LOADING,
        };
      }
    }

    return {...state, runsLoadState: nextRunsLoadState};
  }),
  on(runsActions.fetchRunsSucceeded, (state, action): RunsDataState => {
    const nextRunIds: RunsDataState['runIds'] = action.catalog
      ? {}
      : {...state.runIds};
    const nextRunMetadata: RunsDataState['runMetadata'] = action.catalog
      ? {}
      : {...state.runMetadata};
    const nextRunIdToExpId: RunsDataState['runIdToExpId'] = action.catalog
      ? {}
      : {...state.runIdToExpId};
    const nextRunsLoadState = {...state.runsLoadState};

    for (const eid of Object.keys(action.newRuns)) {
      const {runs} = action.newRuns[eid];
      nextRunIds[eid] = runs.map(({id}) => id);
      nextRunsLoadState[eid] = {
        ...nextRunsLoadState[eid],
        lastLoadedTimeInMs: Date.now(),
        state: DataLoadState.LOADED,
      };

      for (const run of runs) {
        nextRunMetadata[run.id] = {
          ...run,
          // fetchRunsSucceeded once contained hparam and metric information.
          // No longer. These are always null in state and augmented downstream
          // by the hparams feature.
          hparams: null,
          metrics: null,
        };
        nextRunIdToExpId[run.id] = eid;
      }
    }

    const next: RunsDataState = {
      ...state,
      runIds: nextRunIds,
      runIdToExpId: nextRunIdToExpId,
      runMetadata: nextRunMetadata,
      runsLoadState: nextRunsLoadState,
    };
    if (action.catalog) {
      next.catalog = action.catalog;
    } else {
      delete next.catalog;
    }
    return next;
  }),
  on(runsActions.fetchRunsFailed, (state, action) => {
    const nextRunsLoadState = {...state.runsLoadState};
    for (const eid of action.requestedExperimentIds) {
      if (!nextRunsLoadState[eid]) {
        nextRunsLoadState[eid] = {
          lastLoadedTimeInMs: null,
          state: DataLoadState.FAILED,
        };
      } else {
        nextRunsLoadState[eid] = {
          ...nextRunsLoadState[eid],
          state: DataLoadState.FAILED,
        };
      }
    }
    return {...state, runsLoadState: nextRunsLoadState};
  }),
  on(
    runsActions.fetchRunsSucceeded,
    (state, {runsForAllExperiments, expNameByExpId, catalog}) => {
      const groupKeyToColorId = catalog
        ? new Map<string, number>()
        : new Map(state.groupKeyToColorId);
      const defaultRunColorIdForGroupBy = catalog
        ? new Map<string, number>()
        : new Map(state.defaultRunColorIdForGroupBy);
      let groupBy = state.initialGroupBy;
      if (state.userSetGroupByKey !== null) {
        groupBy = createGroupBy(
          state.userSetGroupByKey,
          state.colorGroupRegexString
        );
      }
      const groups = groupRuns(
        groupBy,
        runsForAllExperiments,
        state.runIdToExpId,
        expNameByExpId
      );

      Object.entries(groups.matches).forEach(([groupId, runs]) => {
        const colorId = catalog
          ? catalogColorId(groupId)
          : groupKeyToColorId.get(groupId) ?? groupKeyToColorId.size;
        groupKeyToColorId.set(groupId, colorId);

        for (const run of runs) {
          defaultRunColorIdForGroupBy.set(run.id, colorId);
        }
      });

      // unassign color for nonmatched runs to apply default unassigned style
      for (const run of groups.nonMatches) {
        defaultRunColorIdForGroupBy.set(run.id, -1);
      }

      return {
        ...state,
        defaultRunColorIdForGroupBy,
        groupKeyToColorId,
      };
    }
  ),
  on(
    runsActions.runGroupByChanged,
    (
      state: RunsDataState,
      {experimentIds, groupBy, expNameByExpId}
    ): RunsDataState => {
      // Reset the groupKeyToColorId
      const groupKeyToColorId = new Map<string, number>();
      const defaultRunColorIdForGroupBy = new Map(
        state.defaultRunColorIdForGroupBy
      );

      const allRuns = experimentIds
        .flatMap((experimentId) => state.runIds[experimentId])
        .map((runId) => state.runMetadata[runId]);

      const groups = groupRuns(
        groupBy,
        allRuns,
        state.runIdToExpId,
        expNameByExpId
      );

      Object.entries(groups.matches).forEach(([groupId, runs]) => {
        const colorId = state.catalog
          ? catalogColorId(groupId)
          : groupKeyToColorId.get(groupId) ?? groupKeyToColorId.size;
        groupKeyToColorId.set(groupId, colorId);

        for (const run of runs) {
          defaultRunColorIdForGroupBy.set(run.id, colorId);
        }
      });

      // unassign color for nonmatched runs to apply default unassigned style
      for (const run of groups.nonMatches) {
        defaultRunColorIdForGroupBy.set(run.id, -1);
      }

      const updatedRegexString =
        groupBy.key === GroupByKey.REGEX ||
        groupBy.key === GroupByKey.REGEX_BY_EXP
          ? groupBy.regexString
          : state.colorGroupRegexString;

      return {
        ...state,
        colorGroupRegexString: updatedRegexString,
        userSetGroupByKey: groupBy.key,
        defaultRunColorIdForGroupBy,
        groupKeyToColorId,
        // The new groups reuse the ids of the old ones. Start over so that they
        // get the colors the grouping dialog previewed.
        colorIdToPaletteIndex: new Map(),
        // Resets the color override when the groupBy changes.
        runColorOverrideForGroupBy: new Map(),
      };
    }
  ),
  on(runsActions.runColorChanged, (state, {runId, newColor}) => {
    const nextRunColorOverride = new Map(state.runColorOverrideForGroupBy);
    nextRunColorOverride.set(runId, newColor);

    return {...state, runColorOverrideForGroupBy: nextRunColorOverride};
  }),
  on(runsActions.runLocalStorageHydrated, (state, {runIds, colorOverrides}) => {
    const nextRunColorOverride = new Map(state.runColorOverrideForGroupBy);
    for (const runId of runIds) {
      if (colorOverrides[runId]) {
        nextRunColorOverride.set(runId, colorOverrides[runId]);
      } else {
        nextRunColorOverride.delete(runId);
      }
    }

    return {...state, runColorOverrideForGroupBy: nextRunColorOverride};
  }),
  on(runsActions.runSelectorRegexFilterChanged, (state, action) => {
    return {
      ...state,
      regexFilter: action.regexString,
    };
  })
);

const dataReducers = composeReducers(
  dataReducer,
  dataNamespaceContextedReducers
);

const {initialState: uiInitialState, reducers: uiNamespaceContextedReducers} =
  createNamespaceContextedState<
    RunsUiNamespacedState,
    RunsUiNonNamespacedState
  >(
    {
      selectionState: new Map<string, boolean>(),
      selectionRestored: false,
      pendingSelectionDefault: false,
      runsTableHeaders: [
        {
          type: ColumnHeaderType.RUN,
          name: 'run',
          displayName: 'Run',
          enabled: true,
          sortable: true,
          removable: false,
          movable: false,
          filterable: false,
        },
      ],
      sortingInfo: {
        name: 'run',
        order: SortingOrder.ASCENDING,
      },
      savedRunGroups: [],
      activeRunGroupId: null,
      ungroupedView: {regex: '', runIds: []},
    },
    {
      runMetricOptions: {tags: [], total: 0},
      runMetricSearchState: DataLoadState.NOT_LOADED,
    },
    /* onNavigated() */
    (state, oldRoute, newRoute) => {
      if (!areSameRouteKindAndExperiments(oldRoute, newRoute)) {
        if (
          newRoute.routeKind === RouteKind.COMPARE_EXPERIMENT &&
          !state.runsTableHeaders.find(
            (header) => header.name === 'experimentAlias'
          )
        ) {
          const newRunsTableHeaders = [
            ...state.runsTableHeaders,
            {
              type: ColumnHeaderType.CUSTOM,
              name: 'experimentAlias',
              displayName: 'Experiment',
              enabled: true,
              movable: false,
              sortable: true,
            },
          ];

          return {
            ...state,
            runsTableHeaders: newRunsTableHeaders,
          };
        }
        if (
          oldRoute?.routeKind === RouteKind.COMPARE_EXPERIMENT &&
          newRoute.routeKind !== RouteKind.COMPARE_EXPERIMENT
        ) {
          const newRunsTableHeaders = state.runsTableHeaders.filter(
            (column) => column.name !== 'experimentAlias'
          );

          return {
            ...state,
            runsTableHeaders: newRunsTableHeaders,
          };
        }
      }
      return state;
    }
  );

const uiReducer: ActionReducer<RunsUiState, Action> = createReducer(
  uiInitialState,
  on(runsActions.runCatalogWindowChanged, (state, {offset, limit}) => ({
    ...state,
    catalogWindow: {offset, limit},
  })),
  on(
    runsActions.runSelectorRegexFilterChanged,
    runsActions.runsTableSortingInfoChanged,
    runsActions.runsRankedByMetric,
    stateRehydratedFromUrl,
    hparamsActions.dashboardHparamFilterAdded,
    hparamsActions.dashboardHparamFilterRemoved,
    hparamsActions.dashboardMetricFilterAdded,
    hparamsActions.dashboardMetricFilterRemoved,
    (state) => ({
      ...state,
      catalogWindow: {...(state.catalogWindow ?? {limit: 100}), offset: 0},
    })
  ),
  on(runsActions.fetchRunsSucceeded, (state, action) => {
    const retained = new Set(action.runsForAllExperiments.map(({id}) => id));
    const nextSelectionState = new Map(
      [...state.selectionState].filter(
        ([id, selected]) => !action.catalog || selected || retained.has(id)
      )
    );

    if (!action.catalog) {
      // Populate selection states for previously unseen runs.
      const runSelected =
        action.runsForAllExperiments.length <=
        MAX_NUM_RUNS_TO_ENABLE_BY_DEFAULT;
      for (const run of action.runsForAllExperiments) {
        if (!nextSelectionState.has(run.id)) {
          nextSelectionState.set(run.id, runSelected);
        }
      }
      return {
        ...state,
        selectionState: nextSelectionState,
      };
    }

    // Select every run by default only for an untouched selector whose window
    // holds the entire catalog: a partial window cannot speak for the runs it
    // does not list.
    const defaultSelected =
      state.selectionState.size === 0 &&
      action.catalog.runIds.length <= MAX_NUM_RUNS_TO_ENABLE_BY_DEFAULT &&
      catalogCoversAllRuns(action.catalog);
    if (!state.selectionRestored) {
      // This response raced localStorage hydration, so an empty selection does
      // not mean the user never chose. Selecting now would resurrect runs the
      // user deselected in a window this response does not cover; hydration
      // applies the default instead when nothing was persisted.
      return {
        ...state,
        selectionState: nextSelectionState,
        pendingSelectionDefault: defaultSelected,
      };
    }

    // Populate selection states for previously unseen runs.
    for (const run of action.runsForAllExperiments) {
      if (!nextSelectionState.has(run.id)) {
        nextSelectionState.set(run.id, defaultSelected);
      }
    }

    return {
      ...state,
      selectionState: nextSelectionState,
    };
  }),
  on(runsActions.runSelectionToggled, (state, {runId}) => {
    const nextSelectionState = new Map(state.selectionState);
    const selected = !Boolean(nextSelectionState.get(runId));
    if (selected) nextSelectionState.delete(runId);
    nextSelectionState.set(runId, selected);

    return {
      ...state,
      selectionState: nextSelectionState,
    };
  }),
  on(runsActions.singleRunSelected, (state, {runId}) => {
    const nextSelectionState = new Map<string, boolean>();

    // Select the specified run and deselect the others.
    for (const stateRunId of state.selectionState.keys()) {
      nextSelectionState.set(stateRunId, runId === stateRunId);
    }
    nextSelectionState.set(runId, true);

    return {
      ...state,
      selectionState: nextSelectionState,
    };
  }),
  on(runsActions.runPageSelectionToggled, (state, {runIds}) => {
    const nextSelectionState = new Map(state.selectionState);

    const nextValue = !runIds.every((runId) => {
      return Boolean(nextSelectionState.get(runId));
    });
    for (const runId of runIds) {
      if (nextValue && !nextSelectionState.get(runId)) {
        nextSelectionState.delete(runId);
      }
      nextSelectionState.set(runId, nextValue);
    }

    return {
      ...state,
      selectionState: nextSelectionState,
    };
  }),
  on(
    runsActions.runLocalStorageHydrated,
    (state, {runIds, selection, selectionOrder, restoredSelection}) => {
      const currentRunIds = new Set(runIds);
      const nextSelectionState = new Map<string, boolean>();
      for (const [runId, selected] of state.selectionState.entries()) {
        if (!currentRunIds.has(runId)) {
          nextSelectionState.set(runId, selected);
        }
      }
      // A stored selection cannot list runs it never saw, so only a namespace
      // without persisted choices may take the default a racing run response
      // deferred. Everything else stays unselected until the user asks for it.
      const unknownSelected =
        !state.selectionRestored &&
        !restoredSelection &&
        state.pendingSelectionDefault;
      // Hydration on data refresh must preserve the full live selection order.
      // Initial restoration supplies the persisted order explicitly.
      const orderedRunIds = new Set([
        ...(selectionOrder ?? state.selectionState.keys()),
        ...runIds,
      ]);
      for (const runId of orderedRunIds) {
        if (!currentRunIds.has(runId)) continue;
        nextSelectionState.set(
          runId,
          hasOwn(selection, runId) ? Boolean(selection[runId]) : unknownSelected
        );
      }

      return {
        ...state,
        selectionState: nextSelectionState,
        selectionRestored: true,
      };
    }
  ),
  on(runsActions.runsTableHeaderAdded, (state, {header, index}) => {
    const newRunsTableHeaders = state.runsTableHeaders.filter(
      ({name}) => name !== header.name
    );
    if (index === undefined) {
      newRunsTableHeaders.push(header);
    } else {
      newRunsTableHeaders.splice(index, 0, header);
    }

    return {
      ...state,
      runsTableHeaders: newRunsTableHeaders,
    };
  }),
  on(runsActions.runsTableHeaderRemoved, (state, {header}) => {
    const newRunsTableHeaders = state.runsTableHeaders.filter(
      ({name}) => name !== header.name
    );

    if (state.sortingInfo.name !== header.name) {
      return {...state, runsTableHeaders: newRunsTableHeaders};
    }
    // Nothing would show or undo an order by a column that is gone.
    return {
      ...state,
      runsTableHeaders: newRunsTableHeaders,
      sortingInfo: {name: 'run', order: SortingOrder.ASCENDING},
      catalogWindow: {...(state.catalogWindow ?? {limit: 100}), offset: 0},
    };
  }),
  on(runsActions.runsRankedByMetric, (state, {tag}) => {
    const header = createRunMetricHeader(tag);
    const {name, defaultSortOrder} = header;
    return {
      ...state,
      runsTableHeaders: state.runsTableHeaders.some(
        (existing) => existing.name === name
      )
        ? state.runsTableHeaders
        : [...state.runsTableHeaders, header],
      sortingInfo: {name, order: defaultSortOrder!},
    };
  }),
  on(runsActions.runMetricColumnsRestored, (state, {tags}) => {
    const names = new Set(state.runsTableHeaders.map(({name}) => name));
    return {
      ...state,
      runsTableHeaders: [
        ...state.runsTableHeaders,
        ...tags.map(createRunMetricHeader).filter(({name}) => !names.has(name)),
      ],
    };
  }),
  on(runsActions.runMetricSearchChanged, (state) => ({
    ...state,
    runMetricSearchState: DataLoadState.LOADING,
  })),
  on(runsActions.runMetricOptionsLoaded, (state, {options}) => ({
    ...state,
    runMetricOptions: options,
    runMetricSearchState: DataLoadState.LOADED,
  })),
  on(runsActions.runMetricSearchFailed, (state) => ({
    ...state,
    runMetricSearchState: DataLoadState.FAILED,
  })),
  on(runsActions.runsTableHeaderOrderChanged, (state, {newHeaderOrder}) => {
    return {
      ...state,
      runsTableHeaders: newHeaderOrder,
    };
  }),
  on(runsActions.runsTableSortingInfoChanged, (state, {sortingInfo}) => {
    return {
      ...state,
      sortingInfo,
    };
  })
);

const uiReducers = composeReducers(uiReducer, uiNamespaceContextedReducers);

const combinedReducers = combineReducers<RunsState>({
  data: dataReducers,
  ui: uiReducers,
});

/**
 * Reducers for the experiments.
 */
export function reducers(
  state: RunsState | undefined,
  action: Action
): RunsState {
  const nextState = reduceRunGroups(
    state,
    combinedReducers(state, action),
    action
  );
  const {data, ui} = nextState;
  if (
    state?.data.defaultRunColorIdForGroupBy ===
      data.defaultRunColorIdForGroupBy &&
    state?.data.colorIdToPaletteIndex === data.colorIdToPaletteIndex &&
    state?.ui.selectionState === ui.selectionState
  ) {
    return nextState;
  }
  const colorIdToPaletteIndex = allocatePaletteIndices(
    data.colorIdToPaletteIndex,
    data.defaultRunColorIdForGroupBy,
    ui.selectionState,
    DEFAULT_PALETTE.colors.length
  );
  return colorIdToPaletteIndex === data.colorIdToPaletteIndex
    ? nextState
    : {...nextState, data: {...data, colorIdToPaletteIndex}};
}
