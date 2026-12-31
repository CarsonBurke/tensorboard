/* Copyright 2023 The TensorFlow Authors. All Rights Reserved.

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
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Optional,
  Output,
  SimpleChanges,
} from '@angular/core';
import {fromEvent, Subject} from 'rxjs';
import {takeUntil} from 'rxjs/operators';
import {
  ColumnHeader,
  TableData,
  SortingInfo,
  SortingOrder,
  ColumnHeaderType,
  FilterAddedEvent,
  DiscreteFilter,
  IntervalFilter,
  ReorderColumnEvent,
  AddColumnEvent,
} from '../../../widgets/data_table/types';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {DataLoadState} from '../../../types/data';
import {isValidRegex} from '../../../util/matcher';
import {memoize} from '../../../util/memoize';
import {RUN_START_TIME_SORT_KEY} from './sorting_utils';

const ROW_HEIGHT_IN_PX = 32;
const OVERSCAN_ROWS = 10;
const INITIAL_RENDERED_ROWS = 50;
// Browser layout engines cannot represent arbitrarily tall scroll elements.
// Compress only the empty scroll canvas, never the rendered row height.
const MAX_SCROLL_HEIGHT_IN_PX = 10_000_000;

/** Whether the column has the values of a metric or hyperparameter. */
function isProperty({type}: ColumnHeader): boolean {
  return (
    type === ColumnHeaderType.RUN_METRIC || type === ColumnHeaderType.HPARAM
  );
}

@Component({
  standalone: false,
  selector: 'runs-data-table',
  templateUrl: 'runs_data_table.ng.html',
  styleUrls: ['runs_data_table.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RunsDataTable implements AfterViewInit, OnChanges, OnDestroy {
  @Input() headers!: ColumnHeader[];
  @Input() data!: TableData[];
  @Input() sortingInfo!: SortingInfo;
  @Input() experimentIds!: string[];
  @Input() regexFilter!: string;
  @Input() selectableColumns!: ColumnHeader[];
  @Input() numMetricsFound = 0;
  @Input() metricSearchState = DataLoadState.LOADED;
  @Input() numColumnsLoaded!: number;
  @Input() numColumnsToLoad!: number;
  @Input() loading!: boolean;
  @Input() columnFilters!: Map<string, DiscreteFilter | IntervalFilter>;
  @Input() scrollTop = 0;
  @Input() viewportHeight = 0;
  @Input() selectedCount = 0;
  @Input() showSelectedOnly = false;
  @Input() baselineRunId: string | null = null;
  @Input() catalog: {
    runIds: string[];
    totals: Record<string, number>;
    offset: number;
  } | null = null;
  @Output() windowChanged = new EventEmitter<{offset: number; limit: number}>(
    true
  );

  private requestedWindow: {offset: number; limit: number} | null = null;
  private lastClickedRunId: string | null = null;
  private lastClickedTargetSelected = true;
  private hoveredRunId: string | null = null;
  private readonly ngUnsubscribe = new Subject<void>();

  constructor(
    @Optional() private readonly chartSync?: ChartSyncService,
    @Optional() private readonly elementRef?: ElementRef<HTMLElement>,
    @Optional() private readonly ngZone?: NgZone
  ) {}

  readonly isProperty = isProperty;
  ColumnHeaderType = ColumnHeaderType;
  SortingOrder = SortingOrder;
  runStartTimeSortKey = RUN_START_TIME_SORT_KEY;

  visibleData: TableData[] = [];
  topSpacerHeightInPx = 0;
  bottomSpacerHeightInPx = 0;
  isRegexFilterValid = true;
  runCountLabel = '';
  selectAllLabel = '';

  private renderedData: TableData[] | null = null;
  private renderedStart = -1;
  private renderedEnd = -1;

  @Output() sortDataBy = new EventEmitter<SortingInfo>();
  @Output() orderColumns = new EventEmitter<ReorderColumnEvent>();
  @Output() onSelectionToggle = new EventEmitter<string>();
  @Output() onRangeSelectionToggle = new EventEmitter<string[]>();
  @Output() onAllSelectionToggle = new EventEmitter<string[]>();
  @Output() onToggleShowSelectedOnly = new EventEmitter<void>();
  @Output() onClearSelection = new EventEmitter<void>();
  @Output() onRegexFilterChange = new EventEmitter<string>();
  @Output() onRunColorChange = new EventEmitter<{
    runId: string;
    newColor: string;
  }>();
  @Output() addColumn = new EventEmitter<AddColumnEvent>();
  @Output() removeColumn = new EventEmitter<ColumnHeader>();
  @Output() onOnlyRunSelected = new EventEmitter<string>();
  @Output() onBaselineRunToggled = new EventEmitter<string>();
  @Output() addFilter = new EventEmitter<FilterAddedEvent>();
  @Output() loadAllColumns = new EventEmitter<null>();
  @Output() columnSearchChanged = new EventEmitter<string>();

  // Columns must be memoized to stop needless re-rendering of the content and headers in these
  // columns. This has been known to cause problems with the controls in these columns,
  // specifically the add button.
  extendHeaders = memoize(this.internalExtendHeaders);

  private internalExtendHeaders(headers: ColumnHeader[]) {
    // The color comes right after the checkbox that turns it on, where it stays
    // visible however long the names and however many the columns.
    return ([] as Array<ColumnHeader>).concat(
      [
        {
          name: 'selected',
          displayName: '',
          type: ColumnHeaderType.CUSTOM,
          enabled: true,
        },
        {
          name: 'color',
          displayName: '',
          type: ColumnHeaderType.COLOR,
          enabled: true,
        },
      ],
      // Zero-width spaces let a long title break between its words.
      headers.map((header) =>
        isProperty(header)
          ? {
              ...header,
              displayName: header.displayName.replace(/[_.-]/g, '$&\u200b'),
            }
          : header
      )
    );
  }

  /** Whether the runs are in one of the orders of the menu of the run column. */
  isSortedByRun(): boolean {
    return (
      this.sortingInfo.name === 'run' ||
      this.sortingInfo.name === RUN_START_TIME_SORT_KEY
    );
  }

  ngAfterViewInit() {
    if (!this.elementRef || !this.ngZone) {
      return;
    }
    this.ngZone.runOutsideAngular(() => {
      fromEvent<MouseEvent>(this.elementRef!.nativeElement, 'mouseover', {
        passive: true,
      })
        .pipe(takeUntil(this.ngUnsubscribe))
        .subscribe((event) => {
          const target = event.target as Element | null;
          const rowEl = target?.closest?.('tb-data-table-content-row[data-id]');
          const runId = rowEl?.getAttribute('data-id') ?? null;
          if (!runId) {
            this.clearHoveredRun();
            return;
          }
          const row = this.visibleData.find((item) => item.id === runId);
          if (!row || !row['selected']) {
            this.clearHoveredRun();
            return;
          }
          this.hoveredRunId = row.id;
          this.chartSync?.setHighlightedRunId(row.id);
        });

      fromEvent<MouseEvent>(this.elementRef!.nativeElement, 'mouseleave', {
        passive: true,
      })
        .pipe(takeUntil(this.ngUnsubscribe))
        .subscribe(() => {
          this.clearHoveredRun();
        });
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (
      changes['data'] ||
      changes['scrollTop'] ||
      changes['viewportHeight'] ||
      changes['catalog']
    ) {
      this.updateVisibleData();
    }
    if (changes['regexFilter']) {
      this.isRegexFilterValid = isValidRegex(this.regexFilter ?? '');
    }
    if (
      changes['data'] ||
      changes['catalog'] ||
      changes['regexFilter'] ||
      changes['showSelectedOnly']
    ) {
      this.updateRunCountLabels();
    }
  }

  /**
   * States how many runs the list holds, which is also how many the header
   * checkbox acts on. In paged mode that is far more than the rows loaded.
   */
  private updateRunCountLabels() {
    const count = this.catalog
      ? Object.values(this.catalog.totals).reduce((sum, n) => sum + n, 0)
      : this.data?.length ?? 0;
    const runs = `${count.toLocaleString()} ${count === 1 ? 'run' : 'runs'}`;
    const matching = this.regexFilter ? 'matching ' : '';
    this.runCountLabel = this.regexFilter
      ? `${count.toLocaleString()} ${count === 1 ? 'match' : 'matches'}`
      : runs;
    this.selectAllLabel = `Toggle all ${count.toLocaleString()} ${matching}${
      count === 1 ? 'run' : 'runs'
    }`;
  }

  ngOnDestroy() {
    this.clearHoveredRun();
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  private clearHoveredRun(): void {
    if (this.hoveredRunId !== null) {
      this.chartSync?.clearHighlightedRunId(this.hoveredRunId);
      this.hoveredRunId = null;
    }
  }

  private reconcileHoveredRun(): void {
    if (this.hoveredRunId === null) {
      return;
    }
    const hoveredRow = this.visibleData.find(
      (row) => row.id === this.hoveredRunId
    );
    if (!hoveredRow || !hoveredRow['selected']) {
      this.clearHoveredRun();
    }
  }

  private updateVisibleData() {
    if (this.catalog) {
      this.updateCatalogWindow();
      return;
    }
    if (!this.data?.length) {
      this.renderedData = null;
      this.renderedStart = -1;
      this.renderedEnd = -1;
      this.visibleData = [];
      this.topSpacerHeightInPx = 0;
      this.bottomSpacerHeightInPx = 0;
      this.reconcileHoveredRun();
      return;
    }

    const viewportRows = this.viewportHeight
      ? Math.ceil(this.viewportHeight / ROW_HEIGHT_IN_PX)
      : INITIAL_RENDERED_ROWS;
    const renderedRows = viewportRows + 2 * OVERSCAN_ROWS;
    const firstVisibleRow = Math.floor(this.scrollTop / ROW_HEIGHT_IN_PX);
    const start = Math.min(
      Math.max(0, this.data.length - renderedRows),
      Math.max(0, firstVisibleRow - OVERSCAN_ROWS)
    );
    const end = Math.min(this.data.length, start + renderedRows);

    if (
      this.renderedData === this.data &&
      this.renderedStart === start &&
      this.renderedEnd === end
    ) {
      return;
    }
    this.renderedData = this.data;
    this.renderedStart = start;
    this.renderedEnd = end;

    this.visibleData = this.data.slice(start, end);
    this.topSpacerHeightInPx = start * ROW_HEIGHT_IN_PX;
    this.bottomSpacerHeightInPx = (this.data.length - end) * ROW_HEIGHT_IN_PX;
    this.reconcileHoveredRun();
  }

  private updateCatalogWindow() {
    const catalog = this.catalog!;
    const total = Object.values(catalog.totals).reduce((sum, n) => sum + n, 0);
    const viewportRows = this.viewportHeight
      ? Math.ceil(this.viewportHeight / ROW_HEIGHT_IN_PX)
      : INITIAL_RENDERED_ROWS;
    const height = Math.min(total * ROW_HEIGHT_IN_PX, MAX_SCROLL_HEIGHT_IN_PX);
    const scrollRange = Math.max(1, height - viewportRows * ROW_HEIGHT_IN_PX);
    const first = Math.floor(
      Math.min(1, this.scrollTop / scrollRange) *
        Math.max(0, total - viewportRows)
    );
    const start = Math.max(0, first - OVERSCAN_ROWS);
    const end = Math.min(total, first + viewportRows + OVERSCAN_ROWS);
    if (
      start < catalog.offset ||
      end > catalog.offset + catalog.runIds.length
    ) {
      const offset =
        Math.floor(start / INITIAL_RENDERED_ROWS) * INITIAL_RENDERED_ROWS;
      const limit = Math.max(
        100,
        Math.ceil((viewportRows + 2 * OVERSCAN_ROWS) / INITIAL_RENDERED_ROWS) *
          INITIAL_RENDERED_ROWS +
          INITIAL_RENDERED_ROWS
      );
      if (
        this.requestedWindow?.offset !== offset ||
        this.requestedWindow?.limit !== limit
      ) {
        this.requestedWindow = {offset, limit};
        this.windowChanged.emit(this.requestedWindow);
      }
    } else {
      this.requestedWindow = null;
    }
    const visibleStart = Math.max(start, catalog.offset);
    const visibleEnd = Math.min(end, catalog.offset + (this.data?.length ?? 0));
    this.visibleData =
      visibleStart < visibleEnd
        ? this.data.slice(
            visibleStart - catalog.offset,
            visibleEnd - catalog.offset
          )
        : [];
    const spacerStart = this.visibleData.length ? visibleStart : start;
    this.topSpacerHeightInPx = Math.max(
      0,
      (first / Math.max(1, total - viewportRows)) * scrollRange -
        (first - spacerStart) * ROW_HEIGHT_IN_PX
    );
    this.bottomSpacerHeightInPx = Math.max(
      0,
      height -
        this.topSpacerHeightInPx -
        this.visibleData.length * ROW_HEIGHT_IN_PX
    );
    this.reconcileHoveredRun();
  }

  selectionClick(event: MouseEvent, runId: string) {
    if (
      event.shiftKey &&
      this.lastClickedRunId !== null &&
      this.lastClickedRunId !== runId &&
      this.data?.length
    ) {
      const anchorIndex = this.data.findIndex(
        (row) => row.id === this.lastClickedRunId
      );
      const targetIndex = this.data.findIndex((row) => row.id === runId);
      if (anchorIndex !== -1 && targetIndex !== -1) {
        event.preventDefault();
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        const targetSelected = this.lastClickedTargetSelected;
        const idsToToggle: string[] = [];
        for (let i = start; i <= end; i++) {
          const row = this.data[i];
          if (Boolean(row['selected']) !== targetSelected) {
            idsToToggle.push(row.id);
          }
        }
        this.lastClickedRunId = runId;
        if (idsToToggle.length > 0) {
          this.onRangeSelectionToggle.emit(idsToToggle);
        }
        return;
      }
    }

    const clickedRow = this.data?.find((row) => row.id === runId);
    this.lastClickedRunId = runId;
    this.lastClickedTargetSelected = !Boolean(clickedRow?.['selected']);
    this.onSelectionToggle.emit(runId);
  }

  selectOnly(runId: string) {
    this.lastClickedRunId = runId;
    this.lastClickedTargetSelected = true;
    this.onOnlyRunSelected.emit(runId);
  }

  toggleBaseline(runId: string) {
    this.onBaselineRunToggled.emit(runId);
  }

  allRowsSelected() {
    return this.data?.every((row) => row['selected']);
  }

  someRowsSelected() {
    return this.data?.some((row) => row['selected']);
  }

  handleSelectAll() {
    this.onAllSelectionToggle.emit(this.data?.map((row) => row.id));
  }

  // `input` rather than a key event: pasting, dropping, cutting from the context
  // menu and input methods all change the text without a key press.
  onFilterInput(event: Event) {
    const input = event.target! as HTMLInputElement;
    this.onRegexFilterChange.emit(input.value);
  }

  sortRunsByDefault() {
    this.sortDataBy.emit({name: 'run', order: SortingOrder.ASCENDING});
  }

  sortRunsByNewest() {
    this.sortDataBy.emit({
      name: RUN_START_TIME_SORT_KEY,
      order: SortingOrder.DESCENDING,
    });
  }

  sortRunsByOldest() {
    this.sortDataBy.emit({
      name: RUN_START_TIME_SORT_KEY,
      order: SortingOrder.ASCENDING,
    });
  }

  isSortingBy(name: string, order: SortingOrder) {
    return this.sortingInfo?.name === name && this.sortingInfo.order === order;
  }

  /**
   * Keep row components stable while their displayed values update. Reusing by
   * run ID avoids serializing every row during each change detection pass and
   * prevents large run tables from rebuilding unchanged controls.
   */
  trackByRuns(index: number, data: TableData) {
    return data.id;
  }
}
