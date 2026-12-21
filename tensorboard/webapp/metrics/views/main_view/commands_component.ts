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
  ElementRef,
  Inject,
  ViewChild,
} from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogRef,
} from '@angular/material/dialog';
import {Actions, ofType} from '@ngrx/effects';
import {Store} from '@ngrx/store';
import {of} from 'rxjs';
import {filter, map, startWith, switchMap, take, withLatestFrom} from 'rxjs/operators';
import {navigated} from '../../../app_routing/actions';
import {State} from '../../../app_state';
import {manualReload, reload} from '../../../core/actions';
import {
  dashboardHparamFilterAdded,
  dashboardHparamFilterRemoved,
  dashboardMetricFilterAdded,
  dashboardMetricFilterRemoved,
} from '../../../hparams/_redux/hparams_actions';
import {ReloadService} from '../../../reloader/reload_service';
import {
  fetchRunsFailed,
  fetchRunsSucceeded,
  runSelectorRegexFilterChanged,
} from '../../../runs/actions';
import {getDashboardRuns, getRunCatalog} from '../../../selectors';
import {escapeForRegex} from '../../../util/string';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {
  allCardViewBoxesReset,
  metricsChangeXAxisType,
  metricsSettingsPaneToggled,
  metricsShowAllPlugins,
  metricsTagFilterChanged,
  metricsToggleIgnoreOutliers,
  scalarPinPatternChanged,
} from '../../actions';
import {
  getMetricsTagFilter,
  getNonEmptyCardIdsWithMetadata,
  getScalarPinPattern,
  getScalarPinPatternFailed,
  MAX_PIN_COUNT,
} from '../../store';
import {XAxisType} from '../../types';

type Page = 'commands' | 'help' | 'pins';

type Command = {label: string; key?: string} & (
  | {page: Page}
  | {run: () => void}
);

/** Compare like-for-like catalog totals. The visible page contains retained
 * selections too, so comparing page membership can report phantom new runs. */
function runGrowth(actions: Actions, store: Store<State>) {
  return actions.pipe(
    ofType(
      manualReload,
      reload,
      navigated,
      runSelectorRegexFilterChanged,
      dashboardHparamFilterAdded,
      dashboardHparamFilterRemoved,
      dashboardMetricFilterAdded,
      dashboardMetricFilterRemoved
    ),
    // Writing pins or zoom to the URL also emits navigated. Keep the
    // refresh result while the user stays in the same experiment.
    filter(
      (action) =>
        action.type !== navigated.type ||
        action.beforeNamespaceId !== action.afterNamespaceId
    ),
    withLatestFrom(store.select(getRunCatalog), store.select(getDashboardRuns)),
    switchMap(([action, catalog, runs]) => {
      if (action.type !== reload.type && action.type !== manualReload.type) {
        return of(0);
      }
      const total = (counts: Record<string, number>) =>
        Object.values(counts).reduce((sum, n) => sum + n, 0);
      return actions.pipe(
        ofType(fetchRunsSucceeded, fetchRunsFailed),
        take(1),
        map((result) => {
          if (result.type === fetchRunsFailed.type) return 0;
          if (catalog && result.catalog) {
            return Math.max(
              0,
              total(result.catalog.totals) - total(catalog.totals)
            );
          }
          if (catalog || result.catalog) return 0;
          const previous = new Set(runs.map(({id}) => id));
          return result.runsForAllExperiments.filter(
            ({id}) => !previous.has(id)
          ).length;
        }),
        startWith(0)
      );
    })
  );
}

@Component({
  standalone: false,
  selector: 'metrics-commands',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span role="status" *ngIf="growth$ | async as count"
      >+{{ count }} {{ count === 1 ? 'run' : 'runs' }}</span
    >
    <button
      *ngIf="pattern$ | async as pattern"
      (click)="open('pins')"
      [title]="'Edit auto-pin rule: ' + pattern"
    >
      {{ (failed$ | async) ? 'Pin search failed' : 'Auto-pin' }}
    </button>
    <button
      type="button"
      aria-label="Search commands and keyboard shortcuts"
      aria-keyshortcuts="Control+k Meta+k"
      title="Commands (Ctrl K) · Keyboard shortcuts (?)"
      (click)="open('commands')"
    >
      Ctrl K
    </button>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
        font-size: 12px;
      }
      button {
        padding: 5px 8px;
        font: inherit;
        color: inherit;
        cursor: pointer;
        background: transparent;
        border: 1px solid rgb(128 128 128 / 48%);
        border-radius: 5px;
      }
      button:hover {
        background: rgb(128 128 128 / 15%);
      }
    `,
  ],
})
export class CommandsComponent {
  readonly pattern$ = this.store.select(getScalarPinPattern);
  readonly failed$ = this.store.select(getScalarPinPatternFailed);
  readonly growth$ = runGrowth(this.actions, this.store);

  constructor(
    private readonly dialog: MatDialog,
    private readonly actions: Actions,
    private readonly store: Store<State>
  ) {}

  open(page: Page) {
    this.dialog.open<CommandsDialog, Page>(CommandsDialog, {
      data: page,
      width: '560px',
      maxWidth: '92vw',
      ariaLabel: 'Time Series commands',
      autoFocus: page === 'help' ? 'first-tabbable' : 'input',
    });
  }
}

@Component({
  standalone: false,
  selector: 'metrics-commands-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'commands_dialog.ng.html',
  styles: [
    `
      :host {
        display: block;
        font-size: 14px;
        padding: 16px;
      }
      header,
      .row,
      footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      h2 {
        font-size: 16px;
        margin: 0;
      }
      input,
      button {
        color: inherit;
        background: transparent;
        border: 0;
        font: inherit;
      }
      input {
        box-sizing: border-box;
        width: 100%;
        margin: 10px 0;
        padding: 12px;
        border: 1px solid rgb(128 128 128 / 60%);
        border-radius: 6px;
      }
      button {
        cursor: pointer;
        padding: 6px;
      }
      button:hover,
      [aria-selected='true'] {
        background: rgb(128 128 128 / 18%);
      }
      button:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .row {
        width: 100%;
        text-align: left;
        padding: 9px;
        box-sizing: border-box;
        border-radius: 5px;
      }
      .row span {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .list {
        max-height: 46vh;
        overflow-y: auto;
      }
      kbd {
        border: 1px solid rgb(128 128 128 / 45%);
        padding: 2px 5px;
        border-radius: 4px;
        white-space: nowrap;
        font-size: 12px;
      }
      footer {
        border-top: 1px solid rgb(128 128 128 / 30%);
        padding-top: 8px;
        margin-top: 10px;
        font-size: 12px;
      }
      p {
        line-height: 1.5;
      }
    `,
  ],
})
export class CommandsDialog {
  @ViewChild('search') search?: ElementRef<HTMLInputElement>;
  @ViewChild('options') options?: ElementRef<HTMLElement>;

  readonly titles = {
    commands: 'Time Series commands',
    help: 'Keyboard shortcuts',
    pins: 'Auto-pin scalar metrics',
  };
  readonly shortcuts = [
    ['Ctrl / ⌘ + K', 'Search commands, metrics and runs'],
    ['?', 'Keyboard shortcuts'],
    ['/', 'Focus metric filter'],
    ['F', 'Focus run filter'],
    ['R', 'Rescan and refresh'],
    ['G', 'Focus charts or restore sidebars'],
    ['C', 'Compare pinned metrics'],
    ['I', 'Inspect the hovered scalar'],
    ['X', 'Toggle synchronized zoom'],
    ['[ / ]', 'Pan the synchronized window'],
    ['Backspace', 'Undo synchronized zoom'],
    ['L', 'Toggle log scale on the hovered chart'],
    ['Z', 'Reset the hovered chart'],
    ['Shift + Z', 'Reset all charts'],
    ['Esc', 'Close dialog or inspector, or leave a filter'],
  ];
  private readonly commands: Command[] = [
    {label: 'Keyboard shortcuts', key: '?', page: 'help'},
    {label: 'Auto-pin scalar metrics by regex', page: 'pins'},
    {
      label: 'Toggle chart settings',
      run: () => this.store.dispatch(metricsSettingsPaneToggled()),
    },
    {
      label: 'Rescan and refresh data',
      key: 'R',
      run: () => this.reload.request(),
    },
    {label: 'Clear metric and plugin filters', run: () => this.showTag('')},
    {label: 'Clear run filter', run: () => this.showRun('')},
    {
      label: 'Toggle synchronized zoom',
      key: 'X',
      run: () => this.sync.toggleSyncZoom(),
    },
    {
      label: 'Reset zoom on all charts',
      key: 'Shift + Z',
      run: () => {
        this.store.dispatch(allCardViewBoxesReset());
        this.sync.triggerResetAllZooms();
      },
    },
    {
      label: 'Toggle ignore outliers',
      run: () => this.store.dispatch(metricsToggleIgnoreOutliers()),
    },
    ...Object.entries({
      Step: XAxisType.STEP,
      'Wall time': XAxisType.WALL_TIME,
      'Relative time': XAxisType.RELATIVE,
    }).map(([name, xAxisType]) => ({
      label: 'Horizontal axis · ' + name,
      run: () => this.store.dispatch(metricsChangeXAxisType({xAxisType})),
    })),
  ];
  results: Command[] = this.commands;
  active = 0;
  pattern = '';
  rule = '';
  readonly maxPins = MAX_PIN_COUNT;
  private tags: string[] = [];
  private runs: string[] = [];

  constructor(
    @Inject(MAT_DIALOG_DATA) public page: Page,
    readonly dialog: MatDialogRef<CommandsDialog>,
    private readonly changeDetector: ChangeDetectorRef,
    private readonly store: Store<State>,
    private readonly sync: ChartSyncService,
    private readonly reload: ReloadService
  ) {
    this.store
      .select(getNonEmptyCardIdsWithMetadata)
      .pipe(
        withLatestFrom(
          this.store.select(getDashboardRuns),
          this.store.select(getScalarPinPattern),
          this.store.select(getMetricsTagFilter)
        ),
        take(1)
      )
      .subscribe(([cards, runs, pattern, filter]) => {
        this.tags = [...new Set(cards.map(({tag}) => tag))];
        this.runs = [...new Set(runs.map(({name}) => name))];
        this.rule = pattern;
        this.pattern = pattern || filter;
      });
  }

  show(page: Page) {
    this.page = page;
    this.filter('');
    // The next view has a different input.
    this.changeDetector.detectChanges();
    this.search?.nativeElement.focus();
  }

  filter(input: string) {
    this.active = 0;
    this.options?.nativeElement.scrollTo(0, 0);
    const text = input.trim();
    if (!text) {
      this.results = this.commands;
      return;
    }
    const terms = text.toLowerCase().split(/\s+/);
    const matches = (label: string) => {
      const lower = label.toLowerCase();
      return terms.every((term) => lower.includes(term));
    };
    const suggestions = (values: string[]) => {
      const first: string[] = [];
      for (const value of values) {
        if (matches(value)) first.push(value);
        if (first.length === 8) break;
      }
      return first;
    };
    this.results = this.commands.filter(({label}) => matches(label));
    // Catalog pages are partial. Offer literal filters for unloaded items too.
    for (const tag of suggestions(this.tags)) {
      this.results.push({
        label: 'Metric · ' + tag,
        run: () => this.showTag('^' + escapeForRegex(tag) + '$'),
      });
    }
    for (const run of suggestions(this.runs)) {
      this.results.push({
        label: 'Run · ' + run,
        run: () => this.showRun('^' + escapeForRegex(run) + '$'),
      });
    }
    this.results.push(
      {
        label: 'Search all metrics for “' + text + '”',
        run: () => this.showTag(escapeForRegex(text)),
      },
      {
        label: 'Search all runs for “' + text + '”',
        run: () => this.showRun(escapeForRegex(text)),
      }
    );
  }

  handleKey(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.choose(this.results[this.active]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const count = this.results.length;
      this.active =
        (this.active + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
      this.options?.nativeElement.children[this.active]?.scrollIntoView({
        block: 'nearest',
      });
    }
  }

  choose(command: Command) {
    if ('page' in command) {
      this.show(command.page);
    } else {
      this.dialog.close();
      command.run();
    }
  }

  get validPattern() {
    if (!this.pattern) return false;
    try {
      return Boolean(new RegExp(this.pattern, 'i'));
    } catch {
      return false;
    }
  }

  saveRule(pattern: string) {
    this.store.dispatch(scalarPinPatternChanged({pattern}));
    this.dialog.close();
  }

  private showTag(tagFilter: string) {
    this.store.dispatch(metricsShowAllPlugins());
    this.store.dispatch(metricsTagFilterChanged({tagFilter}));
  }

  private showRun(regexString: string) {
    this.store.dispatch(runSelectorRegexFilterChanged({regexString}));
  }
}
