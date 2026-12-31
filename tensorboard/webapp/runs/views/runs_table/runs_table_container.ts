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
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Optional,
  Output,
} from '@angular/core';
import {createSelector, Store} from '@ngrx/store';
import {
  BehaviorSubject,
  combineLatest,
  merge,
  Observable,
  of,
  Subject,
} from 'rxjs';
import {
  distinctUntilChanged,
  filter,
  map,
  pairwise,
  skip,
  switchMap,
  take,
  takeUntil,
} from 'rxjs/operators';
import * as alertActions from '../../../alert/actions';
import {areSameRouteKindAndExperiments} from '../../../app_routing';
import {State} from '../../../app_state';
import {
  actions as hparamsActions,
  selectors as hparamsSelectors,
} from '../../../hparams';
import {metricsBaselineRunToggled} from '../../../metrics/actions';
import {
  getCurrentColumnFilters,
  getRenderableRuns,
  getFilteredRenderableRuns,
  getRunsTableSelectableColumns,
} from '../../../metrics/views/main_view/common_selectors';
import {
  getActiveRoute,
  getCurrentRouteRunSelection,
  getExperiment,
  getExperimentIdToExperimentAliasMap,
  getGroupedRunsTableHeaders,
  getMetricsBaselineRunId,
  getRunColorMap,
  getRuns,
  getRunSelectorRegexFilter,
  getRunsLoadState,
  getRunsTableSortingInfo,
} from '../../../selectors';
import {DataLoadState, LoadState} from '../../../types/data';
import {
  AddColumnEvent,
  ColumnHeader,
  ColumnHeaderType,
  FilterAddedEvent,
  ReorderColumnEvent,
  Side,
  SortingInfo,
  TableData,
} from '../../../widgets/data_table/types';
import {dataTableUtils} from '../../../widgets/data_table/utils';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {
  runColorChanged,
  runPageSelectionToggled,
  runSelectionToggled,
  runSelectorRegexFilterChanged,
  runMetricSearchChanged,
  runsTableHeaderAdded,
  runsTableHeaderOrderChanged,
  runsTableHeaderRemoved,
  runsTableSortingInfoChanged,
  selectAllRuns,
  singleRunSelected,
  runCatalogWindowChanged,
} from '../../actions';
import {
  getRunCatalog,
  getRunCatalogWindow,
  getRunMetricOptions,
  getRunMetricSearchState,
  getRunsTableHeaders,
} from '../../store/runs_selectors';
import {MAX_NUM_RUNS_TO_ENABLE_BY_DEFAULT} from '../../store/runs_types';
import {createRunMetricHeader} from '../../types';
import {
  addRunStartTimeSortingMetadata,
  sortTableDataItems,
} from './sorting_utils';
import {RunsTableColumn, RunTableItem} from './types';

const getRunsLoading = createSelector<
  State,
  {experimentId: string},
  LoadState,
  boolean
>(getRunsLoadState, (loadState) => loadState.state === DataLoadState.LOADING);

/**
 * Renders list of experiments.
 *
 * Note: all @Inputs are read once upon initialization. This component does not
 * update when input bindings change.
 */
@Component({
  standalone: false,
  selector: 'runs-table',
  template: `
    <runs-data-table
      [headers]="runsColumns$ | async"
      [data]="sortedRunsTableData$ | async"
      [selectableColumns]="selectableColumns$ | async"
      [numMetricsFound]="(runMetricOptions$ | async)!.total"
      [metricSearchState]="(metricSearchState$ | async)!"
      [numColumnsLoaded]="numColumnsLoaded$ | async"
      [numColumnsToLoad]="numColumnsToLoad$ | async"
      [columnFilters]="columnFilters$ | async"
      [sortingInfo]="sortingInfo$ | async"
      [experimentIds]="experimentIds"
      [scrollTop]="scrollTop"
      [viewportHeight]="viewportHeight"
      [catalog]="(showSelectedOnly$ | async) ? null : (catalog$ | async)"
      [selectedCount]="(selectedCount$ | async) ?? 0"
      [showSelectedOnly]="(showSelectedOnly$ | async) ?? false"
      [baselineRunId]="baselineRunId$ | async"
      (windowChanged)="onWindowChanged($event)"
      [regexFilter]="regexFilter$ | async"
      [loading]="loading$ | async"
      (sortDataBy)="sortDataBy($event)"
      (orderColumns)="orderColumns($event)"
      (onSelectionToggle)="onRunSelectionToggle($event)"
      (onRangeSelectionToggle)="onRangeSelectionToggle($event)"
      (onAllSelectionToggle)="onAllSelectionToggle($event)"
      (onToggleShowSelectedOnly)="onToggleShowSelectedOnly()"
      (onClearSelection)="onClearSelection()"
      (onRunColorChange)="onRunColorChange($event)"
      (onRegexFilterChange)="onRegexFilterChange($event)"
      (onOnlyRunSelected)="onOnlyRunSelected($event)"
      (onBaselineRunToggled)="onBaselineRunToggled($event)"
      (addColumn)="addColumn($event)"
      (removeColumn)="removeColumn($event)"
      (addFilter)="addHparamFilter($event)"
      (columnSearchChanged)="onColumnSearchChanged($event)"
      (loadAllColumns)="loadAllColumns()"
    ></runs-data-table>
  `,
  styles: [
    `
      :host {
        display: flex;
        position: relative;
        flex-direction: column;
      }

      tb-data-table {
        overflow-y: scroll;
        width: 100%;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RunsTableContainer implements OnInit, OnDestroy {
  sortedRunsTableData$: Observable<TableData[]> = of([]);
  loading$: Observable<boolean> | null = null;
  catalog$ = this.store.select(getRunCatalog);
  sortingInfo$;
  selectedCount$: Observable<number>;
  baselineRunId$: Observable<string | null>;
  readonly showSelectedOnly$ = new BehaviorSubject<boolean>(false);

  // Column to disable in the table. The columns are rendered in the order as
  // defined by this input.
  @Input()
  columns: RunsTableColumn[];

  @Input() experimentIds!: string[];
  @Input() scrollTop = 0;
  @Input() viewportHeight = 0;
  @Output() scrollReset = new EventEmitter<void>();

  regexFilter$;
  runsColumns$;
  selectableColumns$;
  runMetricOptions$;
  metricSearchState$;
  numColumnsLoaded$;
  numColumnsToLoad$;

  columnFilters$;

  allRunsTableData$;
  filteredRunsTableData$;

  private readonly ngUnsubscribe;

  constructor(
    private readonly store: Store<State>,
    @Optional() private readonly chartSync?: ChartSyncService
  ) {
    this.sortingInfo$ = this.store.select(getRunsTableSortingInfo);
    this.baselineRunId$ = this.store.select(getMetricsBaselineRunId);
    this.selectedCount$ = this.store.select(getCurrentRouteRunSelection).pipe(
      map((selectionMap) => {
        if (!selectionMap) return 0;
        let count = 0;
        for (const selected of selectionMap.values()) {
          if (selected) count++;
        }
        return count;
      }),
      distinctUntilChanged()
    );
    this.columns = [RunsTableColumn.RUN_NAME];
    this.regexFilter$ = this.store.select(getRunSelectorRegexFilter);
    this.runsColumns$ = this.store.select(getGroupedRunsTableHeaders);
    this.selectableColumns$ = this.store.select(getRunsTableSelectableColumns);
    this.runMetricOptions$ = this.store.select(getRunMetricOptions);
    this.metricSearchState$ = this.store.select(getRunMetricSearchState);
    this.numColumnsLoaded$ = this.store.select(
      hparamsSelectors.getNumDashboardHparamsLoaded
    );
    this.numColumnsToLoad$ = this.store.select(
      hparamsSelectors.getNumDashboardHparamsToLoad
    );
    this.columnFilters$ = this.store.select(getCurrentColumnFilters);
    const mapRunItemsToTableData = (items: RunTableItem[]): TableData[] =>
      items.map((runTableItem) => {
        const tableData: TableData = {
          ...Object.fromEntries(runTableItem.hparams.entries()),
          id: runTableItem.run.id,
          run: runTableItem.run.name,
          experimentName: runTableItem.experimentName,
          experimentAlias: runTableItem.experimentAlias,
          selected: runTableItem.selected,
          color: runTableItem.runColor,
        };
        for (const [tag, value] of Object.entries(
          runTableItem.run.latestValues ?? {}
        )) {
          tableData[createRunMetricHeader(tag).name] = value;
        }
        return addRunStartTimeSortingMetadata(
          tableData,
          runTableItem.run.startTime
        );
      });

    this.filteredRunsTableData$ = this.store
      .select(getFilteredRenderableRuns)
      .pipe(map(mapRunItemsToTableData));

    this.allRunsTableData$ = this.store
      .select(
        createSelector(
          getFilteredRenderableRuns,
          getRenderableRuns,
          getRunCatalog,
          (filtered, runs, catalog) => (catalog ? runs : filtered)
        )
      )
      .pipe(map(mapRunItemsToTableData));
    this.ngUnsubscribe = new Subject<void>();
    this.store
      .select(getRunCatalogWindow)
      .pipe(
        pairwise(),
        filter(
          ([previous, current]) => previous.offset > 0 && current.offset === 0
        ),
        takeUntil(this.ngUnsubscribe)
      )
      .subscribe(() => this.scrollReset.emit());
    // Whatever changes the filter or the order, such as a group chosen by key or
    // a chart ranking the runs, the user wants to see what comes first.
    merge(
      this.store.select(getRunSelectorRegexFilter).pipe(skip(1)),
      this.sortingInfo$.pipe(skip(1))
    )
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe(() => this.scrollReset.emit());
  }

  ngOnInit() {
    const getRunTableItemsPerExperiment = this.experimentIds.map((id) =>
      this.getRunTableItemsForExperiment(id)
    );

    this.sortedRunsTableData$ = this.showSelectedOnly$.pipe(
      switchMap((showSelectedOnly) =>
        combineLatest([
          showSelectedOnly
            ? this.filteredRunsTableData$
            : this.allRunsTableData$,
          this.sortingInfo$,
          this.catalog$,
        ]).pipe(
          map(([items, sortingInfo, catalog]) => {
            if (showSelectedOnly) {
              // Use `filteredRunsTableData$` in both paged and non-paged modes
              // so active regex/hparam/metric filters apply consistently.
              const selectedItems = items.filter((item) =>
                Boolean(item['selected'])
              );
              return sortTableDataItems(selectedItems, sortingInfo);
            }
            if (!catalog) return sortTableDataItems(items, sortingInfo);
            const byId = new Map(items.map((item) => [item.id, item]));
            return catalog.runIds.flatMap((id) => {
              const item = byId.get(id);
              return item ? [item] : [];
            });
          })
        )
      )
    );

    const rawAllUnsortedRunTableItems$ = combineLatest(
      getRunTableItemsPerExperiment
    ).pipe(
      map((itemsForExperiments: RunTableItem[][]) => {
        const items = [] as RunTableItem[];
        return items.concat(...itemsForExperiments);
      })
    );

    const getRunsLoadingPerExperiment = this.experimentIds.map((id) => {
      return this.store.select(getRunsLoading, {experimentId: id});
    });
    this.loading$ = combineLatest(getRunsLoadingPerExperiment).pipe(
      map((experimentsLoading) => {
        return experimentsLoading.some((isLoading) => isLoading);
      })
    );

    /**
     * For consumers who show checkboxes, notify users that new runs may not be
     * selected by default.
     *
     * Warning: this pattern is not recommended in general. Dispatching
     * `alertReported` would be better handled in a Ngrx Reducer in response
     * to `fetchRunsSucceeded` or via the declared alert registrations using
     * `alertFromAction`. Unfortunately, those currently have no way of knowing
     * whether a run table is actually shown (with checkboxes), so we make a
     * special exception here. A more 'Ngrx pure' approach would require making
     * the store aware of the visibility of any run tables.
     */
    if (this.columns.includes(RunsTableColumn.CHECKBOX)) {
      const runsExceedLimitForRoute$ = this.store.select(getActiveRoute).pipe(
        takeUntil(this.ngUnsubscribe),
        distinctUntilChanged((prevRoute, currRoute) => {
          // Avoid showing it more than once per route, since it would be
          // annoying to see the alert on every auto-reload or when user
          // changes tabs.
          return areSameRouteKindAndExperiments(prevRoute, currRoute);
        }),
        switchMap(() => {
          // In paged catalog mode, check `catalog.total` directly instead of
          // keeping `rawAllUnsortedRunTableItems$` subscribed forever on every
          // checkbox toggle or color change.
          return this.catalog$.pipe(
            switchMap((catalog) =>
              catalog
                ? of(
                    this.experimentIds.reduce(
                      (sum, id) => sum + (catalog.totals[id] ?? 0),
                      0
                    ) > MAX_NUM_RUNS_TO_ENABLE_BY_DEFAULT
                  )
                : rawAllUnsortedRunTableItems$.pipe(
                    map(
                      (runTableItems: RunTableItem[]) =>
                        runTableItems.length > MAX_NUM_RUNS_TO_ENABLE_BY_DEFAULT
                    )
                  )
            ),
            filter(Boolean),
            take(1)
          );
        })
      );
      runsExceedLimitForRoute$.subscribe(() => {
        const text =
          `The number of runs exceeds ` +
          `${MAX_NUM_RUNS_TO_ENABLE_BY_DEFAULT}. New runs are unselected ` +
          `for performance reasons.`;
        this.store.dispatch(
          alertActions.alertReported({localizedMessage: text})
        );
      });
    }
  }

  ngOnDestroy() {
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  onWindowChanged(window: {offset: number; limit: number}) {
    this.store.dispatch(runCatalogWindowChanged(window));
  }

  sortDataBy(sortingInfo: SortingInfo) {
    this.store.dispatch(runsTableSortingInfoChanged({sortingInfo}));
  }

  private getRunTableItemsForExperiment(
    experimentId: string
  ): Observable<RunTableItem[]> {
    return combineLatest([
      this.store.select(getRuns, {experimentId}),
      this.store.select(getExperiment, {experimentId}),
      this.store.select(getCurrentRouteRunSelection),
      this.store.select(getRunColorMap),
      this.store.select(getExperimentIdToExperimentAliasMap),
    ]).pipe(
      map(([runs, experiment, selectionMap, colorMap, experimentIdToAlias]) => {
        return runs.map((run) => {
          const hparamMap: RunTableItem['hparams'] = new Map();
          (run.hparams || []).forEach((hparam) => {
            hparamMap.set(hparam.name, hparam.value);
          });
          const metricMap: RunTableItem['metrics'] = new Map();
          (run.metrics || []).forEach((metric) => {
            metricMap.set(metric.tag, metric.value);
          });
          return {
            run,
            experimentName: experiment?.name || '',
            experimentAlias: experimentIdToAlias[experimentId],
            selected: Boolean(selectionMap && selectionMap.get(run.id)),
            runColor: colorMap[run.id],
            hparams: hparamMap,
            metrics: metricMap,
          };
        });
      })
    );
  }

  onRunSelectionToggle(id: string) {
    this.store.dispatch(
      runSelectionToggled({
        runId: id,
      })
    );
  }

  onRangeSelectionToggle(runIds: string[]) {
    if (runIds.length === 0) return;
    this.store.dispatch(runPageSelectionToggled({runIds}));
  }

  onToggleShowSelectedOnly() {
    this.scrollReset.emit();
    this.showSelectedOnly$.next(!this.showSelectedOnly$.getValue());
  }

  onClearSelection() {
    this.store
      .select(getCurrentRouteRunSelection)
      .pipe(take(1))
      .subscribe((selectionMap) => {
        if (!selectionMap) return;
        const selectedIds: string[] = [];
        for (const [id, selected] of selectionMap.entries()) {
          if (selected) selectedIds.push(id);
        }
        if (selectedIds.length > 0) {
          this.store.dispatch(runPageSelectionToggled({runIds: selectedIds}));
        }
        if (this.showSelectedOnly$.getValue()) {
          this.scrollReset.emit();
          this.showSelectedOnly$.next(false);
        }
      });
  }

  onOnlyRunSelected(runId: string) {
    this.store.dispatch(
      singleRunSelected({
        runId,
      })
    );
  }

  onBaselineRunToggled(runId: string) {
    combineLatest([
      this.store.select(getMetricsBaselineRunId),
      this.store.select(getCurrentRouteRunSelection),
    ])
      .pipe(take(1))
      .subscribe(([currentBaseline, selectionMap]) => {
        const activating = currentBaseline !== runId;
        if (activating && !selectionMap?.get(runId)) {
          this.store.dispatch(runSelectionToggled({runId}));
        }
        this.chartSync?.cancelPendingXExtent();
        this.store.dispatch(metricsBaselineRunToggled({runId}));
      });
  }

  onAllSelectionToggle(runIds: string[]) {
    if (this.showSelectedOnly$.getValue()) {
      this.store.dispatch(runPageSelectionToggled({runIds}));
      return;
    }
    // In paged mode the table only holds one window of runs, so toggling
    // exactly the emitted ids would leave every other page untouched. Resolve
    // the full table scope first; without a catalog the emitted ids already
    // cover every run.
    this.catalog$.pipe(take(1)).subscribe((catalog) => {
      if (!catalog) {
        this.store.dispatch(runPageSelectionToggled({runIds}));
        return;
      }
      this.store.dispatch(selectAllRuns());
    });
  }

  onRegexFilterChange(regexString: string) {
    this.store.dispatch(runSelectorRegexFilterChanged({regexString}));
  }

  onRunColorChange({runId, newColor}: {runId: string; newColor: string}) {
    this.store.dispatch(runColorChanged({runId, newColor}));
  }

  addColumn({column, nextTo, side}: AddColumnEvent) {
    if (column.type === ColumnHeaderType.RUN_METRIC) {
      this.store
        .select(getRunsTableHeaders)
        .pipe(take(1))
        .subscribe((headers) => {
          const nextToIndex = headers.findIndex(
            ({name}) => name === nextTo?.name
          );
          this.store.dispatch(
            runsTableHeaderAdded({
              header: {...column, enabled: true},
              ...(nextToIndex === -1
                ? {}
                : {
                    index: side === Side.RIGHT ? nextToIndex + 1 : nextToIndex,
                  }),
            })
          );
        });
      return;
    }
    this.store.dispatch(
      hparamsActions.dashboardHparamColumnAdded({
        column,
        nextTo,
        side,
      })
    );
  }

  removeColumn(header: ColumnHeader) {
    if (header.type === ColumnHeaderType.RUN_METRIC) {
      this.store.dispatch(runsTableHeaderRemoved({header}));
      return;
    }
    this.store.dispatch(
      hparamsActions.dashboardHparamColumnRemoved({column: header})
    );
  }

  orderColumns(event: ReorderColumnEvent) {
    const {source, destination, side} = event;
    if (source.type === ColumnHeaderType.RUN_METRIC) {
      this.store
        .select(getRunsTableHeaders)
        .pipe(take(1))
        .subscribe((headers) => {
          this.store.dispatch(
            runsTableHeaderOrderChanged({
              newHeaderOrder: dataTableUtils.moveColumn(
                headers,
                source,
                destination,
                side
              ),
            })
          );
        });
      return;
    }
    this.store.dispatch(
      hparamsActions.dashboardHparamColumnOrderChanged(event)
    );
  }

  addHparamFilter(event: FilterAddedEvent) {
    this.store.dispatch(
      hparamsActions.dashboardHparamFilterAdded({
        name: event.name,
        filter: event.value,
      })
    );
  }

  onColumnSearchChanged(query: string) {
    this.store.dispatch(runMetricSearchChanged({query}));
  }

  loadAllColumns() {
    this.store.dispatch(hparamsActions.loadAllDashboardHparams());
  }
}

export const TEST_ONLY = {
  getRunsLoading,
};
