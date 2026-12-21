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
import {Pipe, PipeTransform} from '@angular/core';
import {splitTimestamp} from '../../../util/run_names';

/** Enough for the seed or variant that names usually end with. */
const TAIL_LENGTH = 12;

const recentFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const oldFormat = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

export interface RunNameParts {
  /** Gives way, with an ellipsis, when there is not enough room. */
  head: string;
  /** Always visible. */
  tail: string;
  /** The Unix time the name ended with, readable, or empty. */
  time: string;
}

@Pipe({name: 'runNameParts', standalone: false})
export class RunNamePartsPipe implements PipeTransform {
  transform(fullName: string | undefined): RunNameParts {
    const {name, timeInMs} = splitTimestamp(fullName ?? '');
    const tailStart = Math.max(
      Math.floor(name.length / 2),
      name.length - TAIL_LENGTH
    );
    let time = '';
    if (timeInMs !== null) {
      const date = new Date(timeInMs);
      const isRecent = date.getFullYear() === new Date().getFullYear();
      time = (isRecent ? recentFormat : oldFormat).format(date);
    }
    return {head: name.slice(0, tailStart), tail: name.slice(tailStart), time};
  }
}
