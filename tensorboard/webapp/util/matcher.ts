/* Copyright 2021 The TensorFlow Authors. All Rights Reserved.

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
 * @fileoverview Helps matching runs.
 */
import {ExperimentAlias} from '../experiments/types';

export interface RunMatchable {
  runName: string;
  experimentAlias: ExperimentAlias;
}

// Selectors call `matchRunToRegex` once per run for the same regex string.
// Compiling per call dominated the cost with thousands of runs.
let cachedRegexString: string | null = null;
let cachedRegex: RegExp | null = null;

function compileRegex(regexString: string): RegExp | null {
  if (regexString !== cachedRegexString) {
    cachedRegexString = regexString;
    try {
      // Without the `g`/`y` flags, `test` is stateless and safe to share.
      cachedRegex = new RegExp(regexString, 'i');
    } catch {
      cachedRegex = null;
    }
  }
  return cachedRegex;
}

/** Whether matching against `regexString` is meaningful yet. */
export function isValidRegex(regexString: string): boolean {
  return compileRegex(regexString) !== null;
}

/**
 * Matches an entry based on regex and business logic.
 *
 * - Regex matches name of a run.
 * - When `shouldMatchExperiment` is specified, it matches regex against one of
 *   experiment alias, and legacy run name which is generated
 *   with "<exp alias>/<run name>".
 * - An empty regex string always returns true.
 * - Invalid regex always return false.
 * - Regex matches are case insensitive.
 * - Regex matches are not anchored.
 */
export function matchRunToRegex(
  runMatchable: RunMatchable,
  regexString: string,
  shouldMatchExperiment: boolean
): boolean {
  if (!regexString) return true;

  const regex = compileRegex(regexString);
  if (!regex) return false;

  if (regex.test(runMatchable.runName)) return true;
  if (!shouldMatchExperiment) return false;
  const aliasText = runMatchable.experimentAlias.aliasText;
  return (
    regex.test(aliasText) || regex.test(`${aliasText}/${runMatchable.runName}`)
  );
}
