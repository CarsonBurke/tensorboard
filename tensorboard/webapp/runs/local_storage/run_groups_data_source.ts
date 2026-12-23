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
import {Injectable} from '@angular/core';
import {fromEvent, Observable} from 'rxjs';
import {filter} from 'rxjs/operators';
import {isValidRegex} from '../../util/matcher';
import {SavedRunGroup, UngroupedRunView} from '../types';

const STORAGE_KEY = '_tb_run_groups.v1';
const ACTIVE_STORAGE_KEY = '_tb_active_run_group.v1';

export interface StoredRunGroups {
  groups: SavedRunGroup[];
  activeGroupId: string | null;
  /** What to return to from the active group. */
  ungroupedView?: UngroupedRunView;
}

function sanitizeRunIds(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((id) => typeof id === 'string')
    : [];
}

function sanitizeGroups(value: unknown): SavedRunGroup[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.flatMap((group: Partial<SavedRunGroup> | null) => {
    if (
      !group ||
      typeof group.id !== 'string' ||
      !/^\d+$/.test(group.id) ||
      ids.has(group.id) ||
      typeof group.regex !== 'string' ||
      !group.regex ||
      !isValidRegex(group.regex)
    ) {
      return [];
    }
    ids.add(group.id);
    return [
      {
        id: group.id,
        name: typeof group.name === 'string' ? group.name : '',
        regex: group.regex,
        isLive: group.isLive !== false,
        runIds: sanitizeRunIds(group.runIds),
      },
    ];
  });
}

// Where storage is blocked, even naming it throws, so do that where it is caught.
type StorageName = 'localStorage' | 'sessionStorage';

function readNamespaces(
  storage: StorageName,
  key: string
): Record<string, unknown> {
  try {
    const value = JSON.parse(window[storage].getItem(key) ?? '{}') as Record<
      string,
      unknown
    > | null;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value
      : {};
  } catch {
    return {};
  }
}

function writeNamespace(
  storage: StorageName,
  key: string,
  namespace: string,
  value: object | null
) {
  const namespaces = readNamespaces(storage, key);
  if (!value && !(namespace in namespaces)) return;
  if (value) {
    namespaces[namespace] = value;
  } else {
    delete namespaces[namespace];
  }
  try {
    window[storage].setItem(key, JSON.stringify(namespaces));
  } catch {
    // Out of quota or unavailable. The groups last as long as the page.
  }
}

/**
 * Stores the run groups of every log directory. Unlike the selection, which
 * is kept for the last one only, users made these to come back to.
 *
 * Tabs share the groups, but each has its own active one.
 */
@Injectable({providedIn: 'root'})
export class RunGroupsDataSource {
  /** Emits when another tab changed the groups. */
  readonly changedElsewhere$: Observable<StorageEvent> =
    fromEvent<StorageEvent>(window, 'storage').pipe(
      filter(({key}) => key === STORAGE_KEY)
    );

  getState(namespace: string): StoredRunGroups {
    const shared = readNamespaces('localStorage', STORAGE_KEY)[namespace] as
      | Partial<StoredRunGroups>
      | undefined;
    const own = readNamespaces('sessionStorage', ACTIVE_STORAGE_KEY)[
      namespace
    ] as Partial<StoredRunGroups> | undefined;
    const groups = sanitizeGroups(shared?.groups);
    const activeGroupId = own?.activeGroupId ?? null;
    if (!groups.some(({id}) => id === activeGroupId)) {
      return {groups, activeGroupId: null};
    }
    const view = own?.ungroupedView;
    return {
      groups,
      activeGroupId,
      ...(view && typeof view.regex === 'string'
        ? {
            ungroupedView: {
              regex: view.regex,
              runIds: sanitizeRunIds(view.runIds),
            },
          }
        : {}),
    };
  }

  setState(
    namespace: string,
    {groups, activeGroupId, ungroupedView}: StoredRunGroups
  ) {
    writeNamespace(
      'localStorage',
      STORAGE_KEY,
      namespace,
      groups.length ? {groups} : null
    );
    writeNamespace(
      'sessionStorage',
      ACTIVE_STORAGE_KEY,
      namespace,
      activeGroupId === null ? null : {activeGroupId, ungroupedView}
    );
  }
}

export const TEST_ONLY = {STORAGE_KEY, ACTIVE_STORAGE_KEY};
