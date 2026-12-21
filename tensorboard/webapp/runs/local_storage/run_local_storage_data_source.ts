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
import {SortingInfo, SortingOrder} from '../../widgets/data_table/types';
import {Run} from '../types';

const RUN_LOCAL_STORAGE_KEY = '_tb_run_state.v1';
const VERSION = 1;
const aliasKey = (namespaceId: string) => '_tb_run_aliases.v1:' + namespaceId;
const HEX_COLOR_RE =
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

declare interface StoredRunStateV1 {
  version: 1;
  namespaces: Record<string, StoredRunNamespaceV1>;
}

declare interface StoredRunNamespaceV1 {
  updatedAtMs: number;
  runIds: string[];
  selection: Record<string, boolean>;
  selectionOrder?: string[];
  colorOverrides: Record<string, string>;
  newestRunId?: string;
  sortingInfo?: SortingInfo;
}

export interface RunLocalStorageState {
  selection: Map<string, boolean>;
  colorOverrides: Map<string, string>;
  aliases?: Map<string, string>;
  newestRunId?: string;
  sortingInfo?: SortingInfo;
}

function isValidSortingInfo(value: unknown): value is SortingInfo {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<SortingInfo>;
  return (
    typeof candidate.name === 'string' &&
    (candidate.order === SortingOrder.ASCENDING ||
      candidate.order === SortingOrder.DESCENDING)
  );
}

function safeParse(serialized: string | null): StoredRunStateV1 {
  if (!serialized) {
    return {version: VERSION, namespaces: {}};
  }

  try {
    const parsed = JSON.parse(serialized) as Partial<StoredRunStateV1>;
    if (
      parsed.version !== VERSION ||
      !parsed.namespaces ||
      typeof parsed.namespaces !== 'object'
    ) {
      return {version: VERSION, namespaces: {}};
    }
    return parsed as StoredRunStateV1;
  } catch {
    return {version: VERSION, namespaces: {}};
  }
}

function sanitizeNamespace(
  storedNamespace: StoredRunNamespaceV1 | undefined,
  currentRunIds: Set<string>
): RunLocalStorageState {
  const selection = new Map<string, boolean>();
  const colorOverrides = new Map<string, string>();
  if (!storedNamespace || typeof storedNamespace !== 'object') {
    return {selection, colorOverrides};
  }

  if (
    storedNamespace.selection &&
    typeof storedNamespace.selection === 'object'
  ) {
    // Older namespaces have no explicit order; retain their object order.
    // The array also preserves numeric run ids, which JSON objects reorder.
    const orderedRunIds = new Set([
      ...(Array.isArray(storedNamespace.selectionOrder)
        ? storedNamespace.selectionOrder.filter((id) => typeof id === 'string')
        : []),
      ...Object.keys(storedNamespace.selection),
    ]);
    for (const runId of orderedRunIds) {
      if (
        !Object.prototype.hasOwnProperty.call(storedNamespace.selection, runId)
      )
        continue;
      const value = storedNamespace.selection[runId];
      if (currentRunIds.has(runId) && typeof value === 'boolean') {
        selection.set(runId, value);
      }
    }
  }

  if (
    storedNamespace.colorOverrides &&
    typeof storedNamespace.colorOverrides === 'object'
  ) {
    for (const [runId, value] of Object.entries(
      storedNamespace.colorOverrides
    )) {
      if (
        currentRunIds.has(runId) &&
        typeof value === 'string' &&
        HEX_COLOR_RE.test(value)
      ) {
        colorOverrides.set(runId, value);
      }
    }
  }

  const state: RunLocalStorageState = {
    selection,
    colorOverrides,
  };
  if (
    storedNamespace.newestRunId &&
    currentRunIds.has(storedNamespace.newestRunId)
  ) {
    state.newestRunId = storedNamespace.newestRunId;
  }
  if (isValidSortingInfo(storedNamespace.sortingInfo)) {
    state.sortingInfo = storedNamespace.sortingInfo;
  }
  return state;
}

function mapToObject<T>(
  values: Map<string, T>,
  currentRunIds: Set<string>
): Record<string, T> {
  return Object.fromEntries(
    Array.from(values.entries()).filter(([runId]) => currentRunIds.has(runId))
  );
}

function namespacesAreEquivalent(
  storedNamespace: StoredRunNamespaceV1 | undefined,
  nextNamespace: StoredRunNamespaceV1
): boolean {
  if (!storedNamespace) {
    return false;
  }
  return (
    JSON.stringify({
      runIds: storedNamespace.runIds,
      selection: storedNamespace.selection,
      selectionOrder: storedNamespace.selectionOrder,
      colorOverrides: storedNamespace.colorOverrides,
      newestRunId: storedNamespace.newestRunId,
      sortingInfo: storedNamespace.sortingInfo,
    }) ===
    JSON.stringify({
      runIds: nextNamespace.runIds,
      selection: nextNamespace.selection,
      selectionOrder: nextNamespace.selectionOrder,
      colorOverrides: nextNamespace.colorOverrides,
      newestRunId: nextNamespace.newestRunId,
      sortingInfo: nextNamespace.sortingInfo,
    })
  );
}

@Injectable({providedIn: 'root'})
export class RunLocalStorageDataSource {
  private inMemoryValue: string | null | undefined;
  private hasPendingWrite = false;
  // Unlike the transient selection, aliases are intentional names that must
  // survive switching logdirs. Only namespaces with actual aliases need a key.
  private readonly pendingAliases = new Map<string, string | null>();

  private readAliases(namespaceId: string): Map<string, string> {
    const key = aliasKey(namespaceId);
    const aliases = new Map<string, string>();
    try {
      const raw = this.pendingAliases.has(key)
        ? this.pendingAliases.get(key)
        : window.localStorage.getItem(key);
      if (!raw) return aliases;
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        return aliases;
      for (const [id, alias] of Object.entries(parsed)) {
        if (typeof alias === 'string' && alias.trim() && alias.length <= 100) {
          aliases.set(id, alias.trim());
        }
      }
    } catch {
      // Corrupt or blocked storage should not prevent restoring run selection.
    }
    return aliases;
  }

  private writeAliases(namespaceId: string, aliases?: Map<string, string>) {
    const key = aliasKey(namespaceId);
    const value = aliases?.size
      ? JSON.stringify(Object.fromEntries(aliases))
      : null;
    try {
      if (window.localStorage.getItem(key) !== value) {
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
      }
      this.pendingAliases.delete(key);
    } catch {
      this.pendingAliases.set(key, value);
    }
  }

  getState(namespaceId: string, currentRuns: Run[]): RunLocalStorageState {
    const currentRunIds = new Set(currentRuns.map((run) => run.id));
    const storedState = safeParse(this.getItem());
    const storedNamespace = storedState.namespaces[namespaceId];
    // A catalog page is not evidence that an off-page run was deleted, so the
    // ids this namespace already knows about stay readable. Dropping them
    // would forget deselections and let the default selection resurrect runs.
    for (const id of storedNamespace?.runIds ?? []) currentRunIds.add(id);
    for (const id of Object.keys(storedNamespace?.selection ?? {}))
      currentRunIds.add(id);
    for (const id of Object.keys(storedNamespace?.colorOverrides ?? {}))
      currentRunIds.add(id);
    const state = sanitizeNamespace(storedNamespace, currentRunIds);
    const aliases = this.readAliases(namespaceId);
    if (aliases.size) state.aliases = aliases;
    return state;
  }

  setState(
    namespaceId: string,
    currentRuns: Run[],
    state: RunLocalStorageState
  ) {
    const currentRunIds = new Set(currentRuns.map((run) => run.id));
    for (const id of state.selection.keys()) currentRunIds.add(id);
    for (const id of state.colorOverrides.keys()) currentRunIds.add(id);
    if (currentRunIds.size === 0) {
      this.removeItem();
      return;
    }

    const nextNamespace: StoredRunNamespaceV1 = {
      updatedAtMs: 0,
      runIds: Array.from(currentRunIds),
      selection: mapToObject(state.selection, currentRunIds),
      selectionOrder: Array.from(state.selection.keys()),
      colorOverrides: mapToObject(state.colorOverrides, currentRunIds),
    };
    this.writeAliases(namespaceId, state.aliases);
    if (state.newestRunId && currentRunIds.has(state.newestRunId)) {
      nextNamespace.newestRunId = state.newestRunId;
    }
    if (state.sortingInfo) {
      nextNamespace.sortingInfo = state.sortingInfo;
    }

    const storedState = safeParse(this.getItem());
    if (
      !this.hasPendingWrite &&
      Object.keys(storedState.namespaces).length === 1 &&
      namespacesAreEquivalent(
        storedState.namespaces[namespaceId],
        nextNamespace
      )
    ) {
      return;
    }

    nextNamespace.updatedAtMs = Date.now();
    const nextState: StoredRunStateV1 = {
      version: VERSION,
      namespaces: {
        [namespaceId]: nextNamespace,
      },
    };
    this.setItem(JSON.stringify(nextState));
  }

  private getItem(): string | null {
    if (this.inMemoryValue !== undefined) {
      return this.inMemoryValue;
    }
    try {
      return window.localStorage.getItem(RUN_LOCAL_STORAGE_KEY);
    } catch {
      return null;
    }
  }

  private setItem(value: string) {
    try {
      window.localStorage.setItem(RUN_LOCAL_STORAGE_KEY, value);
      this.inMemoryValue = undefined;
      this.hasPendingWrite = false;
    } catch {
      // Keep the newest value for this session so a stale stored value cannot
      // overwrite live state after quota or availability failures.
      this.inMemoryValue = value;
      this.hasPendingWrite = true;
    }
  }

  private removeItem() {
    try {
      window.localStorage.removeItem(RUN_LOCAL_STORAGE_KEY);
      this.inMemoryValue = undefined;
      this.hasPendingWrite = false;
    } catch {
      this.inMemoryValue = null;
      this.hasPendingWrite = true;
    }
  }
}

export const TEST_ONLY = {
  RUN_LOCAL_STORAGE_KEY,
  aliasKey,
};
