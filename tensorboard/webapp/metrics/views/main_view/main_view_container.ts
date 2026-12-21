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
  EventEmitter,
  Input,
  Output,
  Inject,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import {createSelector, Store} from '@ngrx/store';
import {fromEvent, Observable, Subject} from 'rxjs';
import {distinctUntilChanged, map, skip, takeUntil, takeWhile} from 'rxjs/operators';
import {State} from '../../../app_state';
import {
  getCurrentRouteRunSelection,
  getPlugins,
  getRunSelectorRegexFilter,
} from '../../../selectors';
import {getActiveNamespaceId} from '../../../selectors';
import {getExperimentIdsFromRoute} from '../../../selectors';
import {ReloadService} from '../../../reloader/reload_service';
import {DataLoadState} from '../../../types/data';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {
  allCardViewBoxesReset,
  metricsChangeCardColumns,
  metricsChangeScalarSmoothing,
  metricsChangeXAxisType,
  metricsSharedWindowChanged,
  metricsSettingsPaneClosed,
  metricsSettingsPaneToggled,
  metricsShowAllPlugins,
  metricsToggleVisiblePlugin,
} from '../../actions';
import {
  getMetricsFilteredPluginTypes,
  getMetricsCardColumns,
  getMetricsCardMinWidth,
  getMetricsScalarSmoothing,
  getMetricsCatalogEnabled,
  getMetricsCatalogTotalGroups,
  getMetricsSharedWindow,
  getMetricsTagFilter,
  getMetricsTagMetadataLoadState,
  getMetricsXAxisType,
  isMetricsSettingsPaneOpen,
  isMetricsSlideoutMenuOpen,
} from '../../store';
import {PluginType, XAxisType} from '../../types';
import {ScalarInspection} from '../card_renderer/scalar_inspection';
import {getSortedRenderableCardIdsWithMetadata} from './common_selectors';

// A catalog page is only a window into the logdir. Use the plugin listing
// instead of inferring availability from cards in the current viewport.
const getAvailablePlugins = createSelector(
  getPlugins,
  (plugins) =>
    new Set(
      Object.values(PluginType).filter(
        (plugin) => plugins[plugin]?.enabled !== false
      )
    )
);

const getEmptyMessage = createSelector(
  getMetricsTagMetadataLoadState,
  getCurrentRouteRunSelection,
  getRunSelectorRegexFilter,
  getMetricsFilteredPluginTypes,
  getMetricsCatalogEnabled,
  getMetricsCatalogTotalGroups,
  getSortedRenderableCardIdsWithMetadata,
  (load, selection, regex, plugins, catalog, groups, cards) => {
    if (
      load.state === DataLoadState.FAILED &&
      load.lastLoadedTimeInMs === null
    ) {
      return 'Could not load metrics. Refresh to try again.';
    }
    if (load.state !== DataLoadState.LOADED) return '';
    if (selection && !Array.from(selection.values()).some(Boolean)) {
      return regex
        ? 'No selected runs match the run filter. Edit the filter or select a matching run.'
        : 'Select a run to see its metrics.';
    }
    const hasGroups = catalog
      ? groups > 0
      : plugins.size
      ? cards.some((card) => plugins.has(card.plugin))
      : cards.length > 0;
    if (hasGroups) return '';
    return plugins.size
      ? 'No metrics match the selected visualization types. Choose All to clear the filter.'
      : 'No metrics found. Check the log directory or refresh after logging data.';
  }
);

const selectViewport = createSelector(
  getActiveNamespaceId,
  getMetricsXAxisType,
  getMetricsSharedWindow,
  (namespace, axis, window) => ({namespace, axis, x: window?.x ?? null})
);
import {MainViewComponent} from './main_view_component';

const BLOCKING_OVERLAY_SELECTOR =
  'dialog[open], .cdk-overlay-backdrop, [role="dialog"], [role="alertdialog"], .mat-mdc-menu-panel, .color-picker.open';

function getDeepEventTarget(event: Event): EventTarget | null {
  const path = event.composedPath?.();
  return path && path.length > 0 ? path[0] : event.target;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(target.type.toLowerCase());
  }
  const tagName = target.tagName;
  return (
    tagName === 'TEXTAREA' || tagName === 'SELECT' || target.isContentEditable
  );
}

@Component({
  standalone: false,
  selector: 'metrics-main-view',
  template: `
    <metrics-main-view-component
      [focusCharts]="focusCharts"
      (focusChartsChange)="focusChartsChange.emit($event)"
      [cardColumns]="cardColumns$ | async"
      [cardMinWidth]="cardMinWidth$ | async"
      [scalarSmoothing]="scalarSmoothing$ | async"
      [xAxisType]="xAxisType$ | async"
      [availablePlugins]="availablePlugins$ | async"
      [emptyMessage]="emptyMessage$ | async"
      (cardColumnsChanged)="onCardColumnsChanged($event)"
      (scalarSmoothingChanged)="onScalarSmoothingChanged($event)"
      (xAxisTypeChanged)="onXAxisTypeChanged($event)"
      [showFilteredView]="showFilteredView$ | async"
      [isSidepaneOpen]="isSidepaneOpen$ | async"
      [initialTagsLoading]="initialTagsLoading$ | async"
      [filteredPluginTypes]="filteredPluginTypes$ | async"
      [slideOutMenuOpen]="isSlideoutMenuOpen$ | async"
      [syncZoomEnabled]="syncZoomEnabled$ | async"
      (onSettingsButtonClicked)="onSettingsButtonClicked()"
      (onCloseSidepaneButtonClicked)="onCloseSidepaneButtonClicked()"
      (onPluginTypeToggled)="onPluginVisibilityToggled($event)"
      (onPluginTypeAllToggled)="onShowAllPlugins()"
      (onSyncZoomToggled)="onSyncZoomToggled()"
      (onResetAllZooms)="onResetAllZooms()"
    ></metrics-main-view-component>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainViewContainer implements OnInit, OnDestroy {
  @Input() focusCharts = false;
  @Output() focusChartsChange = new EventEmitter<boolean>();

  readonly cardColumns$;
  readonly cardMinWidth$;
  readonly scalarSmoothing$;
  readonly xAxisType$;
  readonly availablePlugins$;
  readonly emptyMessage$;
  @ViewChild(MainViewComponent) private view?: MainViewComponent;
  private readonly ngUnsubscribe = new Subject<void>();

  constructor(
    private readonly store: Store<State>,
    private readonly inspection: ScalarInspection,
    private readonly reload: ReloadService,
    private readonly chartSync: ChartSyncService,
    private readonly ngZone: NgZone,
    private readonly hostRef: ElementRef<HTMLElement>,
    @Inject(DOCUMENT) private readonly document: Document
  ) {
    this.cardColumns$ = this.store.select(getMetricsCardColumns);
    this.cardMinWidth$ = this.store.select(getMetricsCardMinWidth);
    this.scalarSmoothing$ = this.store.select(getMetricsScalarSmoothing);
    this.xAxisType$ = this.store.select(getMetricsXAxisType);
    this.availablePlugins$ = this.store.select(getAvailablePlugins);
    this.emptyMessage$ = this.store.select(getEmptyMessage);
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
  }

  readonly isSidepaneOpen$: Observable<boolean>;

  readonly initialTagsLoading$: Observable<boolean>;

  readonly showFilteredView$: Observable<boolean>;

  readonly filteredPluginTypes$;

  readonly isSlideoutMenuOpen$: Observable<boolean>;

  readonly syncZoomEnabled$: Observable<boolean>;

  ngOnInit() {
    let previous: ReturnType<typeof selectViewport> | undefined;
    this.store
      .select(selectViewport)
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe((view) => {
        // Committed changes round-trip through the store by reference.
        // Only replay externally restored windows, never our own updates.
        const changedAxis = previous && previous.axis !== view.axis;
        if (
          !previous ||
          changedAxis ||
          previous.namespace !== view.namespace ||
          this.chartSync.currentXExtent !== view.x
        ) {
          if (changedAxis) this.chartSync.triggerResetAllZooms();
          this.chartSync.restoreWindow(view.x);
        }
        previous = view;
      });
    this.chartSync.committedWindow$
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe((x) => {
        this.store.dispatch(
          !x && this.chartSync.isSyncZoomEnabled()
            ? allCardViewBoxesReset()
            : metricsSharedWindowChanged({x})
        );
      });
    this.store
      .select(getExperimentIdsFromRoute)
      .pipe(
        map((ids) => JSON.stringify(ids)),
        distinctUntilChanged(),
        skip(1),
        takeUntil(this.ngUnsubscribe)
      )
      .subscribe(() => {
        this.inspection.close();
        this.chartSync.baselineRunId$.next(null);
      });

    this.ngZone.runOutsideAngular(() => {
      fromEvent<KeyboardEvent>(this.document, 'keydown')
        .pipe(takeUntil(this.ngUnsubscribe))
        .subscribe((event) => this.handleKeyDown(event));
    });
  }

  ngOnDestroy() {
    this.inspection.close();
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  private isViewActive(): boolean {
    const host = this.hostRef.nativeElement;
    if (!host || !host.isConnected) {
      return false;
    }
    const style = this.document.defaultView?.getComputedStyle(host);
    if (style && (style.visibility === 'hidden' || style.display === 'none')) {
      return false;
    }
    return true;
  }

  private handleKeyDown(event: KeyboardEvent): void {
    const palette =
      event.key.toLowerCase() === 'k' &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey;
    if (
      event.defaultPrevented ||
      event.repeat ||
      ((event.ctrlKey || event.metaKey) && !palette) ||
      event.altKey ||
      event.isComposing
    ) {
      return;
    }

    if (!this.isViewActive()) {
      return;
    }

    if (this.document.querySelector(BLOCKING_OVERLAY_SELECTOR)) {
      return;
    }

    const target = getDeepEventTarget(event);
    if (isEditableElement(target)) {
      if (event.key === 'Escape') {
        (target as HTMLElement).blur();
      }
      return;
    }

    const commands = this.view?.commands;
    if (commands && (palette || event.key === '?')) {
      event.preventDefault();
      this.ngZone.run(() => commands.open(palette ? 'commands' : 'help'));
      return;
    }
    const host = this.hostRef.nativeElement;
    switch (event.key) {
      case 'i': {
        const inspect = this.chartSync.getHoveredCardControls()?.inspect;
        if (!event.shiftKey && inspect) {
          event.preventDefault();
          this.ngZone.run(inspect);
        }
        break;
      }
      case 'Escape': {
        if (this.inspection.snapshot$.value) {
          event.preventDefault();
          this.ngZone.run(() => this.inspection.close());
        }
        break;
      }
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
      case 'f': {
        if (event.shiftKey) break;
        const dashboardRoot =
          host.closest('metrics-dashboard') ?? this.document;
        const runInput = dashboardRoot.querySelector<HTMLInputElement>(
          'runs-data-table .run-filter input'
        );
        if (runInput) {
          event.preventDefault();
          runInput.focus();
          runInput.select();
        }
        break;
      }
      case 'g': {
        if (event.shiftKey) break;
        event.preventDefault();
        this.ngZone.run(() => this.focusChartsChange.emit(!this.focusCharts));
        break;
      }
      case 'c': {
        if (event.shiftKey) break;
        const button = host.querySelector<HTMLButtonElement>('.compare-button');
        if (button) {
          event.preventDefault();
          this.ngZone.run(() => button.click());
        }
        break;
      }
      case 'r': {
        if (event.shiftKey) break;
        event.preventDefault();
        this.ngZone.run(() => {
          this.reload.request();
        });
        break;
      }
      case '[':
      case ']': {
        if (event.shiftKey || !this.chartSync.currentXExtent) break;
        event.preventDefault();
        this.ngZone.run(() =>
          this.chartSync.panWindow(event.key === '[' ? -1 : 1)
        );
        break;
      }
      case 'Backspace': {
        if (event.shiftKey || !this.chartSync.viewport$.value.canUndo) break;
        event.preventDefault();
        this.ngZone.run(() => this.chartSync.undoWindow());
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
      default:
        break;
    }
  }

  onCardColumnsChanged(cardColumns: number | null) {
    this.store.dispatch(metricsChangeCardColumns({cardColumns}));
  }

  onXAxisTypeChanged(xAxisType: XAxisType) {
    this.store.dispatch(metricsChangeXAxisType({xAxisType}));
  }

  onScalarSmoothingChanged(smoothing: number) {
    this.store.dispatch(metricsChangeScalarSmoothing({smoothing}));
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
    this.chartSync.triggerResetAllZooms();
    this.store.dispatch(allCardViewBoxesReset());
  }
}
