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
  EventEmitter,
  Input,
  Output,
  TemplateRef,
} from '@angular/core';
import {
  MatDialog,
  MatDialogRef,
  MatDialogState,
} from '@angular/material/dialog';
import {Store} from '@ngrx/store';
import {take} from 'rxjs/operators';
import {State} from '../../../app_state';
import {
  runGroupByChanged,
  runSelectionReplaced,
  runSelectorRegexFilterChanged,
} from '../../../runs/actions';
import * as selectors from '../../../selectors';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import * as actions from '../../actions';
import {ScalarInspection} from '../card_renderer/scalar_inspection';
import {SeedSettingsService} from '../card_renderer/seed_settings';
import {getFilteredRenderableRunsIds} from './common_selectors';
import {
  MAX_WORKSPACE_BYTES,
  parseWorkspace,
  readWorkspaces,
  Workspace,
  workspaceKey,
} from './workspace';

@Component({
  standalone: false,
  selector: 'metrics-workspaces',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './workspace_component.ng.html',
  styles: [
    `
      :host {
        flex: none;
      }
      .trigger {
        font-size: 12px;
        padding: 0 8px;
        min-width: 0;
        height: 30px;
      }
      .header,
      .row,
      .actions,
      .form {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .header {
        justify-content: space-between;
        padding: 18px 22px 0;
      }
      h2 {
        font-size: 19px;
        margin: 0;
        font-weight: 500;
      }
      .body {
        padding: 0 22px 20px;
        font-size: 14px;
      }
      .row {
        border-top: 1px solid color-mix(in srgb, currentColor 18%, transparent);
        padding: 6px 0;
        flex-wrap: wrap;
      }
      .open {
        background: none;
        border: 0;
        color: inherit;
        text-align: left;
        font: inherit;
        cursor: pointer;
        padding: 8px 4px;
        min-width: 10em;
        flex: 1;
        overflow-wrap: anywhere;
      }
      .open:hover strong {
        text-decoration: underline;
      }
      small {
        display: block;
        line-height: 1.5;
        opacity: 0.8;
        margin-top: 3px;
      }
      .form {
        flex-wrap: wrap;
        margin: 20px 0 6px;
      }
      .form input,
      select {
        background: transparent;
        color: inherit;
        font: inherit;
        border: 1px solid;
        border-radius: 4px;
        padding: 8px;
      }
      .form input {
        flex: 1;
        min-width: 8em;
      }
      option {
        color: CanvasText;
        background: Canvas;
      }
      .actions {
        flex-wrap: wrap;
        justify-content: end;
      }
      .actions button {
        min-width: 0;
        padding: 0 6px;
        font-size: 12px;
      }
      [role='alert'] {
        border-left: 3px solid #e77715;
        padding-left: 10px;
      }
    `,
  ],
})
export class WorkspaceComponent {
  @Input() comparisonOpen = false;
  @Output() comparisonOpenChange = new EventEmitter<boolean>();
  private ref?: MatDialogRef<unknown>;
  private key = '';
  workspaces: Workspace[] = [];
  name = '';
  live = false;
  error = '';
  notice = '';
  pendingDelete: Workspace | null = null;
  readonly mode$ = this.store.select(selectors.getWorkspaceSelectionMode);

  constructor(
    private readonly store: Store<State>,
    private readonly dialog: MatDialog,
    private readonly chart: ChartSyncService,
    private readonly seeds: SeedSettingsService,
    private readonly inspection: ScalarInspection,
    private readonly changeDetector: ChangeDetectorRef
  ) {}

  open(template: TemplateRef<unknown>) {
    this.name = this.error = this.notice = '';
    this.pendingDelete = null;
    this.store.pipe(take(1)).subscribe((state) => {
      this.key = workspaceKey(
        selectors.getEnvironment(state).data_location,
        selectors.getExperimentIdsFromRoute(state) ?? []
      );
      this.live = selectors.getWorkspaceSelectionMode(state) === 'live';
    });
    try {
      this.workspaces = readWorkspaces(localStorage, this.key);
    } catch {
      this.workspaces = [];
      this.error = 'Cannot read workspaces. Check your browser storage.';
    }
    this.ref = this.dialog.open(template, {
      width: '570px',
      maxWidth: '95vw',
      ariaLabel: 'Workspaces',
    });
  }

  get existing() {
    return this.workspaces.find((item) => item.name === this.name.trim());
  }

  save() {
    this.store.pipe(take(1)).subscribe((state) => {
      const selection = getFilteredRenderableRunsIds(state);
      const view: Workspace = {
        version: 1,
        name: this.name.trim(),
        runIds: this.live
          ? null
          : [...selectors.getSelectedRunOrderMap(state).keys()].filter((id) =>
              selection.has(id)
            ),
        runFilter: selectors.getRunSelectorRegexFilter(state),
        tagFilter: selectors.getMetricsTagFilter(state),
        pins: [
          ...selectors
            .getPinnedCardsWithMetadata(state)
            .map(({plugin, tag, runId, sample}) => ({
              plugin,
              tag,
              ...(runId == null ? {} : {runId}),
              ...(sample === undefined ? {} : {sample}),
            })),
          ...selectors.getUnresolvedImportedPinnedCards(state),
        ],
        pinPattern: selectors.getScalarPinPattern(state),
        groupBy: selectors.getRunGroupBy(state),
        seeds: this.seeds.value,
        axis: selectors.getMetricsXAxisType(state),
        smoothing: selectors.getMetricsScalarSmoothing(state),
        columns: selectors.getMetricsCardColumns(state),
        width: selectors.getMetricsCardMinWidth(state),
        plugins: [...selectors.getMetricsFilteredPluginTypes(state)],
        settingsOpen: selectors.isMetricsSettingsPaneOpen(state),
        syncZoom: this.chart.isSyncZoomEnabled(),
        extent: this.chart.currentXExtent,
        baseline: this.chart.baselineRunId$.value,
        comparisonOpen: this.comparisonOpen,
      };
      if (!parseWorkspace(view)) {
        this.error =
          'Check the workspace name and filter expressions before saving.';
        return;
      }
      this.persist(
        [view, ...this.workspaces.filter((item) => item.name !== view.name)],
        'Saved ' + view.name
      );
    });
  }

  restore(view: Workspace) {
    this.store.dispatch(
      runSelectorRegexFilterChanged({regexString: view.runFilter})
    );
    this.store.pipe(take(1)).subscribe((state) => {
      this.store.dispatch(
        runSelectionReplaced({
          runIds: view.runIds ?? [...getFilteredRenderableRunsIds(state)],
          workspaceMode: view.runIds === null ? 'live' : 'fixed',
        })
      );
      if (
        JSON.stringify(view.groupBy) !==
        JSON.stringify(selectors.getRunGroupBy(state))
      ) {
        this.store.dispatch(
          runGroupByChanged({
            groupBy: view.groupBy,
            experimentIds: selectors.getExperimentIdsFromRoute(state) ?? [],
            expNameByExpId: selectors.getDashboardExperimentNames(state),
          })
        );
      }
      if (selectors.isMetricsSettingsPaneOpen(state) !== view.settingsOpen) {
        this.store.dispatch(actions.metricsSettingsPaneToggled());
      }
    });
    this.store.dispatch(
      actions.metricsTagFilterChanged({tagFilter: view.tagFilter})
    );
    this.store.dispatch(actions.metricsShowAllPlugins());
    for (const plugin of view.plugins) {
      this.store.dispatch(actions.metricsToggleVisiblePlugin({plugin}));
    }
    this.store.dispatch(
      actions.metricsWorkspacePinsRestored({cards: view.pins})
    );
    this.store.dispatch(
      actions.scalarPinPatternChanged({pattern: view.pinPattern})
    );
    this.store.dispatch(
      actions.metricsChangeCardColumns({cardColumns: view.columns})
    );
    if (view.width !== null) {
      this.store.dispatch(
        actions.metricsChangeCardWidth({cardMinWidth: view.width})
      );
    }
    this.store.dispatch(
      actions.metricsChangeScalarSmoothing({smoothing: view.smoothing})
    );
    this.store.dispatch(actions.metricsChangeXAxisType({xAxisType: view.axis}));
    this.store.dispatch(actions.allCardViewBoxesReset());
    this.chart.setSyncZoomEnabled(view.syncZoom);
    this.chart.triggerResetAllZooms();
    if (view.syncZoom && view.extent) {
      this.chart.broadcastXExtent(view.extent, Symbol('workspace'));
    }
    this.inspection.close();
    this.chart.baselineRunId$.next(view.baseline);
    this.seeds.restore(view.seeds);
    this.comparisonOpenChange.emit(view.comparisonOpen);
    this.ref?.close();
  }

  remove(view: Workspace) {
    this.persist(
      this.workspaces.filter((item) => item !== view),
      'Deleted ' + view.name
    );
  }

  private persist(next: Workspace[], notice: string) {
    this.error = this.notice = '';
    try {
      const current = readWorkspaces(localStorage, this.key);
      if (JSON.stringify(current) !== JSON.stringify(this.workspaces)) {
        this.workspaces = current;
        this.error =
          'Another tab changed these workspaces. Review the new list and try again.';
        return;
      }
      localStorage.setItem(this.key, JSON.stringify(next));
      this.workspaces = next;
      this.pendingDelete = null;
      this.name = '';
      this.notice = notice;
    } catch {
      this.error =
        'Could not save changes. Check browser storage permissions and available space.';
    }
  }

  exportView(view: Workspace) {
    const file = new Blob([JSON.stringify(view, null, 2)], {
      type: 'application/json',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = view.name + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async importView(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    this.notice = this.error = '';
    if (file.size > MAX_WORKSPACE_BYTES) {
      this.error = 'Choose a workspace file up to 1 MiB.';
      return;
    }
    const ref = this.ref;
    try {
      const view = parseWorkspace(JSON.parse(await file.text()) as unknown);
      if (this.ref !== ref || !ref || ref.getState() !== MatDialogState.OPEN)
        return;
      if (!view) throw new Error('Invalid workspace');
      const names = new Set(this.workspaces.map(({name}) => name));
      const original = view.name;
      for (let i = 2; names.has(view.name); ++i) {
        const suffix = ' (' + i + ')';
        view.name = original.slice(0, 80 - suffix.length) + suffix;
      }
      this.persist(
        [view, ...this.workspaces],
        'Imported ' + view.name + '. Open it to apply.'
      );
    } catch {
      this.error =
        'Choose a valid TensorBoard workspace JSON file (version 1).';
    }
    this.changeDetector.markForCheck();
  }
}
