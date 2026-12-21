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

import {ChangeDetectionStrategy, Component, OnDestroy} from '@angular/core';
import {combineLatest} from 'rxjs';
import {map, tap} from 'rxjs/operators';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {
  numberFormatter,
  relativeTimeFormatter,
} from '../../../widgets/line_chart_v2/lib/formatter';
import {XAxisType} from '../../types';
import {
  InspectionRow,
  ScalarInspection,
} from '../card_renderer/scalar_inspection';

@Component({
  selector: 'metrics-scalar-inspector',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      *ngIf="model$ | async as model"
      aria-label="Frozen scalar inspector"
    >
      <header>
        <strong [title]="model.tag">{{ model.tag }}</strong>
        <span [ngSwitch]="model.axis">
          <ng-container *ngSwitchCase="Axis.STEP"
            >Step {{ model.x | number }}</ng-container
          >
          <ng-container *ngSwitchCase="Axis.RELATIVE">{{
            relative.formatReadable(model.x)
          }}</ng-container>
          <ng-container *ngSwitchDefault>{{
            model.x | date: 'medium'
          }}</ng-container>
        </span>
        <span class="hint">Frozen · {{ model.rows.length }} series</span>
        <button mat-button (click)="close()" title="Close inspector (Esc)">
          Close
        </button>
      </header>
      <div
        class="scroll"
        tabindex="0"
        role="region"
        aria-label="Inspected series"
      >
        <table>
          <thead>
            <tr>
              <th scope="col">Run</th>
              <th scope="col">Value</th>
              <th scope="col" *ngIf="model.smoothing">Smoothed</th>
              <th
                scope="col"
                *ngIf="model.baselineId !== null"
                title="Raw value minus baseline at the exact same coordinate"
              >
                Δ value
              </th>
              <th scope="col">Sample</th>
              <th scope="col">Step</th>
              <th scope="col">Time</th>
              <th scope="col">Relative</th>
            </tr>
          </thead>
          <tbody>
            <tr
              *ngFor="let row of model.rows"
              (mouseenter)="highlight(row.runId)"
              (mouseleave)="clearHighlight()"
              (focusin)="highlight(row.runId)"
              (focusout)="clearHighlight()"
            >
              <th scope="row">
                <button
                  class="star"
                  (click)="toggleBaseline(row.runId)"
                  [attr.aria-pressed]="row.runId === model.baselineId"
                  [attr.aria-label]="'Baseline for ' + row.name"
                  title="Toggle baseline"
                >
                  {{ row.runId === model.baselineId ? '★' : '☆' }}
                </button>
                <span class="swatch" [style.background]="row.color"></span>
                {{ row.name }}
              </th>
              <td>{{ showValue(row, row.sample.value) }}</td>
              <td *ngIf="model.smoothing">
                {{ showValue(row, row.sample.y) }}
              </td>
              <td *ngIf="model.baselineId !== null">
                {{ delta(row, model.baseline) }}
              </td>
              <td>{{ row.coverage }}</td>
              <td>{{ row.sample.step | number }}</td>
              <td>{{ row.sample.wallTime | date: 'medium' }}</td>
              <td>
                {{ relative.formatReadable(row.sample.relativeTimeInMs) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  `,
  styles: [
    `
      :host {
        flex: none;
        min-width: 0;
        font-size: 13px;
      }
      section {
        border-top: 1px solid color-mix(in srgb, currentColor 22%, transparent);
      }
      header {
        display: flex;
        gap: 16px;
        align-items: center;
        padding: 0 16px;
      }
      header strong {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      header span {
        flex: none;
      }
      .hint {
        opacity: 0.75;
      }
      header button {
        margin-left: auto;
      }
      .scroll {
        overflow: auto;
        max-height: min(26vh, 300px);
      }
      table {
        width: 100%;
        border-spacing: 0;
        font-variant-numeric: tabular-nums;
      }
      th,
      td {
        padding: 4px 12px;
        text-align: right;
        white-space: nowrap;
      }
      th:first-child {
        text-align: left;
      }
      tbody th {
        font-weight: normal;
      }
      thead,
      tbody tr:is(:hover, :focus-within) {
        background: color-mix(in srgb, currentColor 8%, transparent);
      }
      .star {
        background: none;
        color: inherit;
        border: 0;
        font-size: 18px;
        cursor: pointer;
      }
      .swatch {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        margin-right: 4px;
      }
      @media (max-width: 800px) {
        .hint {
          display: none;
        }
      }
    `,
  ],
})
export class ScalarInspectorComponent implements OnDestroy {
  readonly Axis = XAxisType;
  readonly relative = relativeTimeFormatter;
  private highlighted: string | null = null;

  readonly model$ = combineLatest([
    this.inspection.snapshot$.pipe(tap(() => this.clearHighlight())),
    this.chartSync.baselineRunId$,
  ]).pipe(
    map(([snapshot, baselineId]) => {
      if (!snapshot) return null;
      // A reset can produce several overlapping partitions of one run.
      // Never arbitrarily choose one as the reference.
      const matches = snapshot.rows.filter(
        (row) => row.runId === baselineId && row.coverage === 'exact'
      );
      return {
        ...snapshot,
        baselineId,
        baseline: matches.length === 1 ? matches[0] : null,
      };
    })
  );

  constructor(
    private readonly inspection: ScalarInspection,
    private readonly chartSync: ChartSyncService
  ) {}

  showValue(row: InspectionRow, value: number) {
    return row.coverage === 'starts' || row.coverage === 'ended'
      ? '—'
      : numberFormatter.formatShort(value);
  }

  delta(row: InspectionRow, baseline: InspectionRow | null) {
    if (!baseline || row.coverage !== 'exact' || baseline.runId === row.runId)
      return '—';
    const diff = row.sample.value - baseline.sample.value;
    if (!Number.isFinite(diff)) return '—';
    return (diff > 0 ? '+' : '') + numberFormatter.formatShort(diff);
  }

  toggleBaseline(runId: string) {
    const baseline = this.chartSync.baselineRunId$;
    baseline.next(baseline.value === runId ? null : runId);
  }

  highlight(runId: string) {
    this.highlighted = runId;
    this.chartSync.setHighlightedRunId(runId);
  }

  clearHighlight() {
    if (this.highlighted !== null)
      this.chartSync.clearHighlightedRunId(this.highlighted);
    this.highlighted = null;
  }

  close() {
    this.clearHighlight();
    this.inspection.close();
  }

  ngOnDestroy() {
    this.clearHighlight();
  }
}
