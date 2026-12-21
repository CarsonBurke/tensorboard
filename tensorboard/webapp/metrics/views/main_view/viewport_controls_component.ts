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
import {CommonModule} from '@angular/common';
import {ChangeDetectionStrategy, Component} from '@angular/core';
import {Store} from '@ngrx/store';
import {State} from '../../../app_state';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {getMetricsXAxisType} from '../../store';
import {XAxisType} from '../../types';

@Component({
  standalone: true,
  selector: 'metrics-viewport-controls',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *ngIf="axis$ | async as axis">
      <ng-container *ngIf="sync.viewport$ | async as view">
        <button
          *ngIf="view.canUndo"
          type="button"
          title="Undo zoom (Backspace)"
          aria-label="Undo zoom"
          (click)="sync.undoWindow()"
        >
          ↶
        </button>
        <button
          *ngIf="view.x"
          type="button"
          title="Pan earlier ([)"
          aria-label="Pan earlier"
          (click)="sync.panWindow(-1)"
        >
          ‹
        </button>
        <button
          type="button"
          class="bounds"
          [title]="
            view.x
              ? units[axis] + ' · ' + view.x[0] + ' – ' + view.x[1]
              : 'Edit shared X-axis range'
          "
          aria-haspopup="dialog"
          (click)="edit(editor, start, end)"
        >
          {{ label(axis, view.x) }}
        </button>
        <button
          *ngIf="view.x"
          type="button"
          title="Pan later (])"
          aria-label="Pan later"
          (click)="sync.panWindow(1)"
        >
          ›
        </button>
        <dialog #editor aria-label="Edit shared X-axis range">
          <form
            (submit)="
              $event.preventDefault();
              apply(editor, axis, start.valueAsNumber, end.valueAsNumber)
            "
          >
            <strong>Shared range · {{ units[axis] }}</strong>
            <label
              >From <input #start type="number" step="any" required autofocus
            /></label>
            <label>To <input #end type="number" step="any" required /></label>
            <span *ngIf="error" role="alert">{{ error }}</span>
            <footer>
              <button type="button" (click)="editor.close()">Cancel</button>
              <button type="submit">Apply</button>
            </footer>
          </form>
        </dialog>
      </ng-container>
    </ng-container>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        align-items: center;
        font-size: 12px;
        white-space: nowrap;
      }
      button,
      input {
        background: transparent;
        color: inherit;
        font: inherit;
        border-radius: 4px;
      }
      button {
        border: 0;
        padding: 0 6px;
        height: 28px;
        cursor: pointer;
      }
      :host > button:not(.bounds) {
        font-size: 18px;
      }
      button:hover {
        background: color-mix(in srgb, currentColor 10%, transparent);
      }
      .bounds {
        max-width: 18ch;
        overflow: hidden;
        text-overflow: ellipsis;
        font-variant-numeric: tabular-nums;
      }
      dialog {
        color: inherit;
        background: var(--mat-sys-surface, Canvas);
        border: 1px solid #8888;
        border-radius: 8px;
        padding: 16px;
      }
      dialog::backdrop {
        background: #0005;
      }
      form {
        display: grid;
        gap: 12px;
        font-size: 14px;
      }
      label,
      footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      input,
      footer button {
        padding: 6px 10px;
        border: 1px solid #888a;
      }
      footer {
        justify-content: end;
      }
      footer button[type='submit'] {
        color: #222;
        background: #ffab40;
      }
    `,
  ],
})
export class ViewportControlsComponent {
  readonly axis$;
  readonly units = {
    [XAxisType.STEP]: 'Steps',
    [XAxisType.RELATIVE]: 'Elapsed milliseconds',
    [XAxisType.WALL_TIME]: 'Unix milliseconds',
  };
  private readonly source = Symbol('numeric range');
  private readonly formatter = new Intl.NumberFormat(undefined, {
    maximumSignificantDigits: 6,
  });
  error = '';

  constructor(store: Store<State>, readonly sync: ChartSyncService) {
    this.axis$ = store.select(getMetricsXAxisType);
  }

  label(axis: XAxisType, x: [number, number] | null): string {
    if (!x) return 'Set range';
    const format = (value: number) => {
      switch (axis) {
        case XAxisType.WALL_TIME:
          return new Date(value).toLocaleTimeString();
        case XAxisType.RELATIVE:
          return this.formatter.format(value / 1000) + 's';
        case XAxisType.STEP:
          return this.formatter.format(value);
      }
    };
    return format(x[0]) + ' – ' + format(x[1]);
  }

  edit(
    dialog: HTMLDialogElement,
    start: HTMLInputElement,
    end: HTMLInputElement
  ): void {
    const x = this.sync.currentXExtent;
    start.value = x ? String(x[0]) : '';
    end.value = x ? String(x[1]) : '';
    this.error = '';
    dialog.showModal();
    start.select();
  }

  apply(
    dialog: HTMLDialogElement,
    axis: XAxisType,
    start: number,
    end: number
  ): void {
    if (!Number.isFinite(end - start) || start >= end) {
      this.error = 'Enter a start smaller than the end.';
      return;
    }
    if (
      axis === XAxisType.WALL_TIME &&
      (!Number.isFinite(new Date(start).getTime()) ||
        !Number.isFinite(new Date(end).getTime()))
    ) {
      this.error = 'Enter valid Unix timestamps in milliseconds.';
      return;
    }
    this.sync.broadcastXExtent([start, end], this.source);
    dialog.close();
  }
}
