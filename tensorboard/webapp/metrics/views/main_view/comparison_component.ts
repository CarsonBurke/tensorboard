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
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import {Store} from '@ngrx/store';
import {combineLatest, Observable, of, Subject} from 'rxjs';
import {
  auditTime,
  debounceTime,
  distinctUntilChanged,
  finalize,
  map,
  switchMap,
  takeUntil,
} from 'rxjs/operators';
import {State} from '../../../app_state';
import {getRunDisplayNames} from '../../../runs/store/runs_selectors';
import {DataLoadState} from '../../../types/data';
import {nextElementId} from '../../../util/dom';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {cardVisibilityChanged} from '../../actions';
import {
  getCardRunLoadStates,
  getCardTimeSeries,
  getMetricsXAxisType,
  getPinnedCardsWithMetadata,
} from '../../store';
import {CardIdWithMetadata, PluginType, XAxisType} from '../../types';
import {getFilteredRenderableRuns} from './common_selectors';
import {
  ComparisonMode,
  ComparisonQuery,
  ComparisonRow,
  difference,
  exportComparison,
  latestCommonStep,
  orderObservations,
  sampleSeries,
  Series,
  sortComparison,
  unavailable,
} from './comparison';

interface Column {
  tag: string;
  data: Record<string, Series>;
  runIds: Set<string>;
  states: Record<string, DataLoadState>;
}

interface RunSeries {
  id: string;
  name: string;
  color: string;
  series: Series[];
}

@Component({
  standalone: false,
  selector: 'metrics-comparison',
  templateUrl: 'comparison_component.ng.html',
  styleUrls: ['comparison_component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComparisonComponent implements OnInit, OnDestroy {
  constructor(
    private readonly store: Store<State>,
    private readonly sync: ChartSyncService,
    private readonly changeDetector: ChangeDetectorRef
  ) {}

  private readonly destroyed = new Subject<void>();
  private readonly ordered = new WeakMap<Series, Series>();
  private runs: RunSeries[] = [];
  private commonStep: number | null = null;
  private cursor: number | null = null;
  private frozen: number | null = null;
  private axis = XAxisType.STEP;
  private start = 0;
  private end = 0;
  private initialized = false;

  readonly pageSize = 40;
  page = 0;
  sortIndex = -1;
  sortKey: 'value' | 'delta' = 'value';
  ascending = true;
  columns: Column[] = [];
  rows: ComparisonRow[] = [];
  visible: ComparisonRow[] = [];
  baseline: string | null = null;
  mode: ComparisonMode = 'common';
  query: ComparisonQuery = {mode: 'common', step: null, end: 0};
  loading = false;
  ready = false;

  ngOnInit() {
    const columns$ = this.store.select(getPinnedCardsWithMetadata).pipe(
      map((pins) => pins.filter((pin) => pin.plugin === PluginType.SCALARS)),
      distinctUntilChanged(
        (a, b) =>
          a.length === b.length &&
          a.every(
            (pin, i) => pin.cardId === b[i].cardId && pin.tag === b[i].tag
          )
      ),
      switchMap((pins) => this.observeColumns(pins))
    );
    combineLatest([
      columns$,
      this.store.select(getFilteredRenderableRuns),
      this.store.select(getRunDisplayNames),
    ])
      .pipe(debounceTime(0), takeUntil(this.destroyed))
      .subscribe(([columns, items, names]) => {
        const sortTag = this.columns[this.sortIndex]?.tag;
        this.columns = columns;
        this.sortIndex = columns.findIndex((c) => c.tag === sortTag);
        this.runs = items
          .filter((item) => item.selected)
          .map(({run, runColor}) => ({
            id: run.id,
            name: names.get(run.id) ?? run.name,
            color: runColor,
            series: columns.map((c) => this.prepare(c.data[run.id] ?? [])),
          }));
        const all = this.runs.flatMap((run) => run.series);
        this.commonStep = latestCommonStep(all);
        if (!this.initialized && all.some((s) => s.length)) {
          this.initialized = true;
          this.end =
            this.commonStep ??
            all.reduce(
              (max, s) => Math.max(max, s[s.length - 1]?.step ?? -Infinity),
              -Infinity
            );
          this.start = this.frozen ?? this.cursor ?? this.end;
        }
        this.ready = true;
        this.update();
      });

    this.store
      .select(getMetricsXAxisType)
      .pipe(takeUntil(this.destroyed))
      .subscribe((axis) => {
        this.axis = axis;
        if (axis !== XAxisType.STEP) {
          this.cursor = null;
          if (this.mode === 'cursor') this.setMode('common');
        }
        this.changeDetector.markForCheck();
      });
    this.sync.baselineRunId$.pipe(takeUntil(this.destroyed)).subscribe((id) => {
      this.baseline = id;
      this.update();
    });
    this.sync.frozenStep$.pipe(takeUntil(this.destroyed)).subscribe((step) => {
      this.frozen = step;
      if (step !== null) {
        this.start = step;
        this.mode = 'step';
        this.update();
      }
    });
    if (this.frozen === null && this.canFollow && this.sync.hoverState$.value) {
      this.cursor = Math.round(this.sync.hoverState$.value.x);
      this.mode = 'cursor';
    }
    this.sync.hoverState$
      .pipe(auditTime(80), takeUntil(this.destroyed))
      .subscribe((hover) => {
        if (!this.canFollow || !hover) return;
        const step = Math.round(hover.x);
        if (this.cursor === step) return;
        this.cursor = step;
        if (this.mode === 'cursor') this.update();
      });
  }

  get canFollow() {
    return this.axis === XAxisType.STEP;
  }

  // A comparison is another view of the pinned cards, including those outside
  // the chart viewport. Use the same load, cache and release path as a chart.
  private observeColumns(
    pins: readonly CardIdWithMetadata[]
  ): Observable<Column[]> {
    if (!pins.length) return of([]);
    const cards = pins.map(({cardId}) => ({
      cardId,
      elementId: nextElementId(),
    }));
    this.store.dispatch(
      cardVisibilityChanged({enteredCards: cards, exitedCards: []})
    );
    return combineLatest(
      pins.map(({cardId, tag}) =>
        combineLatest([
          this.store.select(getCardTimeSeries, cardId),
          this.store.select(getCardRunLoadStates(cardId)),
        ]).pipe(
          map(([series, {tagRunIds, runToLoadState}]) => ({
            tag,
            data: (series ?? {}) as Record<string, Series>,
            runIds: new Set(tagRunIds),
            states: runToLoadState,
          }))
        )
      )
    ).pipe(
      finalize(() =>
        this.store.dispatch(
          cardVisibilityChanged({enteredCards: [], exitedCards: cards})
        )
      )
    );
  }

  private prepare(series: Series) {
    const cached = this.ordered.get(series);
    if (cached) return cached;
    const ordered = orderObservations(series);
    this.ordered.set(series, ordered);
    return ordered;
  }

  setMode(mode: ComparisonMode) {
    if (mode === 'step' && this.mode === 'cursor' && this.query.step !== null) {
      this.start = this.query.step;
    }
    if (mode === 'mean' && this.mode !== 'mean') {
      const all = this.runs
        .flatMap((run) => run.series)
        .filter((s) => s.length);
      if (all.length) {
        this.start = all.reduce(
          (max, s) => Math.max(max, s[0].step),
          -Infinity
        );
        this.end = all.reduce(
          (min, s) => Math.min(min, s[s.length - 1].step),
          Infinity
        );
      }
    }
    this.mode = mode;
    this.update();
  }

  setStep(input: HTMLInputElement, end = false) {
    if (Number.isFinite(input.valueAsNumber)) {
      if (end) this.end = Math.round(input.valueAsNumber);
      else this.start = Math.round(input.valueAsNumber);
      this.update();
    }
    input.value = String(end ? this.end : this.start);
  }

  private update() {
    const mode = this.mode;
    const step =
      mode === 'common'
        ? this.commonStep
        : mode === 'cursor'
        ? this.cursor ?? this.commonStep
        : mode === 'mean' || mode === 'step'
        ? this.start
        : null;
    this.query = {mode, step, end: this.end};
    this.loading = false;
    const samples = this.runs.map((run) =>
      run.series.map((series, i) => {
        const column = this.columns[i];
        const state = column.states[run.id];
        if (state === DataLoadState.FAILED) return unavailable('Load failed');
        if (
          state === DataLoadState.LOADING ||
          (!series.length &&
            state !== DataLoadState.LOADED &&
            column.runIds.has(run.id))
        ) {
          this.loading = true;
          return unavailable('Loading…');
        }
        return sampleSeries(series, this.query);
      })
    );
    const reference =
      samples[this.runs.findIndex((run) => run.id === this.baseline)];
    this.rows = this.runs.map(({id, name, color}, i) => ({
      id,
      name,
      color,
      baseline: id === this.baseline,
      cells: samples[i].map((sample, j) => ({
        ...sample,
        delta: id === this.baseline ? null : difference(sample, reference?.[j]),
      })),
    }));
    const focused = this.sync.getFocusedRunId();
    if (focused !== null && !this.rows.some((r) => r.id === focused)) {
      this.sync.setFocusedRunId(null);
    }
    this.sortRows();
    this.changeDetector.markForCheck();
  }

  setBaseline(id: string) {
    this.sync.baselineRunId$.next(this.baseline === id ? null : id);
    this.showPage(0);
  }

  highlight(id: string) {
    this.sync.setFocusedRunId(this.isHighlighted(id) ? null : id);
  }

  isHighlighted(id: string) {
    return this.sync.getFocusedRunId() === id;
  }

  sort(index: number, key: 'value' | 'delta') {
    this.ascending =
      this.sortIndex !== index || this.sortKey !== key || !this.ascending;
    this.sortIndex = index;
    this.sortKey = key;
    this.page = 0;
    this.sortRows();
  }

  private sortRows() {
    if (this.sortKey === 'delta' && !this.rows.some((row) => row.baseline)) {
      this.sortIndex = -1;
    }
    if (this.sortIndex >= 0) {
      sortComparison(this.rows, this.sortIndex, this.sortKey, this.ascending);
    } else {
      this.rows.sort((a, b) => Number(b.baseline) - Number(a.baseline));
    }
    this.showPage(this.page);
  }

  showPage(page: number) {
    this.page = Math.max(
      0,
      Math.min(page, Math.ceil(this.rows.length / this.pageSize) - 1)
    );
    const start = this.page * this.pageSize;
    this.visible = this.rows.slice(start, start + this.pageSize);
  }

  byId(_: number, row: ComparisonRow) {
    return row.id;
  }
  byIndex(index: number) {
    return index;
  }

  format(value: number | null): string {
    return value === null ? '—' : Number(value.toPrecision(5)).toString();
  }

  download(format: 'csv' | 'md') {
    const content = exportComparison(
      this.rows,
      this.columns.map((c) => c.tag),
      this.query,
      format
    );
    const blob = new Blob([content], {
      type:
        format === 'csv'
          ? 'text/csv;charset=utf-8'
          : 'text/markdown;charset=utf-8',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'comparison.' + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  ngOnDestroy() {
    this.sync.setFocusedRunId(null);
    this.destroyed.next();
    this.destroyed.complete();
  }
}
