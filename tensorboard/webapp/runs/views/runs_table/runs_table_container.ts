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
  Output,
} from '@angular/core';
import {createSelector, Store} from '@ngrx/store';
import {BehaviorSubject, combineLatest, Observable, of, Subject} from 'rxjs';
import {
  distinctUntilChanged,
  filter,
  map,
  pairwise,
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
import {
  getCurrentColumnFilters,
  getRenderableRuns,
  getFilteredRenderableRuns,
  getSelectableColumns,
} from '../../../metrics/views/main_view/common_selectors';
import {
  getActiveRoute,
  getCurrentRouteRunSelection,
  getRunSelectionMapFilteredToCurrentRoute,
  getCanUndoRunSelection,
  getExperiment,
  getExperimentIdToExperimentAliasMap,
  getGroupedRunsTableHeaders,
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
  FilterAddedEvent,
  ReorderColumnEvent,
  SortingInfo,
  TableData,
} from '../../../widgets/data_table/types';
import {
  runAliasChanged,
  runColorChanged,
  runPageSelectionToggled,
  runSelectionToggled,
  runSelectionUndone,
  runSelectorRegexFilterChanged,
  runsTableSortingInfoChanged,
  selectAllRuns,
  singleRunSelected,
  runCatalogWindowChanged,
} from '../../actions';
import {
  getRunCatalog,
  getRunCatalogWindow,
  getRunDisplayNames,
  getRunAliases,
} from '../../store/runs_selectors';
import {MAX_NUM_RUNS_TO_ENABLE_BY_DEFAULT} from '../../store/runs_types';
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

function countSelected(selection: Map<string, boolean> | null): number {
  let count = 0;
  if (selection) {
    for (const selected of selection.values()) {
      if (selected) count++;
    }
  }
  return count;
}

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
      [displayNames]="displayNames$ | async"
      [aliases]="aliases$ | async"
      (onAliasChange)="onAliasChange($event)"
      [selectableColumns]="selectableColumns$ | async"
      [numColumnsLoaded]="numColumnsLoaded$ | async"
      [numColumnsToLoad]="numColumnsToLoad$ | async"
      [columnFilters]="columnFilters$ | async"
      [sortingInfo]="sortingInfo$ | async"
      [experimentIds]="experimentIds"
      [scrollTop]="scrollTop"
      [viewportHeight]="viewportHeight"
      [catalog]="(showSelectedOnly$ | async) ? null : (catalog$ | async)"
      [totalSelected]="(totalSelected$ | async) ?? 0"
      [canUndo]="(canUndo$ | async) ?? false"
      (onUndoSelection)="undoSelection()"
      [selectedCount]="(selectedCount$ | async) ?? 0"
      [showSelectedOnly]="(showSelectedOnly$ | async) ?? false"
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
      (onSelectionDblClick)="onRunSelectionDblClick($event)"
      (addColumn)="addColumn($event)"
      (removeColumn)="removeColumn($event)"
      (addFilter)="addHparamFilter($event)"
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
  readonly displayNames$ = this.store.select(getRunDisplayNames);
  readonly aliases$ = this.store.select(getRunAliases);
  sortingInfo$;
  readonly canUndo$ = this.store.select(getCanUndoRunSelection);
  readonly totalSelected$ = this.store
    .select(getRunSelectionMapFilteredToCurrentRoute)
    .pipe(map(countSelected), distinctUntilChanged());
  // Include hyperparameter and metric filters even when the table is paged.
  private readonly selectedIds$ = this.store.select(getFilteredRenderableRuns).pipe(
    map((items) => items.filter((item) => item.selected).map(({run}) => run.id))
  );
  selectedCount$: Observable<number>;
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
  numColumnsLoaded$;
  numColumnsToLoad$;

  columnFilters$;

  allRunsTableData$;
  filteredRunsTableData$;

  private readonly ngUnsubscribe;

  constructor(private readonly store: Store<State>) {
    this.sortingInfo$ = this.store.select(getRunsTableSortingInfo);
    this.selectedCount$ = this.selectedIds$.pipe(
      map((ids) => ids.length),
      distinctUntilChanged()
    );
    this.columns = [RunsTableColumn.RUN_NAME];
    this.regexFilter$ = this.store.select(getRunSelectorRegexFilter);
    this.runsColumns$ = this.store.select(getGroupedRunsTableHeaders);
    this.selectableColumns$ = this.store.select(getSelectableColumns);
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
    this.scrollReset.emit();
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

  undoSelection() {
    this.store.dispatch(runSelectionUndone());
  }

  onClearSelection() {
    this.selectedIds$
      .pipe(take(1))
      .subscribe((selectedIds) => {
        if (selectedIds.length > 0) {
          this.store.dispatch(runPageSelectionToggled({runIds: selectedIds}));
        }
        if (this.showSelectedOnly$.getValue()) {
          this.scrollReset.emit();
          this.showSelectedOnly$.next(false);
        }
      });
  }

  onRunSelectionDblClick(runId: string) {
    this.store.dispatch(
      singleRunSelected({
        runId,
      })
    );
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
    this.scrollReset.emit();
    this.store.dispatch(runSelectorRegexFilterChanged({regexString}));
  }

  onAliasChange(change: {runId: string; alias: string}) {
    this.store.dispatch(runAliasChanged(change));
  }

  onRunColorChange({runId, newColor}: {runId: string; newColor: string}) {
    this.store.dispatch(runColorChanged({runId, newColor}));
  }

  addColumn({column, nextTo, side}: AddColumnEvent) {
    this.store.dispatch(
      hparamsActions.dashboardHparamColumnAdded({
        column,
        nextTo,
        side,
      })
    );
  }

  removeColumn(header: ColumnHeader) {
    this.store.dispatch(
      hparamsActions.dashboardHparamColumnRemoved({column: header})
    );
  }

  orderColumns(event: ReorderColumnEvent) {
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

  loadAllColumns() {
    this.store.dispatch(hparamsActions.loadAllDashboardHparams());
  }
}

export const TEST_ONLY = {
  getRunsLoading,
};
