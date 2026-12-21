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
 * Remove only entire shared tokens. In particular, "lr1e-4" and "lr3e-4"
 * must retain the exponent. Never change the names used for filtering or
 * fetching, and never let aliases or duplicate run names collapse two rows.
 */
export function runDisplayNames(
  runs: ReadonlyArray<Pick<Run, 'id' | 'name'>>,
  aliases: ReadonlyMap<string, string>
): ReadonlyMap<string, string> {
  const labels = new Map<string, string>();
  if (!runs.length) return labels;
  const first = runs[0].name;
  let prefix = first.length;
  let suffix = first.length;
  for (const {name} of runs) {
    let i = 0;
    while (i < prefix && first[i] === name[i]) i++;
    prefix = i;
    i = 0;
    while (
      i < suffix &&
      first[first.length - i - 1] === name[name.length - i - 1]
    )
      i++;
    suffix = i;
  }
  // Trim shared directory / parameter boundaries, skipping short affixes
  // (the omitted context should be worth the added ellipsis).
  // A minus in an exponent or negative number isn't a token separator.
  while (prefix) {
    if (/[\/_, ]/.test(first[prefix - 1])) break;
    if (first[prefix - 1] === '-' && !/[eE=:]/.test(first[prefix - 2])) break;
    prefix--;
  }
  while (suffix && !/[\/_, ]/.test(first[first.length - suffix])) suffix--;
  if (prefix < 6) prefix = 0;
  if (suffix < 6) suffix = 0;
  if (runs.some(({name}) => name.length <= prefix + suffix)) {
    prefix = suffix = 0;
  }
  const used = new Set<string>();
  const nextIndex = new Map<string, number>();
  for (const {id, name} of runs) {
    const base =
      aliases.get(id) ||
      (prefix ? '…' : '') +
        name.slice(prefix, name.length - suffix) +
        (suffix ? '…' : '') ||
      id;
    let label = base;
    let index = nextIndex.get(base) ?? 2;
    while (used.has(label)) label = base + ' · ' + index++;
    nextIndex.set(base, index);
    used.add(label);
    labels.set(id, label);
  }
  return labels;
}

// Numeric fields may omit "=" (seed3, lr1e-4); categorical values require
// an explicit separator. Only captured field values participate in grouping.
const PARAMETER_START = String.raw`(?:^|[\s/_,;-])`;
const PARAMETER_VALUE = String.raw`([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-z][A-Za-z0-9.]*)`;
const PARAMETER_END = String.raw`(?=$|[\s/_,;-])`;

export function runParameterGroups(runs: ReadonlyArray<Pick<Run, 'name'>>) {
  const pattern = new RegExp(
    PARAMETER_START +
      '([A-Za-z][A-Za-z0-9]{0,63}?)(?:[=:]|_?(?=[0-9]))' +
      PARAMETER_VALUE +
      PARAMETER_END,
    'g'
  );
  const firstValue = new Map<string, string>();
  const varying = new Set<string>();
  for (const {name} of runs) {
    for (const [, key, value] of name.matchAll(pattern)) {
      if (!firstValue.has(key)) firstValue.set(key, value);
      else if (firstValue.get(key) !== value) varying.add(key);
    }
  }
  return [...varying].sort().map((key) => ({
    key,
    regexString:
      PARAMETER_START +
      key +
      '(?:[=:]|_?(?=[0-9]))' +
      PARAMETER_VALUE +
      PARAMETER_END,
  }));
}

/**
 * Allocate the lowest unused slots, reserving surviving groups first. The
 * catalog only retains the current window and selected rows. Keeping all
 * visited ids for color stability would defeat its bounded memory guarantee.
 */
export function catalogColorIds(
  groups: Record<string, Run[]>,
  previous: ReadonlyMap<string, number>
): Map<string, number> {
  const ids = new Map<string, number>();
  const used = new Set<number>();
  for (const key of Object.keys(groups)) {
    const slot = previous.get(key);
    if (slot !== undefined) {
      ids.set(key, slot);
      used.add(slot);
    }
  }
  let next = 0;
  for (const key of Object.keys(groups)) {
    if (ids.has(key)) continue;
    while (used.has(next)) next++;
    ids.set(key, next++);
  }
  return ids;
}
