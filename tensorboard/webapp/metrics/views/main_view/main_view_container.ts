/* Copyright 2020 The TensorFlow Authors. All Rights Reserved.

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
import {DOCUMENT} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Inject,
  NgZone,
  OnDestroy,
  OnInit,
} from '@angular/core';
import {Store} from '@ngrx/store';
import {fromEvent, Observable, of, Subject} from 'rxjs';
import {map, switchMap, take, takeUntil, takeWhile} from 'rxjs/operators';
import {State} from '../../../app_state';
import {getRun} from '../../../selectors';
import {DataLoadState} from '../../../types/data';
import {
  getTypingTarget,
  isElementShown,
  isShortcutKeyDown,
} from '../../../util/keyboard_shortcuts';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {
  allCardViewBoxesReset,
  metricsBaselineCleared,
  metricsDeltaModeChanged,
  metricsSettingsPaneClosed,
  metricsSettingsPaneToggled,
  metricsShowAllPlugins,
  metricsStepRangeChanged,
  metricsToggleVisiblePlugin,
} from '../../actions';
import {
  getMetricsBaselineRunId,
  getMetricsDeltaMode,
  getMetricsFilteredPluginTypes,
  getMetricsStepRange,
  getMetricsTagFilter,
  getMetricsTagMetadataLoadState,
  getMetricsXAxisType,
  isMetricsSettingsPaneOpen,
  isMetricsSlideoutMenuOpen,
} from '../../store';
import {
  DEFAULT_STEP_RANGE,
  DeltaMode,
  PluginType,
  StepRange,
  XAxisType,
} from '../../types';

@Component({
  standalone: false,
  selector: 'metrics-main-view',
  template: `
    <metrics-main-view-component
      [showFilteredView]="showFilteredView$ | async"
      [isSidepaneOpen]="isSidepaneOpen$ | async"
      [initialTagsLoading]="initialTagsLoading$ | async"
      [filteredPluginTypes]="filteredPluginTypes$ | async"
      [slideOutMenuOpen]="isSlideoutMenuOpen$ | async"
      [syncZoomEnabled]="syncZoomEnabled$ | async"
      [stepRange]="(stepRange$ | async) ?? DEFAULT_STEP_RANGE"
      [isStepAxis]="(isStepAxis$ | async) ?? true"
      [baselineRunName]="baselineRunName$ | async"
      [deltaMode]="(deltaMode$ | async) ?? DeltaMode.ABSOLUTE"
      (onSettingsButtonClicked)="onSettingsButtonClicked()"
      (onCloseSidepaneButtonClicked)="onCloseSidepaneButtonClicked()"
      (onPluginTypeToggled)="onPluginVisibilityToggled($event)"
      (onPluginTypeAllToggled)="onShowAllPlugins()"
      (onSyncZoomToggled)="onSyncZoomToggled()"
      (onResetAllZooms)="onResetAllZooms()"
      (onStepRangeChanged)="onStepRangeChanged($event)"
      (onDeltaModeToggled)="onDeltaModeToggled()"
      (onBaselineCleared)="onBaselineCleared()"
    ></metrics-main-view-component>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainViewContainer implements OnInit, OnDestroy {
  private readonly ngUnsubscribe = new Subject<void>();

  constructor(
    private readonly store: Store<State>,
    private readonly chartSync: ChartSyncService,
    private readonly ngZone: NgZone,
    private readonly hostRef: ElementRef<HTMLElement>,
    @Inject(DOCUMENT) private readonly document: Document
  ) {
    this.isSidepaneOpen$ = this.store.select(isMetricsSettingsPaneOpen);
    this.initialTagsLoading$ = this.store
      .select(getMetricsTagMetadataLoadState)
      .pipe(
        // disconnect and don't listen to store if tags are loaded at least once.
        takeWhile((loadState) => {
          return loadState.lastLoadedTimeInMs === null;
        }, true /** inclusive */),
        map((loadState) => {
          return (
            loadState.state === DataLoadState.LOADING &&
            loadState.lastLoadedTimeInMs === null
          );
        })
      );
    this.showFilteredView$ = this.store.select(getMetricsTagFilter).pipe(
      map((filter) => {
        return filter.length > 0;
      })
    );
    this.filteredPluginTypes$ = this.store.select(
      getMetricsFilteredPluginTypes
    );
    this.isSlideoutMenuOpen$ = this.store.select(isMetricsSlideoutMenuOpen);
    this.syncZoomEnabled$ = this.chartSync.syncZoomEnabled$;
    this.stepRange$ = this.store.select(getMetricsStepRange);
    this.isStepAxis$ = this.store
      .select(getMetricsXAxisType)
      .pipe(map((xAxisType) => xAxisType === XAxisType.STEP));
    this.deltaMode$ = this.store.select(getMetricsDeltaMode);
    this.baselineRunName$ = this.store.select(getMetricsBaselineRunId).pipe(
      switchMap((runId) => {
        if (!runId) return of(null);
        return this.store
          .select(getRun, {runId})
          .pipe(map((run) => run?.name ?? runId));
      })
    );
  }

  readonly DEFAULT_STEP_RANGE = DEFAULT_STEP_RANGE;
  readonly DeltaMode = DeltaMode;

  readonly isSidepaneOpen$: Observable<boolean>;

  readonly initialTagsLoading$: Observable<boolean>;

  readonly showFilteredView$: Observable<boolean>;

  readonly filteredPluginTypes$;

  readonly isSlideoutMenuOpen$: Observable<boolean>;

  readonly syncZoomEnabled$: Observable<boolean>;

  readonly stepRange$: Observable<StepRange>;

  readonly isStepAxis$: Observable<boolean>;

  readonly baselineRunName$: Observable<string | null>;

  readonly deltaMode$: Observable<DeltaMode>;

  ngOnInit() {
    this.ngZone.runOutsideAngular(() => {
      fromEvent<KeyboardEvent>(this.document, 'keydown')
        .pipe(takeUntil(this.ngUnsubscribe))
        .subscribe((event) => this.handleKeyDown(event));
    });
  }

  ngOnDestroy() {
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (
      !isShortcutKeyDown(event, this.document) ||
      !isElementShown(this.hostRef.nativeElement)
    ) {
      return;
    }

    const typingTarget = getTypingTarget(event);
    if (typingTarget) {
      if (event.key === 'Escape') {
        typingTarget.blur();
      }
      return;
    }

    const host = this.hostRef.nativeElement;
    switch (event.key) {
      case '/': {
        const tagInput = host.querySelector<HTMLInputElement>(
          'metrics-tag-filter input'
        );
        if (tagInput) {
          event.preventDefault();
          tagInput.focus();
          tagInput.select();
        }
        break;
      }
      case 'x': {
        if (event.shiftKey) break;
        event.preventDefault();
        this.ngZone.run(() => {
          this.chartSync.toggleSyncZoom();
        });
        break;
      }
      case 's': {
        if (event.shiftKey) break;
        const stepInput = host.querySelector<HTMLInputElement>(
          '.step-range-input:not(:disabled)'
        );
        if (stepInput) {
          event.preventDefault();
          stepInput.focus();
          stepInput.select();
        }
        break;
      }
      case 'l': {
        if (event.shiftKey) break;
        const controls = this.chartSync.getHoveredCardControls();
        if (controls) {
          event.preventDefault();
          this.ngZone.run(() => {
            controls.toggleLogScale();
          });
        }
        break;
      }
      case 'z': {
        if (event.shiftKey) break;
        const controls = this.chartSync.getHoveredCardControls();
        if (controls) {
          event.preventDefault();
          this.ngZone.run(() => {
            controls.resetZoom();
          });
        }
        break;
      }
      case 'Z': {
        if (!event.shiftKey) break;
        event.preventDefault();
        this.ngZone.run(() => {
          this.onResetAllZooms();
        });
        break;
      }
      case ']': {
        event.preventDefault();
        this.ngZone.run(() => {
          this.onSettingsButtonClicked();
        });
        break;
      }
      default:
        break;
    }
  }

  onSettingsButtonClicked() {
    this.store.dispatch(metricsSettingsPaneToggled());
  }

  onCloseSidepaneButtonClicked() {
    this.store.dispatch(metricsSettingsPaneClosed());
  }

  onPluginVisibilityToggled(plugin: PluginType) {
    this.store.dispatch(metricsToggleVisiblePlugin({plugin}));
  }

  onShowAllPlugins() {
    this.store.dispatch(metricsShowAllPlugins());
  }

  onSyncZoomToggled() {
    this.chartSync.toggleSyncZoom();
  }

  onResetAllZooms() {
    this.store.dispatch(allCardViewBoxesReset());
    this.chartSync.triggerResetAllZooms();
  }

  onStepRangeChanged(stepRange: StepRange) {
    this.chartSync.cancelPendingXExtent();
    this.store.dispatch(metricsStepRangeChanged({stepRange}));
  }

  onDeltaModeToggled() {
    this.deltaMode$.pipe(take(1)).subscribe((mode) => {
      const next =
        mode === DeltaMode.PERCENT ? DeltaMode.ABSOLUTE : DeltaMode.PERCENT;
      this.chartSync.cancelPendingXExtent();
      this.store.dispatch(metricsDeltaModeChanged({deltaMode: next}));
    });
  }

  onBaselineCleared() {
    this.chartSync.cancelPendingXExtent();
    this.store.dispatch(metricsBaselineCleared());
  }
}
