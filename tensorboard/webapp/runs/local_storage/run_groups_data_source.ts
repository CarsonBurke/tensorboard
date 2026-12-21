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

/**
 * Stores the run groups of every log directory. Unlike the selection, which
 * is kept for the last one only, users made these to come back to.
 */
@Injectable({providedIn: 'root'})
export class RunGroupsDataSource {
  /** Emits when another tab wrote to the storage. */
  readonly changedElsewhere$: Observable<StorageEvent> =
    fromEvent<StorageEvent>(window, 'storage').pipe(
      filter(({key}) => key === STORAGE_KEY)
    );

  getState(namespace: string): StoredRunGroups {
    const stored = this.read()[namespace] as
      | Partial<StoredRunGroups>
      | undefined;
    const groups = sanitizeGroups(stored?.groups);
    const activeGroupId = stored?.activeGroupId ?? null;
    if (!groups.some(({id}) => id === activeGroupId)) {
      return {groups, activeGroupId: null};
    }
    const view = stored?.ungroupedView;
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

  setState(namespace: string, state: StoredRunGroups) {
    const namespaces = this.read();
    if (!state.groups.length && !(namespace in namespaces)) return;
    if (state.groups.length) {
      namespaces[namespace] = state;
    } else {
      delete namespaces[namespace];
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(namespaces));
    } catch {
      // Out of quota or unavailable. The groups last as long as the page.
    }
  }

  private read(): Record<string, unknown> {
    try {
      const value = JSON.parse(
        window.localStorage.getItem(STORAGE_KEY) ?? '{}'
      ) as Record<string, unknown> | null;
      return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
    } catch {
      return {};
    }
  }
}

export const TEST_ONLY = {STORAGE_KEY};
