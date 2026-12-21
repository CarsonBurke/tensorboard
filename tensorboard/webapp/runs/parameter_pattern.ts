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

/** Match a whole run parameter. Omitting the key captures the name as well
 * as its value for discovering available groups. Numeric fields may omit
 * "=" (seed3, lr1e-4); categorical values require an explicit separator. */
export function runParameterPattern(key?: string): string {
  if (key !== undefined && !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) {
    throw new Error('Invalid run parameter name');
  }
  const field = key ?? '([A-Za-z][A-Za-z0-9]{0,63}?)';
  return (
    String.raw`(?:^|[\s/_,;-])` +
    field +
    String.raw`(?:[=:]|_?(?=[0-9]))` +
    String.raw`([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-z][A-Za-z0-9.]*)` +
    String.raw`(?=$|[\s/_,;-])`
  );
}
