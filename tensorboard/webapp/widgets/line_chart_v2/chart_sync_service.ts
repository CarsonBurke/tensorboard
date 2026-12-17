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
import {BehaviorSubject, Subject} from 'rxjs';

export interface SyncedHoverState {
  x: number;
  sourceId: symbol;
}

export interface SyncedXExtentEvent {
  x: [number, number] | null;
  sourceId: symbol;
}

export interface HoveredCardControls {
  toggleLogScale: () => void;
  resetZoom: () => void;
}

const SYNC_HOVER_STORAGE_KEY = 'tb_sync_hover_enabled';
const SYNC_ZOOM_STORAGE_KEY = 'tb_sync_zoom_enabled';

function readStoredBoolean(key: string, defaultValue: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore unavailable or restricted storage.
  }
  return defaultValue;
}

function writeStoredBoolean(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? 'true' : 'false');
  } catch {
    // Ignore unavailable or restricted storage.
  }
}

/**
 * Checks whether a scalar line-chart series ID belongs to `runId`.
 *
 * Handles raw (`runId`), partitioned (`JSON.stringify([runId, partitionIdx])`),
 * smoothed (`JSON.stringify(['smoothed', innerId])`), and smoothed+partitioned
 * series identifiers.
 */
export function matchesSeriesRunId(seriesId: string, runId: string): boolean {
  if (seriesId === runId) {
    return true;
  }

  let candidate = seriesId;
  if (candidate.startsWith('["smoothed",')) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (
        Array.isArray(parsed) &&
        parsed.length === 2 &&
        parsed[0] === 'smoothed' &&
        typeof parsed[1] === 'string'
      ) {
        candidate = parsed[1];
        if (candidate === runId) {
          return true;
        }
      }
    } catch {
      return false;
    }
  }

  if (candidate.startsWith('[')) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (
        Array.isArray(parsed) &&
        parsed.length === 2 &&
        typeof parsed[0] === 'string' &&
        typeof parsed[1] === 'number'
      ) {
        return parsed[0] === runId;
      }
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Coordinates lightweight cross-chart interactions without routing high-frequency
 * pointer state through NgRx:
 *  - Synced vertical crosshair X-coordinate across visible scalar charts
 *  - Optional synced X-axis zoom (with per-chart auto-Y fit) and Reset-All-Zooms
 *  - Run hover solo-highlighting across all visible charts
 *  - Active hovered card controls for keyboard shortcuts (`l` / `z`)
 */
@Injectable({providedIn: 'root'})
export class ChartSyncService {
  readonly hoverState$ = new BehaviorSubject<SyncedHoverState | null>(null);
  readonly syncHoverEnabled$ = new BehaviorSubject<boolean>(
    readStoredBoolean(SYNC_HOVER_STORAGE_KEY, true)
  );
  readonly syncZoomEnabled$ = new BehaviorSubject<boolean>(
    readStoredBoolean(SYNC_ZOOM_STORAGE_KEY, false)
  );
  readonly syncedXExtent$ = new Subject<SyncedXExtentEvent>();
  readonly resetAllZooms$ = new Subject<void>();
  readonly highlightedRunId$ = new BehaviorSubject<string | null>(null);
  readonly hoveredCardControls$ =
    new BehaviorSubject<HoveredCardControls | null>(null);

  setHover(x: number, sourceId: symbol): void {
    if (!this.syncHoverEnabled$.getValue() || !Number.isFinite(x)) {
      return;
    }
    const current = this.hoverState$.getValue();
    if (current && current.sourceId === sourceId && current.x === x) {
      return;
    }
    this.hoverState$.next({x, sourceId});
  }

  clearHover(sourceId: symbol): void {
    if (this.hoverState$.getValue()?.sourceId === sourceId) {
      this.hoverState$.next(null);
    }
  }

  setSyncHoverEnabled(enabled: boolean): void {
    if (this.syncHoverEnabled$.getValue() === enabled) {
      return;
    }
    this.syncHoverEnabled$.next(enabled);
    writeStoredBoolean(SYNC_HOVER_STORAGE_KEY, enabled);
    if (!enabled && this.hoverState$.getValue() !== null) {
      this.hoverState$.next(null);
    }
  }

  toggleSyncHover(): void {
    this.setSyncHoverEnabled(!this.syncHoverEnabled$.getValue());
  }

  isSyncZoomEnabled(): boolean {
    return this.syncZoomEnabled$.getValue();
  }

  setSyncZoomEnabled(enabled: boolean): void {
    if (this.syncZoomEnabled$.getValue() === enabled) {
      return;
    }
    if (!enabled) {
      this.cancelPendingXExtent();
    }
    this.syncZoomEnabled$.next(enabled);
    writeStoredBoolean(SYNC_ZOOM_STORAGE_KEY, enabled);
  }

  toggleSyncZoom(): void {
    this.setSyncZoomEnabled(!this.syncZoomEnabled$.getValue());
  }

  private pendingXExtentFrameId: number | null = null;
  private pendingXExtent: SyncedXExtentEvent | null = null;

  broadcastXExtent(
    x: [number, number] | null,
    sourceId: symbol,
    coalesce: boolean = false
  ): void {
    if (!this.syncZoomEnabled$.getValue()) {
      return;
    }
    if (x === null || !coalesce) {
      this.cancelPendingXExtent();
      this.syncedXExtent$.next({x, sourceId});
      return;
    }
    this.pendingXExtent = {x, sourceId};
    if (this.pendingXExtentFrameId !== null) {
      return;
    }
    this.pendingXExtentFrameId = requestAnimationFrame(() => {
      this.pendingXExtentFrameId = null;
      const event = this.pendingXExtent;
      this.pendingXExtent = null;
      if (event && this.syncZoomEnabled$.getValue()) {
        this.syncedXExtent$.next(event);
      }
    });
  }

  triggerResetAllZooms(): void {
    this.cancelPendingXExtent();
    this.resetAllZooms$.next();
  }

  private cancelPendingXExtent(): void {
    if (this.pendingXExtentFrameId !== null) {
      cancelAnimationFrame(this.pendingXExtentFrameId);
      this.pendingXExtentFrameId = null;
    }
    this.pendingXExtent = null;
  }

  setHighlightedRunId(runId: string | null): void {
    if (this.highlightedRunId$.getValue() !== runId) {
      this.highlightedRunId$.next(runId);
    }
  }

  clearHighlightedRunId(runId: string): void {
    if (this.highlightedRunId$.getValue() === runId) {
      this.highlightedRunId$.next(null);
    }
  }

  setHoveredCardControls(controls: HoveredCardControls | null): void {
    this.hoveredCardControls$.next(controls);
  }

  clearHoveredCardControls(controls: HoveredCardControls): void {
    if (this.hoveredCardControls$.getValue() === controls) {
      this.hoveredCardControls$.next(null);
    }
  }

  getHoveredCardControls(): HoveredCardControls | null {
    return this.hoveredCardControls$.getValue();
  }
}
