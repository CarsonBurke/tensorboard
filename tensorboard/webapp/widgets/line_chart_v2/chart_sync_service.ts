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

type XWindow = [number, number] | null;
const MAX_HISTORY = 32;
const GESTURE_IDLE_MS = 180;

function sameWindow(a: XWindow, b: XWindow): boolean {
  return (
    a === b || (a !== null && b !== null && a[0] === b[0] && a[1] === b[1])
  );
}

export interface SyncedXExtentEvent {
  x: [number, number] | null;
  sourceId: symbol;
}

export interface HoveredCardControls {
  inspect?: () => void;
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

  return seriesRunId(seriesId) === runId;
}

export function seriesRunId(seriesId: string): string {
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
      }
    } catch {
      return seriesId;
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
        return parsed[0];
      }
    } catch {
      // An unpartitioned run may have a name beginning with '['.
    }
  }

  return candidate;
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
  // Committed inspection coordinates are separate from pointer movement.
  readonly frozenStep$ = new BehaviorSubject<number | null>(null);
  readonly baselineRunId$ = new BehaviorSubject<string | null>(null);
  readonly hoverState$ = new BehaviorSubject<SyncedHoverState | null>(null);
  readonly syncHoverEnabled$ = new BehaviorSubject<boolean>(
    readStoredBoolean(SYNC_HOVER_STORAGE_KEY, true)
  );
  readonly syncZoomEnabled$ = new BehaviorSubject<boolean>(
    readStoredBoolean(SYNC_ZOOM_STORAGE_KEY, false)
  );
  readonly syncedXExtent$ = new Subject<SyncedXExtentEvent>();
  // Live frames are for charts only. Commit once a wheel or pan gesture settles
  // so that the URL and undo stack never track individual pointer events.
  readonly committedWindow$ = new Subject<XWindow>();
  readonly viewport$ = new BehaviorSubject<{x: XWindow; canUndo: boolean}>({
    x: null,
    canUndo: false,
  });
  private readonly toolbarSource = Symbol('viewport');
  private readonly history: XWindow[] = [];
  private committed: XWindow = null;
  private current: XWindow = null;
  private commitTimer: number | null = null;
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
    this.syncZoomEnabled$.next(enabled);
    if (!enabled) {
      // Detaching keeps the cards' individual view boxes as they are.
      const hadWindow = this.current !== null || this.committed !== null;
      this.restoreWindow(null);
      if (hadWindow) this.committedWindow$.next(null);
    }
    writeStoredBoolean(SYNC_ZOOM_STORAGE_KEY, enabled);
  }

  toggleSyncZoom(): void {
    this.setSyncZoomEnabled(!this.syncZoomEnabled$.getValue());
  }

  get currentXExtent(): XWindow {
    return this.current;
  }

  /** Start a fresh history when switching dashboards, axes or shared links. */
  restoreWindow(x: XWindow): void {
    this.cancelPendingXExtent();
    this.history.length = 0;
    this.current = this.committed = x;
    this.viewport$.next({x, canUndo: false});
    if (x) {
      // A link should work without changing the recipient's saved preference.
      if (!this.isSyncZoomEnabled()) this.syncZoomEnabled$.next(true);
      this.syncedXExtent$.next({x, sourceId: this.toolbarSource});
    }
  }

  panWindow(direction: -1 | 1): void {
    if (!this.current) return;
    const [start, end] = this.current;
    const delta = (direction * (end - start)) / 4;
    this.broadcastXExtent([start + delta, end + delta], this.toolbarSource);
  }

  undoWindow(): void {
    if (!this.history.length && sameWindow(this.current, this.committed)) {
      return;
    }
    this.cancelPendingXExtent();
    const x = sameWindow(this.current, this.committed)
      ? this.history.pop()!
      : this.committed;
    this.current = this.committed = x;
    this.syncedXExtent$.next({x, sourceId: this.toolbarSource});
    this.viewport$.next({x, canUndo: this.history.length > 0});
    this.committedWindow$.next(x);
  }

  private commitWindow(notify = true): void {
    if (sameWindow(this.current, this.committed)) return;
    if (this.history.length === MAX_HISTORY) this.history.shift();
    this.history.push(this.committed);
    this.committed = this.current;
    this.viewport$.next({x: this.current, canUndo: true});
    if (notify) this.committedWindow$.next(this.current);
  }

  private pendingXExtentFrameId: number | null = null;
  private pendingXExtent: SyncedXExtentEvent | null = null;

  broadcastXExtent(
    x: [number, number] | null,
    sourceId: symbol,
    coalesce: boolean = false
  ): void {
    if (
      !this.syncZoomEnabled$.getValue() ||
      (x && (!(x[0] < x[1]) || !Number.isFinite(x[1] - x[0])))
    ) {
      return;
    }
    if (x === null || !coalesce) {
      this.cancelPendingXExtent();
      this.current = x;
      this.syncedXExtent$.next({x, sourceId});
      this.commitWindow();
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
        this.current = event.x;
        this.syncedXExtent$.next(event);
        if (this.commitTimer !== null) window.clearTimeout(this.commitTimer);
        this.commitTimer = window.setTimeout(() => {
          this.commitTimer = null;
          this.commitWindow();
        }, GESTURE_IDLE_MS);
      }
    });
  }

  triggerResetAllZooms(): void {
    this.cancelPendingXExtent();
    this.current = null;
    this.resetAllZooms$.next();
    // The caller dispatches allCardViewBoxesReset for unmounted charts too.
    this.commitWindow(false);
  }

  private cancelPendingXExtent(): void {
    if (this.commitTimer !== null) {
      window.clearTimeout(this.commitTimer);
      this.commitTimer = null;
    }
    if (this.pendingXExtentFrameId !== null) {
      cancelAnimationFrame(this.pendingXExtentFrameId);
      this.pendingXExtentFrameId = null;
    }
    this.pendingXExtent = null;
  }

  // Hovering in the runs list or inspector temporarily overrides the
  // comparison focus. Releasing either must leave the other owner intact.
  private hoveredRunId: string | null = null;
  private focusedRunId: string | null = null;

  getFocusedRunId(): string | null {
    return this.focusedRunId;
  }

  setFocusedRunId(runId: string | null): void {
    this.focusedRunId = runId;
    this.updateHighlight();
  }

  setHighlightedRunId(runId: string | null): void {
    this.hoveredRunId = runId;
    this.updateHighlight();
  }

  clearHighlightedRunId(runId: string): void {
    if (this.hoveredRunId === runId) {
      this.setHighlightedRunId(null);
    }
  }

  private updateHighlight(): void {
    const runId = this.hoveredRunId ?? this.focusedRunId;
    if (this.highlightedRunId$.getValue() !== runId) {
      this.highlightedRunId$.next(runId);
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
