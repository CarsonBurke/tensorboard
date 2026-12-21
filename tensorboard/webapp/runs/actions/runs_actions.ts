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
import {ExperimentIdToRuns, GroupBy, RunCatalog} from '../types';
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

export const runSelectionReplaced = createAction(
  '[Runs] Run Selection Replaced',
  props<{runIds: string[]; workspaceMode?: 'live' | 'fixed'}>()
);

export const runSelectionUndone = createAction('[Runs] Run Selection Undone');

// Selection changes must trigger the same persistence, catalog retention,
// cancellation, and time-series loading effects, regardless of their source.
export const selectionChanges = [
  runSelectionToggled,
  singleRunSelected,
  runPageSelectionToggled,
  runSelectionReplaced,
  runSelectionUndone,
] as const;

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

export const runStyleBySeedToggled = createAction(
  '[Runs] Style By Seed Toggled'
);

export const runAliasChanged = createAction(
  '[Runs] Run Alias Changed',
  props<{runId: string; alias: string}>()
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
    aliases?: Record<string, string>;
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

export const runCatalogWindowChanged = createAction(
  '[Runs] Catalog Window Changed',
  props<{offset: number; limit: number}>()
);
