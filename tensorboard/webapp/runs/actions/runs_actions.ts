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
/**
 * @fileoverview Experiments Ngrx actions.
 */

import {createAction, props} from '@ngrx/store';
import {Run} from '../data_source/runs_data_source_types';
import {
  ExperimentIdToRuns,
  GroupBy,
  RunCatalog,
  RunMetricOptions,
  SavedRunGroup,
  UngroupedRunView,
} from '../types';
import {ColumnHeader, SortingInfo} from '../../widgets/data_table/types';

/**
 * The action can fire when no requests are actually made (i.e., an empty
 * requestedExperimentIds).
 */
export const fetchRunsRequested = createAction(
  '[Runs] Fetch Runs Requested',
  props<{experimentIds: string[]; requestedExperimentIds: string[]}>()
);

/**
 * The action can fire when no requests are actually made (i.e., an empty
 * requestedExperimentIds).
 */
export const fetchRunsSucceeded = createAction(
  '[Runs] Fetch Runs Succeeded',
  props<{
    experimentIds: string[];
    runsForAllExperiments: Run[];
    newRuns: ExperimentIdToRuns;
    expNameByExpId?: Record<string, string>;
    catalog?: RunCatalog;
  }>()
);

export const fetchRunsFailed = createAction(
  '[Runs] Fetch Runs Failed',
  props<{experimentIds: string[]; requestedExperimentIds: string[]}>()
);

export const runSelectionToggled = createAction(
  '[Runs] Run Selection Toggled',
  props<{runId: string}>()
);

/**
 * An action to indicate a single run being selected while all other runs are to
 * be deselected.
 */
export const singleRunSelected = createAction(
  '[Runs] Single Run Selected',
  props<{runId: string}>()
);

export const runPageSelectionToggled = createAction(
  '[Runs] Run Page Selection Toggled',
  props<{runIds: string[]}>()
);

/**
 * Requests toggling the selection of every run in the table scope.
 *
 * Unlike `runPageSelectionToggled`, which toggles exactly the given run ids,
 * this resolves the full filtered run list first: in paged mode the table
 * only holds one window, so selecting "all" from the window ids alone would
 * leave every other page untouched.
 */
export const selectAllRuns = createAction('[Runs] Select All Runs');

export const runSelectorRegexFilterChanged = createAction(
  '[Runs] Run Selector Regex Filter Changed',
  props<{regexString: string}>()
);

export const runColorChanged = createAction(
  '[Runs] Run Color Changed',
  props<{runId: string; newColor: string}>()
);

export const runLocalStorageHydrated = createAction(
  '[Runs] Run Local Storage Hydrated',
  props<{
    runIds: string[];
    selection: Record<string, boolean>;
    /** Map iteration order, preserved separately from integer-like object keys. */
    selectionOrder?: string[];
    colorOverrides: Record<string, string>;
    /** Whether a persisted selection was found for the current namespace. */
    restoredSelection: boolean;
  }>()
);

export const runGroupByChanged = createAction(
  '[Runs] Run Group By Changed',
  props<{
    experimentIds: string[];
    groupBy: GroupBy;
    expNameByExpId?: Record<string, string>;
  }>()
);

/**
 * Inserts the provided column header at the specified index.
 */
export const runsTableHeaderAdded = createAction(
  '[Runs] Runs Table Header Added',
  props<{header: ColumnHeader; index?: number}>()
);

/**
 * Removes the provided header
 */
export const runsTableHeaderRemoved = createAction(
  '[Runs] Runs Table Header Removed',
  props<{header: ColumnHeader}>()
);

/**
 * Users requested to change the order of the columns in the runs table.
 */
export const runsTableHeaderOrderChanged = createAction(
  '[Runs] Runs Table Header Order Changed',
  props<{newHeaderOrder: ColumnHeader[]}>()
);

/**
 * Updates the sorting logic used by the runs data tabe.
 */
export const runsTableSortingInfoChanged = createAction(
  '[Runs] Runs Table Sorting Info Changed',
  props<{sortingInfo: SortingInfo}>()
);

/** Shows the latest value of a scalar tag for every run, best first. */
export const runsRankedByMetric = createAction(
  '[Runs] Runs Ranked By Metric',
  props<{tag: string}>()
);

/** Looks for scalar tags whose values the runs table could show. */
export const runMetricSearchChanged = createAction(
  '[Runs] Run Metric Search Changed',
  props<{query: string}>()
);

export const runMetricOptionsLoaded = createAction(
  '[Runs] Run Metric Options Loaded',
  props<{options: RunMetricOptions}>()
);

export const runMetricSearchFailed = createAction(
  '[Runs] Run Metric Search Failed'
);

/** Puts back the metric columns of an earlier visit. */
export const runMetricColumnsRestored = createAction(
  '[Runs] Run Metric Columns Restored',
  props<{tags: string[]}>()
);

export const runCatalogWindowChanged = createAction(
  '[Runs] Catalog Window Changed',
  props<{offset: number; limit: number}>()
);

/** Saves the current run filter as a group and switches to it. */
export const runGroupSaved = createAction('[Runs] Run Group Saved');

/** Switches to a saved group, or back to the ungrouped view. */
export const runGroupActivated = createAction(
  '[Runs] Run Group Activated',
  props<{groupId: string | null}>()
);

export const runGroupEdited = createAction(
  '[Runs] Run Group Edited',
  props<{groupId: string; name: string; regex: string}>()
);

export const runGroupDeleted = createAction(
  '[Runs] Run Group Deleted',
  props<{groupId: string}>()
);

/** Every run that matches `regex`, the filter of a group, is known. */
export const runGroupMatchesLoaded = createAction(
  '[Runs] Run Group Matches Loaded',
  props<{groupId: string; regex: string; runIds: string[]}>()
);

export const runGroupsHydrated = createAction(
  '[Runs] Run Groups Hydrated',
  props<{
    groups: SavedRunGroup[];
    activeGroupId: string | null;
    /** What to return to from the active group, if it was stored. */
    ungroupedView?: UngroupedRunView;
    /** Whether they changed in another tab, instead of being restored here. */
    isFromAnotherTab: boolean;
  }>()
);
