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
import {MAX_PIN_COUNT} from '../../store/metrics_types';
import {GroupBy, GroupByKey} from '../../../runs/types';
import {
  CardUniqueInfo,
  PluginType,
  SCALARS_SMOOTHING_MAX,
  XAxisType,
} from '../../types';
import {parseSeedSettings, SeedSettings} from '../card_renderer/seed_settings';

/** A portable description of the view. No chart samples or server location. */
export interface Workspace {
  version: 1;
  name: string;
  /** null follows the filter on refresh. An empty array selects no runs. */
  runIds: string[] | null;
  runFilter: string;
  tagFilter: string;
  pins: CardUniqueInfo[];
  pinPattern: string;
  groupBy: GroupBy;
  seeds: SeedSettings;
  axis: XAxisType;
  smoothing: number;
  columns: number | null;
  width: number | null;
  plugins: PluginType[];
  settingsOpen: boolean;
  syncZoom: boolean;
  extent: [number, number] | null;
  baseline: string | null;
  comparisonOpen: boolean;
}

export const MAX_WORKSPACE_BYTES = 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && !!value && !Array.isArray(value);
}

function isPattern(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return Boolean(new RegExp(value, 'i'));
  } catch {
    return false;
  }
}

function isGroup(value: unknown): value is GroupBy {
  if (!isRecord(value)) return false;
  switch (value['key']) {
    case GroupByKey.RUN:
    case GroupByKey.EXPERIMENT:
      return true;
    case GroupByKey.REGEX:
    case GroupByKey.REGEX_BY_EXP:
      return isPattern(value['regexString']);
    default:
      return false;
  }
}

function isPin(value: unknown): value is CardUniqueInfo {
  if (!isRecord(value)) return false;
  const {plugin, tag, runId, sample} = value;
  return (
    typeof tag === 'string' &&
    Object.values(PluginType).includes(plugin as PluginType) &&
    (runId === undefined || typeof runId === 'string') &&
    (sample === undefined ||
      (typeof sample === 'number' &&
        Number.isSafeInteger(sample) &&
        sample >= 0))
  );
}

/** Both imported files and browser storage pass through the same checks. */
export function parseWorkspace(value: unknown): Workspace | null {
  if (!isRecord(value)) return null;
  const {
    version,
    name,
    runIds,
    runFilter,
    tagFilter,
    pins,
    pinPattern,
    groupBy,
    axis,
    smoothing,
    columns,
    width,
    plugins,
    settingsOpen,
    syncZoom,
    extent,
    baseline,
    comparisonOpen,
  } = value;
  const seeds = parseSeedSettings(value['seeds']);
  if (
    version !== 1 ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 80 ||
    (runIds !== null &&
      (!Array.isArray(runIds) ||
        !runIds.every((id) => typeof id === 'string') ||
        new Set(runIds).size !== runIds.length)) ||
    !isPattern(runFilter) ||
    !isPattern(tagFilter) ||
    !isPattern(pinPattern) ||
    !Array.isArray(pins) ||
    pins.length > MAX_PIN_COUNT ||
    !pins.every(isPin) ||
    !isGroup(groupBy) ||
    !seeds ||
    !Object.values(XAxisType).includes(axis as XAxisType) ||
    typeof smoothing !== 'number' ||
    !Number.isFinite(smoothing) ||
    smoothing < 0 ||
    smoothing > SCALARS_SMOOTHING_MAX ||
    (columns !== null &&
      (typeof columns !== 'number' || ![1, 2, 3, 4].includes(columns))) ||
    (width !== null &&
      (typeof width !== 'number' ||
        !Number.isFinite(width) ||
        width <= 0 ||
        width > 10000)) ||
    !Array.isArray(plugins) ||
    plugins.length > Object.values(PluginType).length ||
    !plugins.every((plugin) => Object.values(PluginType).includes(plugin)) ||
    typeof settingsOpen !== 'boolean' ||
    typeof syncZoom !== 'boolean' ||
    (extent !== null &&
      (!Array.isArray(extent) ||
        extent.length !== 2 ||
        !extent.every(Number.isFinite) ||
        !Number.isFinite(extent[1] - extent[0]) ||
        extent[0] >= extent[1])) ||
    typeof comparisonOpen !== 'boolean' ||
    (baseline !== null && typeof baseline !== 'string')
  )
    return null;

  return {
    version,
    name: name.trim(),
    runIds,
    runFilter,
    tagFilter,
    pins,
    pinPattern,
    groupBy,
    seeds,
    axis: axis as XAxisType,
    smoothing,
    columns,
    width,
    plugins,
    settingsOpen,
    syncZoom,
    extent: extent as [number, number] | null,
    baseline,
    comparisonOpen,
  };
}

/** Keep other experiments' run names out of this workspace list. */
export function workspaceKey(location: string, ids: string[]): string {
  return (
    '_tb_time_series_workspaces_' + JSON.stringify([location, [...ids].sort()])
  );
}

export function readWorkspaces(storage: Storage, key: string): Workspace[] {
  const parsed = JSON.parse(storage.getItem(key) ?? '[]') as unknown;
  if (!Array.isArray(parsed)) throw new Error('Invalid workspace list');
  return parsed.map((entry) => {
    const workspace = parseWorkspace(entry);
    if (!workspace) throw new Error('Invalid workspace');
    return workspace;
  });
}
