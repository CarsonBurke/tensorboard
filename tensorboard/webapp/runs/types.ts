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
  ColumnHeader,
  ColumnHeaderType,
  SortingOrder,
} from '../widgets/data_table/types';
import {Run, HparamValue} from './data_source/runs_data_source_types';

export {Run, DiscreteHparamValue} from './data_source/runs_data_source_types';

export type ExperimentIdToRuns = Record<
  string,
  {
    runs: Run[];
  }
>;

/**
 * Window of the run catalog carried by a windowed run response: the run ids in
 * the window, the backend's per-experiment run counts, and the window offset.
 */
export interface RunCatalog {
  /** The run filter that the window was requested with. */
  query: string;
  runIds: string[];
  totals: Record<string, number>;
  offset: number;
}

/** Keeps a scalar tag from being taken for the hyperparameter of that name. */
const RUN_METRIC_PREFIX = '\0metric:';

/** Tags whose best runs, which rank first, have the lowest values. */
const LOWER_IS_BETTER = /loss|error/i;

/** The runs table column with the latest value that each run logged for a tag. */
export function createRunMetricHeader(tag: string): ColumnHeader {
  return {
    type: ColumnHeaderType.RUN_METRIC,
    name: RUN_METRIC_PREFIX + tag,
    // The rest of the tag is what its card is grouped by.
    displayName: tag.slice(tag.lastIndexOf('/') + 1) || tag,
    fullName: tag,
    enabled: true,
    removable: true,
    sortable: true,
    movable: true,
    defaultSortOrder: LOWER_IS_BETTER.test(tag)
      ? SortingOrder.ASCENDING
      : SortingOrder.DESCENDING,
  };
}

/** The scalar tag that a runs table column shows, if it shows one. */
export function getRunMetricTagOfColumn(name: string): string | undefined {
  return name.startsWith(RUN_METRIC_PREFIX)
    ? name.slice(RUN_METRIC_PREFIX.length)
    : undefined;
}

/** The scalar tags that a search for a column to add found. */
export interface RunMetricOptions {
  /** The first of them. */
  tags: string[];
  total: number;
}

/** Whether a catalog window lists every run the backend knows about. */
export function catalogCoversAllRuns(catalog: RunCatalog): boolean {
  let total = 0;
  for (const count of Object.values(catalog.totals)) {
    total += count;
  }
  return total <= catalog.runIds.length;
}

/**
 * A run filter the user saved, with the runs it selects.
 */
export interface SavedRunGroup {
  id: string;
  /** What to call the group. Empty to show the filter itself. */
  name: string;
  regex: string;
  /**
   * Whether the group selects every run that matches, including runs that start
   * later. Ends when the user picks some of them by hand.
   */
  isLive: boolean;
  /** The runs the group selects, in selection order. */
  runIds: string[];
}

/** The run filter and the selection outside of any saved group. */
export interface UngroupedRunView {
  regex: string;
  runIds: string[];
}

export interface RunGroup {
  matches: Record<string, Run[]>;
  nonMatches: Run[];
}

export enum GroupByKey {
  // Group runs by run names.
  RUN,
  // Group all runs under the same experimentId is grouped as a group.
  EXPERIMENT,
  // Group runs by regex that matches on the run name. The specification for
  // the grouping is to be defined.
  REGEX,
  // Group runs by regex that matches on the experiment name.
  REGEX_BY_EXP,
}

export interface BaseGroupBy {
  key: GroupByKey.EXPERIMENT | GroupByKey.RUN;
}

export interface RegexGroupBy {
  key: GroupByKey.REGEX | GroupByKey.REGEX_BY_EXP;
  regexString: string;
}

export type GroupBy = BaseGroupBy | RegexGroupBy;

/**
 * The runs-related state created by deserializing a URL.
 */
export interface URLDeserializedState {
  runs: {
    groupBy: GroupBy | null;
    regexFilter: string | null;
  };
}

export type HparamMap = Map<HparamValue['name'], HparamValue['value']>;

export type RunToHparamMap = Record<Run['id'], HparamMap>;
