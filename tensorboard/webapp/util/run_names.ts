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

/**
 * A Unix time (in seconds, milliseconds or nanoseconds) at the end of a name,
 * which training scripts append to keep names unique.
 */
const TRAILING_TIMESTAMP = /^(.*[^_-])[_-]+(1\d{9})(?:\d{3}|\d{9})?$/;

/** TensorBoard's first release. No run it can show is older. */
const EARLIEST_TIME_IN_MS = Date.UTC(2015, 10);

const ONE_DAY_IN_MS = 24 * 60 * 60 * 1000;

const DELIMITER = /[\/_,]/;

/** Names up to this length are shown whole. */
const MAX_WHOLE_LENGTH = 40;

/** Leaving out fewer characters than this does not pay for the ellipsis. */
const MIN_OMITTED_LENGTH = 8;

/**
 * Splits a name into what it says and the Unix time it ends with, if any. A
 * number that is no plausible start time, such as a large seed, stays.
 */
export function splitTimestamp(name: string): {
  name: string;
  timeInMs: number | null;
} {
  const match = TRAILING_TIMESTAMP.exec(name);
  const timeInMs = match ? Number(match[2]) * 1000 : NaN;
  // The machine that named the run may be ahead of this one.
  return match &&
    timeInMs >= EARLIEST_TIME_IN_MS &&
    timeInMs <= Date.now() + ONE_DAY_IN_MS
    ? {name: match[1], timeInMs}
    : {name, timeInMs: null};
}

function commonPrefixLength(names: string[]): number {
  let length = names[0].length;
  for (const name of names) {
    let i = 0;
    while (i < length && name[i] === names[0][i]) i++;
    length = i;
  }
  return length;
}

/** Position after the last delimiter in `name` before `end`, or 0. */
function tokenStart(name: string, end: number): number {
  while (end > 0 && !DELIMITER.test(name[end - 1])) end--;
  return end;
}

function omittedPrefixLength(names: string[]): number {
  let length = tokenStart(names[0], commonPrefixLength(names));
  // A bare value, as in seed_1 and seed_2, needs the word before it. So does a
  // name that would have nothing left.
  if (names.some((name) => /^([-+.\d]|$)/.test(name.slice(length)))) {
    while (length > 0 && DELIMITER.test(names[0][length - 1])) length--;
    length = tokenStart(names[0], length);
  }
  return length >= MIN_OMITTED_LENGTH ? length : 0;
}

/**
 * Shortest prefix to leave out that ends before a word and has at least
 * `minLength` characters, or `sharedLength` if there is none.
 */
function shortestPrefixLength(
  name: string,
  minLength: number,
  sharedLength: number
): number {
  for (let i = minLength; i < sharedLength; i++) {
    if (DELIMITER.test(name[i - 1]) && /[a-z]/i.test(name[i])) return i;
  }
  return sharedLength;
}

function omittedSuffixLength(names: string[]): number {
  const reversed = names.map((name) => [...name].reverse().join(''));
  const suffix = names[0].slice(names[0].length - commonPrefixLength(reversed));
  const start = suffix.search(DELIMITER);
  const length = start === -1 ? 0 : suffix.length - start;
  return length >= MIN_OMITTED_LENGTH &&
    names.every((name) => name.length > length)
    ? length
    : 0;
}

/**
 * Maps each of the names shown together to one without its Unix time, unless
 * that is all that tells it apart. When some are still long, all lose as much
 * of what they share as it takes, marked with an ellipsis.
 */
export function getDistinguishingNames(
  names: Iterable<string>
): Map<string, string> {
  const fullNames = [...new Set(names)];
  const untimed = fullNames.map((name) => splitTimestamp(name).name);
  const counts = new Map<string, number>();
  for (const name of untimed) counts.set(name, (counts.get(name) ?? 0) + 1);
  // Runs of the same configuration differ only in when they started.
  let shortNames = fullNames.map((name, i) =>
    counts.get(untimed[i]) === 1 ? untimed[i] : name
  );
  // A name with two times can lose one and end up like another name.
  if (new Set(shortNames).size < fullNames.length) shortNames = fullNames;

  const excess =
    Math.max(0, ...shortNames.map(({length}) => length)) - MAX_WHOLE_LENGTH;
  if (shortNames.length < 2 || excess <= 0) {
    return new Map(fullNames.map((name, i) => [name, shortNames[i]]));
  }
  const prefix = shortestPrefixLength(
    shortNames[0],
    Math.max(excess, MIN_OMITTED_LENGTH),
    omittedPrefixLength(shortNames)
  );
  const rest = shortNames.map((name) => name.slice(prefix));
  const suffix = prefix < excess ? omittedSuffixLength(rest) : 0;
  return new Map(
    fullNames.map((name, i) => [
      name,
      (prefix ? '…' : '') +
        rest[i].slice(0, rest[i].length - suffix) +
        (suffix ? '…' : ''),
    ])
  );
}
