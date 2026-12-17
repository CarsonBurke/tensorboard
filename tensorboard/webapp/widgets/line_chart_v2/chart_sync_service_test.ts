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

import {
  ChartSyncService,
  matchesSeriesRunId,
  SyncedXExtentEvent,
} from './chart_sync_service';

describe('chart_sync_service', () => {
  beforeEach(() => {
    window.localStorage.removeItem('tb_sync_hover_enabled');
    window.localStorage.removeItem('tb_sync_zoom_enabled');
  });

  afterEach(() => {
    window.localStorage.removeItem('tb_sync_hover_enabled');
    window.localStorage.removeItem('tb_sync_zoom_enabled');
  });

  describe('matchesSeriesRunId', () => {
    it('matches raw, smoothed, partitioned, and smoothed+partitioned ids', () => {
      const runId = 'exp1/run_a';
      const partitioned = JSON.stringify([runId, 2]);
      const smoothed = JSON.stringify(['smoothed', runId]);
      const smoothedPartitioned = JSON.stringify(['smoothed', partitioned]);

      expect(matchesSeriesRunId(runId, runId)).toBeTrue();
      expect(matchesSeriesRunId(partitioned, runId)).toBeTrue();
      expect(matchesSeriesRunId(smoothed, runId)).toBeTrue();
      expect(matchesSeriesRunId(smoothedPartitioned, runId)).toBeTrue();

      expect(matchesSeriesRunId('exp1/run_b', runId)).toBeFalse();
      expect(
        matchesSeriesRunId(JSON.stringify(['exp1/run_b', 0]), runId)
      ).toBeFalse();
      expect(
        matchesSeriesRunId(JSON.stringify(['smoothed', 'exp1/run_b']), runId)
      ).toBeFalse();
    });

    it('handles malformed JSON-like series ids gracefully', () => {
      expect(matchesSeriesRunId('["smoothed",invalid', 'run1')).toBeFalse();
      expect(matchesSeriesRunId('[invalid', 'run1')).toBeFalse();
    });
  });

  describe('ChartSyncService', () => {
    it('broadcasts and clears hover only for the owning source', () => {
      const service = new ChartSyncService();
      const sourceA = Symbol('a');
      const sourceB = Symbol('b');

      service.setHover(42, sourceA);
      expect(service.hoverState$.getValue()).toEqual({x: 42, sourceId: sourceA});

      // Clearing from another source should not wipe sourceA's hover.
      service.clearHover(sourceB);
      expect(service.hoverState$.getValue()).toEqual({x: 42, sourceId: sourceA});

      service.clearHover(sourceA);
      expect(service.hoverState$.getValue()).toBeNull();
    });

    it('ignores non-finite hover coordinates and clears when sync hover disabled', () => {
      const service = new ChartSyncService();
      const source = Symbol('a');

      service.setHover(NaN, source);
      expect(service.hoverState$.getValue()).toBeNull();

      service.setHover(10, source);
      expect(service.hoverState$.getValue()).toEqual({x: 10, sourceId: source});

      service.setSyncHoverEnabled(false);
      expect(service.hoverState$.getValue()).toBeNull();
      service.setHover(20, source);
      expect(service.hoverState$.getValue()).toBeNull();
    });

    it('broadcasts synced X extent only when sync zoom is enabled and persists preference', () => {
      const service = new ChartSyncService();
      const source = Symbol('a');
      const events: SyncedXExtentEvent[] = [];
      service.syncedXExtent$.subscribe((e) => events.push(e));

      expect(service.isSyncZoomEnabled()).toBeFalse();
      service.broadcastXExtent([10, 50], source);
      expect(events.length).toBe(0);

      service.toggleSyncZoom();
      expect(service.isSyncZoomEnabled()).toBeTrue();
      service.broadcastXExtent([10, 50], source);
      expect(events).toEqual([{x: [10, 50], sourceId: source}]);

      // A newly constructed instance reads persisted setting.
      const reloaded = new ChartSyncService();
      expect(reloaded.isSyncZoomEnabled()).toBeTrue();
    });

    it('coalesces continuous synced X extent broadcasts via requestAnimationFrame and cancels on reset', () => {
      const rafCallbacks: FrameRequestCallback[] = [];
      let nextRafId = 1;
      const cancelledIds = new Set<number>();
      spyOn(window, 'requestAnimationFrame').and.callFake((cb) => {
        const id = nextRafId++;
        rafCallbacks.push((t) => {
          if (!cancelledIds.has(id)) cb(t);
        });
        return id;
      });
      spyOn(window, 'cancelAnimationFrame').and.callFake((id) => {
        cancelledIds.add(id);
      });

      const service = new ChartSyncService();
      service.setSyncZoomEnabled(true);
      const source = Symbol('a');
      const events: SyncedXExtentEvent[] = [];
      service.syncedXExtent$.subscribe((e) => events.push(e));

      service.broadcastXExtent([1, 2], source, true);
      service.broadcastXExtent([3, 4], source, true);
      expect(events.length).toBe(0);

      rafCallbacks.shift()!(16);
      expect(events).toEqual([{x: [3, 4], sourceId: source}]);

      // Pending coalesced pan is cancelled if reset arrives first.
      service.broadcastXExtent([5, 6], source, true);
      service.triggerResetAllZooms();
      rafCallbacks.shift()!(32);
      expect(events.length).toBe(1);
    });

    it('tracks highlighted run and hovered card controls without clobbering newer owner', () => {
      const service = new ChartSyncService();
      const controlsA = {toggleLogScale: () => {}, resetZoom: () => {}};
      const controlsB = {toggleLogScale: () => {}, resetZoom: () => {}};

      service.setHighlightedRunId('run1');
      service.clearHighlightedRunId('run2');
      expect(service.highlightedRunId$.getValue()).toBe('run1');
      service.clearHighlightedRunId('run1');
      expect(service.highlightedRunId$.getValue()).toBeNull();

      service.setHoveredCardControls(controlsA);
      service.setHoveredCardControls(controlsB);
      service.clearHoveredCardControls(controlsA);
      expect(service.getHoveredCardControls()).toBe(controlsB);
      service.clearHoveredCardControls(controlsB);
      expect(service.getHoveredCardControls()).toBeNull();
    });
  });
});
