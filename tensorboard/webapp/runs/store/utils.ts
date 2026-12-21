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
import {GroupBy, GroupByKey, Run, RunGroup} from '../types';

import {ExperimentId, RunId} from './runs_types';

export function groupRuns(
  groupBy: GroupBy,
  runs: Run[],
  runIdToExpId: Readonly<Record<RunId, ExperimentId>>,
  expNameByExpId?: Record<string, string>
): RunGroup {
  const matches: {[id: string]: Run[]} = {};
  const nonMatches: Run[] = [];
  const runGroup: RunGroup = {matches, nonMatches};
  let regExp: RegExp;

  switch (groupBy.key) {
    case GroupByKey.RUN:
      for (const run of runs) {
        matches[run.id] = [run];
      }
      break;
    case GroupByKey.EXPERIMENT:
      for (const run of runs) {
        const experimentId = runIdToExpId[run.id];
        const runs = matches[experimentId] || [];
        runs.push(run);
        matches[experimentId] = runs;
      }
      break;

    case GroupByKey.REGEX:
      if (!groupBy.regexString) {
        //TODO(japie1235813): propagate invalidity of regex string to user more gracefully
        break;
      }

      // TODO(japie1235813): add additonal `\` to convert string to regex, which
      // makes `new RegExp()` construct properly
      // For example, convert `foo\d+bar` to `foo\\d+bar`

      try {
        regExp = new RegExp(groupBy.regexString);
      } catch (e) {
        //TODO(japie1235813): propagate invalidity of regex string to user more gracefully
        break;
      }

      for (const run of runs) {
        const matchesList = run.name.match(regExp);
        if (matchesList) {
          const hasCapturingGroup = matchesList.length > 1;
          // In case regex string does not have a capturing group, we use pseudo group id of `pseudo_group`.
          const id = hasCapturingGroup
            ? JSON.stringify(matchesList.slice(1))
            : 'pseudo_group';
          const runs = matches[id] || [];
          runs.push(run);
          matches[id] = runs;
        } else {
          nonMatches.push(run);
        }
      }
      break;

    case GroupByKey.REGEX_BY_EXP:
      if (
        !groupBy.regexString ||
        !expNameByExpId ||
        Object.keys(expNameByExpId).length === 0
      ) {
        break;
      }

      try {
        regExp = new RegExp(groupBy.regexString);
      } catch (e) {
        break;
      }

      for (const run of runs) {
        // Tries to match against experiment alias of the run.
        const experimentName = expNameByExpId[runIdToExpId[run.id]];
        const matchesList = experimentName.match(regExp);
        if (matchesList) {
          const hasCapturingGroup = matchesList.length > 1;
          // In case regex string does not have a capturing group, we use pseudo
          // group id of `pseudo_group`.
          const id = hasCapturingGroup
            ? JSON.stringify(matchesList.slice(1))
            : 'pseudo_group';
          const runs = matches[id] || [];
          runs.push(run);
          matches[id] = runs;
        } else {
          nonMatches.push(run);
        }
      }
      break;
    default:
      break;
  }
  return runGroup;
}

/**
 * Util function for composing `GroupBy` key and regex string.
 */
export function createGroupBy(
  groupByKey: GroupByKey,
  regexString?: string
): GroupBy {
  switch (groupByKey) {
    case GroupByKey.REGEX:
    case GroupByKey.REGEX_BY_EXP:
      return {key: groupByKey, regexString: regexString ?? ''};
    case GroupByKey.RUN:
    case GroupByKey.EXPERIMENT:
    default:
      return {key: groupByKey};
  }
}

/**
 * Spreads the color ids of selected runs across the palette.
 *
 * Ids already in use keep their index, so selecting or deselecting a run does
 * not repaint the others. A new id takes its default index when no other index
 * is used less, and otherwise the next least used one. Colors therefore repeat
 * only once every palette entry is taken, and then as evenly as possible.
 *
 * The exception is a selection that shrinks until the palette can tell its ids
 * apart again: of the ids that still share an index, all but one move.
 *
 * Returns `current` itself when nothing changes.
 */
export function allocatePaletteIndices(
  current: Map<number, number>,
  runIdToColorId: Map<string, number>,
  selection: Map<string, boolean>,
  paletteSize: number
): Map<number, number> {
  const activeColorIds = new Set<number>();
  for (const [runId, selected] of selection) {
    const colorId = selected ? runIdToColorId.get(runId) : undefined;
    // Negative ids mark runs outside every color group.
    if (colorId !== undefined && colorId >= 0) activeColorIds.add(colorId);
  }

  const next = new Map<number, number>();
  const usage: number[] = new Array(paletteSize).fill(0);
  const canBeDistinct = activeColorIds.size <= paletteSize;
  for (const [colorId, paletteIndex] of current) {
    if (!activeColorIds.has(colorId)) continue;
    if (canBeDistinct && usage[paletteIndex] > 0) continue;
    next.set(colorId, paletteIndex);
    usage[paletteIndex]++;
  }
  if (next.size === current.size && next.size === activeColorIds.size) {
    return current;
  }

  for (const colorId of activeColorIds) {
    if (next.has(colorId)) continue;
    const leastUsage = Math.min(...usage);
    let paletteIndex = colorId % paletteSize;
    while (usage[paletteIndex] !== leastUsage) {
      paletteIndex = (paletteIndex + 1) % paletteSize;
    }
    next.set(colorId, paletteIndex);
    usage[paletteIndex]++;
  }
  return next;
}
