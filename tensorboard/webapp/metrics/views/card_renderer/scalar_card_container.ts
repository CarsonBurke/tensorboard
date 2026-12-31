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
import {ComponentType} from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
} from '@angular/core';
import {Store} from '@ngrx/store';
import {combineLatest, Observable, of, Subject} from 'rxjs';
import {
  combineLatestWith,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
  takeUntil,
  withLatestFrom,
} from 'rxjs/operators';
import {State} from '../../../app_state';
import {sideBarToggled} from '../../../core/actions';
import {ExperimentAlias} from '../../../experiments/types';
import {
  actions as hparamsActions,
  selectors as hparamsSelectors,
} from '../../../hparams';
import {
  getForceSvgFeatureFlag,
  getIsScalarColumnContextMenusEnabled,
  getIsScalarColumnCustomizationEnabled,
} from '../../../feature_flag/store/feature_flag_selectors';
import {
  getCardPinnedState,
  getCardStateMap,
  getDarkModeEnabled,
  getExperimentIdForRunId,
  getExperimentIdToExperimentAliasMap,
  getMetricsCardDataMinMax,
  getMetricsCardTimeSelection,
  getMetricsCardUserViewBox,
  getMetricsLinkedTimeEnabled,
  getMetricsLinkedTimeSelection,
  getMetricsCardRangeSelectionEnabled,
  getRun,
  getRunCatalog,
  getRunColorMap,
  getSelectedRunOrderMap,
  getSideBarWidthInPercent,
  getCurrentRouteRunSelection,
  getGroupedHeadersForCard,
  getMultiRunCardLoadState,
  getRunToHparamMap,
} from '../../../selectors';
import {DataLoadState} from '../../../types/data';
import {
  TimeSelection,
  TimeSelectionToggleAffordance,
  TimeSelectionWithAffordance,
} from '../../../widgets/card_fob/card_fob_types';
import {classicSmoothing} from '../../../widgets/line_chart_v2/data_transformer';
import {Extent} from '../../../widgets/line_chart_v2/lib/public_types';
import {ScaleType} from '../../../widgets/line_chart_v2/types';
import {
  cardViewBoxChanged,
  metricsCardFullSizeToggled,
  metricsCardStateUpdated,
  sortingDataTable,
  stepSelectorToggled,
  timeSelectionChanged,
  metricsSlideoutMenuOpened,
  dataTableColumnOrderChanged,
  dataTableColumnToggled,
} from '../../actions';
import {PluginType} from '../../data_source';
import {
  CardState,
  getCardMetadata,
  getCardTimeSeries,
  getMetricsBaselineRunId,
  getMetricsCardMinMax,
  getMetricsDeltaMode,
  getMetricsIgnoreOutliers,
  getMetricsIsTooltipRowsLimitEnabled,
  getMetricsScalarPartitionNonMonotonicX,
  getMetricsScalarSmoothing,
  getMetricsStepRange,
  getMetricsTooltipRowsLimit,
  getMetricsTooltipSort,
  getMetricsXAxisType,
  RunToSeries,
} from '../../store';
import {
  CardId,
  CardMetadata,
  DeltaMode,
  HeaderEditInfo,
  HeaderToggleInfo,
  StepRange,
  XAxisType,
} from '../../types';
import {runsRankedByMetric} from '../../../runs/actions';
import {RunToHparamMap} from '../../../runs/types';
import {
  getFilteredRenderableRunsIds,
  getCurrentColumnFilters,
  getSelectableColumns,
} from '../main_view/common_selectors';
import {getDistinguishingNames} from '../../../util/run_names';
import {CardRenderer} from '../metrics_view_types';
import {getTagDisplayName} from '../utils';
import {DataDownloadDialogContainer} from './data_download_dialog_container';
import {
  MinMaxStep,
  PartitionedSeries,
  ScalarCardDataSeries,
  ScalarCardSeriesMetadataMap,
  SeriesType,
} from './scalar_card_types';
import {
  ColumnHeader,
  DataTableMode,
  SortingInfo,
  FilterAddedEvent,
  AddColumnEvent,
} from '../../../widgets/data_table/types';
import {
  applyBaselineDelta,
  maybeClipTimeSelectionView,
  transformScalarSeries,
  TimeSelectionView,
  ViewBoxCoalescer,
} from './utils';

type ScalarCardMetadata = CardMetadata & {
  plugin: PluginType.SCALARS;
};

// Every card subscribes to the whole card state map, whose identity changes
// on each view box change of any single card. A shared value for "no state"
// keeps the emission distinct-checkable, so panning one chart does not mark
// every other card dirty.
const EMPTY_CARD_STATE: Partial<CardState> = {};
const EMPTY_SCALAR_SERIES: RunToSeries<PluginType.SCALARS> = {};

function areSeriesEqual(
  listA: PartitionedSeries[],
  listB: PartitionedSeries[]
): boolean {
  return (
    listA.length === listB.length &&
    listA.every(
      (series, index) =>
        series.seriesId === listB[index].seriesId &&
        series.points === listB[index].points
    )
  );
}

@Component({
  standalone: false,
  selector: 'scalar-card',
  template: `
    <scalar-card-component
      [cardId]="cardId"
      [chartMetadataMap]="chartMetadataMap$ | async"
      [DataDownloadComponent]="DataDownloadComponent"
      [dataSeries]="dataSeries$ | async"
      [ignoreOutliers]="ignoreOutliers$ | async"
      [isTooltipRowsLimitEnabled]="isTooltipRowsLimitEnabled$ | async"
      [tooltipRowsLimit]="tooltipRowsLimit$ | async"
      [isPinned]="isPinned$ | async"
      [loadState]="loadState$ | async"
      [showFullWidth]="showFullWidth$ | async"
      [smoothingEnabled]="smoothingEnabled$ | async"
      [tag]="tag$ | async"
      [title]="title$ | async"
      [cardState]="cardState$ | async"
      [tooltipSort]="tooltipSort$ | async"
      [xAxisType]="xAxisType$ | async"
      [xScaleType]="xScaleType$ | async"
      [useDarkMode]="useDarkMode$ | async"
      [linkedTimeEnabled]="(linkedTimeEnabled$ | async) ?? false"
      [linkedTimeSelection]="linkedTimeSelection$ | async"
      [stepOrLinkedTimeSelection]="stepOrLinkedTimeSelection$ | async"
      [forceSvg]="forceSvg$ | async"
      [columnCustomizationEnabled]="columnCustomizationEnabled$ | async"
      [columnContextMenusEnabled]="columnContextMenusEnabled$ | async"
      [minMaxStep]="minMaxSteps$ | async"
      [stepRange]="stepRange$ | async"
      [deltaMode]="(deltaMode$ | async) ?? DeltaMode.ABSOLUTE"
      [deltaStatus]="(deltaStatus$ | async) ?? 'off'"
      [userViewBox]="userViewBox$ | async"
      [columnHeaders]="columnHeaders$ | async"
      [rangeEnabled]="rangeEnabled$ | async"
      [columnFilters]="columnFilters$ | async"
      [runToHparamMap]="runToHparamMap$ | async"
      [selectableColumns]="selectableColumns$ | async"
      [numColumnsLoaded]="numColumnsLoaded$ | async"
      [numColumnsToLoad]="numColumnsToLoad$ | async"
      [canRankRuns]="(canRankRuns$ | async) ?? false"
      (onRunsRanked)="onRunsRanked()"
      (onFullSizeToggle)="onFullSizeToggle()"
      (onPinClicked)="pinStateChanged.emit($event)"
      (onTimeSelectionChanged)="onTimeSelectionChanged($event)"
      (onStepSelectorToggled)="onStepSelectorToggled($event)"
      (onDataTableSorting)="onDataTableSorting($event)"
      (onLineChartZoom)="onLineChartZoom($event)"
      (editColumnHeaders)="editColumnHeaders($event)"
      (onCardStateChanged)="onCardStateChanged($event)"
      (openTableEditMenuToMode)="openTableEditMenuToMode($event)"
      (addColumn)="onAddColumn($event)"
      (removeColumn)="onRemoveColumn($event)"
      (addFilter)="addHparamFilter($event)"
      (loadAllColumns)="loadAllColumns()"
    ></scalar-card-component>
  `,
  styles: [
    `
      :host {
        display: block;
        height: 100%;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScalarCardContainer implements CardRenderer, OnInit, OnDestroy {
  constructor(private readonly store: Store<State>) {
    this.columnFilters$ = this.store.select(getCurrentColumnFilters);
    this.numColumnsLoaded$ = this.store.select(
      hparamsSelectors.getNumDashboardHparamsLoaded
    );
    this.numColumnsToLoad$ = this.store.select(
      hparamsSelectors.getNumDashboardHparamsToLoad
    );
    this.useDarkMode$ = this.store.select(getDarkModeEnabled);
    this.ignoreOutliers$ = this.store.select(getMetricsIgnoreOutliers);
    this.isTooltipRowsLimitEnabled$ = this.store.select(
      getMetricsIsTooltipRowsLimitEnabled
    );
    this.tooltipRowsLimit$ = this.store.select(getMetricsTooltipRowsLimit);
    this.tooltipSort$ = this.store.select(getMetricsTooltipSort);
    this.linkedTimeEnabled$ = this.store.select(getMetricsLinkedTimeEnabled);
    this.xAxisType$ = this.store.select(getMetricsXAxisType);
    this.deltaMode$ = this.store.select(getMetricsDeltaMode);
    this.stepRange$ = combineLatest([
      this.store.select(getMetricsStepRange),
      this.store.select(getMetricsXAxisType),
    ]).pipe(
      map(([stepRange, xAxisType]) =>
        xAxisType === XAxisType.STEP ? stepRange : null
      )
    );
    // Only a server that pages runs can order all of them by a metric.
    this.canRankRuns$ = this.store.select(getRunCatalog).pipe(map(Boolean));
    this.forceSvg$ = this.store.select(getForceSvgFeatureFlag);
    this.columnCustomizationEnabled$ = this.store.select(
      getIsScalarColumnCustomizationEnabled
    );
    this.columnContextMenusEnabled$ = this.store.select(
      getIsScalarColumnContextMenusEnabled
    );
    this.xScaleType$ = this.store.select(getMetricsXAxisType).pipe(
      map((xAxisType) => {
        switch (xAxisType) {
          case XAxisType.STEP:
          case XAxisType.RELATIVE:
            return ScaleType.LINEAR;
          case XAxisType.WALL_TIME:
            return ScaleType.TIME;
          default:
            const neverType = xAxisType as never;
            throw new Error(`Invalid xAxisType for line chart. ${neverType}`);
        }
      })
    );
    this.scalarSmoothing$ = this.store.select(getMetricsScalarSmoothing);
    this.smoothingEnabled$ = this.store
      .select(getMetricsScalarSmoothing)
      .pipe(map((smoothing) => smoothing > 0));
    this.showFullWidth$ = this.store.select(getCardStateMap).pipe(
      map((map) => map[this.cardId]?.fullWidth),
      distinctUntilChanged()
    );
    this.viewBoxCoalescer = new ViewBoxCoalescer((userViewBox) => {
      this.store.dispatch(
        cardViewBoxChanged({userViewBox, cardId: this.cardId})
      );
    });
  }

  // Angular Component constructor for DataDownload dialog. It is customizable for
  // testability, without mocking out data for the component's internals, but defaults to
  // the DataDownloadDialogContainer.
  @Input() DataDownloadComponent: ComponentType<any> =
    DataDownloadDialogContainer;
  @Input() cardId!: CardId;
  @Input() groupName!: string | null;
  @Output() pinStateChanged = new EventEmitter<boolean>();

  loadState$?: Observable<DataLoadState>;
  title$?: Observable<string>;
  tag$?: Observable<string>;
  isPinned$?: Observable<boolean>;
  dataSeries$?: Observable<ScalarCardDataSeries[]>;
  chartMetadataMap$?: Observable<ScalarCardSeriesMetadataMap>;
  readonly linkedTimeEnabled$: Observable<boolean>;
  linkedTimeSelection$?: Observable<TimeSelectionView | null>;
  columnHeaders$?: Observable<ColumnHeader[]>;
  minMaxSteps$?: Observable<MinMaxStep | undefined>;
  userViewBox$?: Observable<Extent | null>;
  stepOrLinkedTimeSelection$?: Observable<TimeSelection | undefined>;
  cardState$?: Observable<Partial<CardState>>;
  rangeEnabled$?: Observable<boolean>;
  hparamsEnabled$?: Observable<boolean>;
  columnFilters$;
  runToHparamMap$?: Observable<RunToHparamMap>;
  selectableColumns$?: Observable<ColumnHeader[]>;
  numColumnsLoaded$;
  numColumnsToLoad$;

  readonly useDarkMode$;
  readonly ignoreOutliers$;
  readonly isTooltipRowsLimitEnabled$;
  readonly tooltipRowsLimit$;
  readonly tooltipSort$;
  readonly DeltaMode = DeltaMode;
  readonly xAxisType$;
  readonly deltaMode$: Observable<DeltaMode>;
  deltaStatus$?: Observable<'off' | 'active' | 'missing'>;
  readonly stepRange$: Observable<StepRange | null>;
  readonly forceSvg$;
  readonly columnCustomizationEnabled$;
  readonly columnContextMenusEnabled$;
  readonly xScaleType$;

  readonly scalarSmoothing$;
  readonly smoothingEnabled$;

  readonly showFullWidth$;

  readonly canRankRuns$;

  private readonly ngUnsubscribe = new Subject<void>();
  private readonly viewBoxCoalescer;

  private isScalarCardMetadata(
    cardMetadata: CardMetadata
  ): cardMetadata is ScalarCardMetadata {
    const {plugin} = cardMetadata;
    return plugin === PluginType.SCALARS;
  }

  onRunsRanked() {
    this.store
      .select(getCardMetadata, this.cardId)
      .pipe(
        take(1),
        withLatestFrom(this.store.select(getSideBarWidthInPercent))
      )
      .subscribe(([metadata, sideBarWidth]) => {
        if (!metadata) return;
        const {tag} = metadata;
        if (sideBarWidth === 0) {
          // The ranked runs would be out of sight.
          this.store.dispatch(sideBarToggled());
        }
        this.store.dispatch(runsRankedByMetric({tag}));
      });
  }

  onFullSizeToggle() {
    this.store.dispatch(metricsCardFullSizeToggled({cardId: this.cardId}));
  }

  /**
   * Build observables once cardId is defined (after onInit).
   */
  ngOnInit() {
    const selectCardMetadata$ = this.store.select(getCardMetadata, this.cardId);
    const cardMetadata$ = selectCardMetadata$.pipe(
      filter((cardMetadata) => {
        return !!cardMetadata && this.isScalarCardMetadata(cardMetadata);
      }),
      map((cardMetadata) => {
        return cardMetadata as ScalarCardMetadata;
      })
    );

    const runsToScalarSeries$ = this.store
      .select(getCardTimeSeries, this.cardId)
      .pipe(
        takeUntil(this.ngUnsubscribe),
        map(
          (runToSeries) =>
            (runToSeries as RunToSeries<PluginType.SCALARS> | null) ??
            EMPTY_SCALAR_SERIES
        ),
        shareReplay(1)
      );

    function getSmoothedSeriesId(seriesId: string): string {
      return JSON.stringify(['smoothed', seriesId]);
    }

    const partitionedSeries$ = combineLatest([
      runsToScalarSeries$,
      this.store.select(getMetricsXAxisType),
      this.store.select(getMetricsScalarPartitionNonMonotonicX),
    ]).pipe(
      map(([runToSeries, axis, partition]) =>
        // Keep a deterministic fallback for runs not yet in selection state.
        // Selected runs are ordered after smoothing, independently of fetching.
        Object.keys(runToSeries)
          .sort()
          .flatMap((runId) =>
            transformScalarSeries(runId, runToSeries[runId], axis, partition)
          )
      ),
      distinctUntilChanged(areSeriesEqual),
      takeUntil(this.ngUnsubscribe),
      shareReplay(1)
    );

    this.userViewBox$ = this.store.select(
      getMetricsCardUserViewBox,
      this.cardId
    );
    // The store stays the single source of truth for the rendered view box;
    // the coalescer only needs it to recognize a pan that changed nothing.
    this.userViewBox$
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe((userViewBox) => {
        this.viewBoxCoalescer.setStoreViewBox(userViewBox);
      });

    this.minMaxSteps$ = combineLatest([
      this.store.select(getMetricsCardMinMax(this.cardId)),
      this.store.select(getMetricsCardDataMinMax, this.cardId),
    ]).pipe(
      map(([minMax, dataMinMax]) => {
        if (!minMax || !dataMinMax) {
          return;
        }
        return {
          minStep: Math.max(minMax?.minStep!, dataMinMax?.minStep!),
          maxStep: Math.min(minMax?.maxStep!, dataMinMax?.maxStep!),
        };
      })
    );

    const deltaResult$ = combineLatest([
      partitionedSeries$,
      this.store.select(getMetricsBaselineRunId),
      this.store.select(getMetricsDeltaMode),
    ]).pipe(
      map(([series, baselineRunId, deltaMode]) => {
        if (!baselineRunId) {
          return {series, status: 'off' as const};
        }
        const {series: transformed, hasBaseline} = applyBaselineDelta(
          series,
          baselineRunId,
          deltaMode
        );
        return {
          series: transformed,
          status: hasBaseline ? ('active' as const) : ('missing' as const),
        };
      }),
      takeUntil(this.ngUnsubscribe),
      shareReplay(1)
    );

    this.deltaStatus$ = deltaResult$.pipe(
      map(({status}) => status),
      distinctUntilChanged()
    );

    const effectiveSeries$ = deltaResult$.pipe(
      map(({series}) => series),
      distinctUntilChanged(areSeriesEqual)
    );

    this.dataSeries$ = effectiveSeries$.pipe(
      // Smooth
      combineLatestWith(this.store.select(getMetricsScalarSmoothing)),
      switchMap<
        [PartitionedSeries[], number],
        Observable<ScalarCardDataSeries[]>
      >(([runsData, smoothing]) => {
        const cleanedRunsData = runsData.map(({seriesId, points}) => ({
          id: seriesId,
          points,
        }));
        const data$ =
          smoothing <= 0
            ? of(cleanedRunsData)
            : new Observable<ScalarCardDataSeries[]>((subscriber) => {
                const controller = new AbortController();
                classicSmoothing(
                  cleanedRunsData,
                  smoothing,
                  controller.signal
                ).then(
                  (smoothed) => {
                    subscriber.next([
                      ...cleanedRunsData,
                      ...smoothed.map((series) => ({
                        id: getSmoothedSeriesId(series.id),
                        points: series.points,
                      })),
                    ]);
                    subscriber.complete();
                  },
                  (error) => {
                    if (!controller.signal.aborted) subscriber.error(error);
                  }
                );
                return () => controller.abort();
              });
        // Selection changes only reorder existing lines; do not restart the
        // smoothing work. The shared map preserves the full selection history
        // even when this card is destroyed and recreated by virtualization.
        return data$.pipe(
          combineLatestWith(this.store.select(getSelectedRunOrderMap)),
          map(([series, runOrder]) => {
            const ordered = [...runsData].sort(
              (a, b) =>
                (runOrder.get(a.runId) ?? -1) - (runOrder.get(b.runId) ?? -1)
            );
            // Keep faint originals below smoothed lines, with both layers
            // following oldest-to-newest selection order.
            const seriesOrder = new Map(
              [
                ...ordered.map(({seriesId}) => seriesId),
                ...ordered.map(({seriesId}) => getSmoothedSeriesId(seriesId)),
              ].map((id, index) => [id, index])
            );
            return [...series].sort(
              (a, b) => seriesOrder.get(a.id)! - seriesOrder.get(b.id)!
            );
          }),
          distinctUntilChanged(
            (a, b) =>
              a.length === b.length &&
              a.every((series, index) => series === b[index])
          )
        );
      }),
      takeUntil(this.ngUnsubscribe),
      startWith([] as ScalarCardDataSeries[])
    );

    this.linkedTimeSelection$ = combineLatest([
      this.minMaxSteps$,
      this.store.select(getMetricsLinkedTimeEnabled),
      this.store.select(getMetricsLinkedTimeSelection),
      this.store.select(getMetricsXAxisType),
    ]).pipe(
      map(([minMax, linkedTimeEnabled, timeSelection, xAxisType]) => {
        if (
          !minMax ||
          !linkedTimeEnabled ||
          xAxisType !== XAxisType.STEP ||
          !timeSelection
        ) {
          return null;
        }

        return maybeClipTimeSelectionView(
          timeSelection,
          minMax.minStep,
          minMax.maxStep
        );
      })
    );

    this.stepOrLinkedTimeSelection$ = this.store
      .select(getMetricsCardTimeSelection, this.cardId)
      .pipe(
        distinctUntilChanged(
          (a, b) =>
            a === b ||
            (Boolean(a) &&
              Boolean(b) &&
              a!.start.step === b!.start.step &&
              a!.end?.step === b!.end?.step)
        )
      );

    this.columnHeaders$ = this.store.select(
      getGroupedHeadersForCard(this.cardId)
    );

    this.chartMetadataMap$ = partitionedSeries$.pipe(
      switchMap<
        PartitionedSeries[],
        Observable<
          Array<
            PartitionedSeries & {
              displayName: string;
              alias: ExperimentAlias | null;
            }
          >
        >
      >((partitioned) => {
        if (!partitioned.length) return of([]);
        return combineLatest(
          partitioned.map((series) => {
            return this.getRunDisplayNameAndAlias(series.runId).pipe(
              map((displayNameAndAlias) => {
                return {...series, ...displayNameAndAlias};
              })
            );
          })
        );
      }),
      combineLatestWith(
        this.store.select(getCurrentRouteRunSelection),
        this.store.select(getFilteredRenderableRunsIds),
        this.store.select(getRunColorMap),
        this.store.select(getMetricsScalarSmoothing)
      ),
      // When the `fetchRunsSucceeded` action fires, the run selection
      // map and the metadata change. To prevent quick fire of changes,
      // debounce by a microtask to emit only single change for the runs
      // store change.
      debounceTime(0),
      map(
        ([
          namedPartitionedSeries,
          runSelectionMap,
          renderableRuns,
          colorMap,
          smoothing,
        ]) => {
          const metadataMap: ScalarCardSeriesMetadataMap = {};
          const shouldSmooth = smoothing > 0;
          const isVisible = (runId: string) =>
            Boolean(runSelectionMap?.get(runId) && renderableRuns.has(runId));
          const shortNames = getDistinguishingNames(
            namedPartitionedSeries
              .filter(({runId}) => isVisible(runId))
              .map(({displayName}) => displayName)
          );

          for (const partitioned of namedPartitionedSeries) {
            const {
              seriesId,
              runId,
              displayName,
              alias,
              partitionIndex,
              partitionSize,
            } = partitioned;

            const shortName = shortNames.get(displayName) ?? displayName;
            metadataMap[seriesId] = {
              type: SeriesType.ORIGINAL,
              id: seriesId,
              alias,
              displayName:
                partitionSize > 1
                  ? `${shortName}: ${partitionIndex}`
                  : shortName,
              visible: isVisible(runId),
              color: colorMap[runId] ?? '#fff',
              aux: false,
              opacity: 1,
            };
          }

          if (!shouldSmooth) {
            return metadataMap;
          }

          for (const [id, metadata] of Object.entries(metadataMap)) {
            const smoothedSeriesId = getSmoothedSeriesId(id);
            metadataMap[smoothedSeriesId] = {
              ...metadata,
              id: smoothedSeriesId,
              type: SeriesType.DERIVED,
              aux: false,
              originalSeriesId: id,
            };

            metadata.aux = true;
            metadata.opacity = 0.25;
          }

          return metadataMap;
        }
      ),
      startWith({} as ScalarCardSeriesMetadataMap)
    );

    this.loadState$ = this.store.select(getMultiRunCardLoadState(this.cardId));

    this.tag$ = cardMetadata$.pipe(
      map((cardMetadata) => {
        return cardMetadata.tag;
      })
    );

    this.cardState$ = this.store.select(getCardStateMap).pipe(
      map((cardStateMap) => cardStateMap[this.cardId] ?? EMPTY_CARD_STATE),
      distinctUntilChanged()
    );

    this.title$ = this.tag$.pipe(
      map((tag) => {
        return getTagDisplayName(tag, this.groupName);
      })
    );

    this.isPinned$ = this.store.select(getCardPinnedState, this.cardId);

    this.rangeEnabled$ = this.store.select(
      getMetricsCardRangeSelectionEnabled(this.cardId)
    );

    this.runToHparamMap$ = this.store.select(getRunToHparamMap);

    this.selectableColumns$ = this.store.select(getSelectableColumns);
  }

  ngOnDestroy() {
    // Flushes an extent still waiting for its frame so a card torn down
    // mid-gesture still records where the user left it.
    this.viewBoxCoalescer.dispose();
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  private getRunDisplayNameAndAlias(
    runId: string
  ): Observable<{displayName: string; alias: ExperimentAlias | null}> {
    return combineLatest([
      this.store.select(getExperimentIdForRunId, {runId}),
      this.store.select(getExperimentIdToExperimentAliasMap),
      this.store.select(getRun, {runId}),
    ]).pipe(
      map(([experimentId, idToAlias, run]) => {
        const alias =
          experimentId !== null ? idToAlias[experimentId] ?? null : null;
        return {
          displayName: !run && !alias ? runId : run?.name ?? '...',
          alias: alias,
        };
      })
    );
  }

  onDataTableSorting(sortingInfo: SortingInfo) {
    this.store.dispatch(sortingDataTable(sortingInfo));
  }

  onCardStateChanged(newSettings: Partial<CardState>) {
    this.store.dispatch(
      metricsCardStateUpdated({
        cardId: this.cardId,
        settings: newSettings,
      })
    );
  }

  onTimeSelectionChanged(
    newTimeSelectionWithAffordance: TimeSelectionWithAffordance
  ) {
    this.store.dispatch(
      timeSelectionChanged({
        ...newTimeSelectionWithAffordance,
        cardId: this.cardId,
      })
    );
  }

  onStepSelectorToggled(affordance: TimeSelectionToggleAffordance) {
    this.store.dispatch(stepSelectorToggled({affordance, cardId: this.cardId}));
  }

  onLineChartZoom(lineChartViewBox: Extent | null) {
    this.viewBoxCoalescer.push(lineChartViewBox);
  }

  editColumnHeaders({
    source,
    destination,
    side,
    dataTableMode,
  }: HeaderEditInfo) {
    if (source.type === 'HPARAM') {
      this.store.dispatch(
        hparamsActions.dashboardHparamColumnOrderChanged({
          source,
          destination,
          side,
        })
      );
    } else {
      this.store.dispatch(
        dataTableColumnOrderChanged({source, destination, side, dataTableMode})
      );
    }
  }

  openTableEditMenuToMode(tableMode: DataTableMode) {
    this.store.dispatch(metricsSlideoutMenuOpened({mode: tableMode}));
  }

  onAddColumn(addColumnEvent: AddColumnEvent) {
    this.store.dispatch(
      hparamsActions.dashboardHparamColumnAdded(addColumnEvent)
    );
  }

  onRemoveColumn({header, dataTableMode}: HeaderToggleInfo) {
    if (header.type === 'HPARAM') {
      this.store.dispatch(
        hparamsActions.dashboardHparamColumnRemoved({column: header})
      );
    } else {
      this.store.dispatch(
        dataTableColumnToggled({header, cardId: this.cardId, dataTableMode})
      );
    }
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
