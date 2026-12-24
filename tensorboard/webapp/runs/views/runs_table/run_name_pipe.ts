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
  /** The name without the Unix time it may end with. */
  text: string;
  /** That time, readable, or empty. */
  time: string;
}

@Pipe({name: 'runNameParts', standalone: false})
export class RunNamePartsPipe implements PipeTransform {
  transform(fullName: string | undefined): RunNameParts {
    const {name, timeInMs} = splitTimestamp(fullName ?? '');
    if (timeInMs === null) return {text: name, time: ''};
    const date = new Date(timeInMs);
    const isRecent = date.getFullYear() === new Date().getFullYear();
    return {
      text: name,
      time: (isRecent ? recentFormat : oldFormat).format(date),
    };
  }
}
