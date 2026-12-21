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
import {ChangeDetectionStrategy, Component, Input} from '@angular/core';
import {
  SeedSettingsService,
  validGroupingKey,
} from '../card_renderer/seed_settings';

@Component({
  selector: 'metrics-seed-controls',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *ngIf="service.settings$ | async as settings">
      <mat-checkbox
        [checked]="settings.enabled"
        (change)="service.update({enabled: $event.checked})"
      >
        Aggregate seeds
      </mat-checkbox>
      <ng-container *ngIf="settings.enabled">
        <p *ngIf="!stepAxis" role="status">
          Switch the horizontal axis to Step to see groups.
        </p>
        <label
          >Group by
          <input
            #key
            [value]="settings.pattern"
            placeholder="Auto · seed"
            (input)="invalid = !valid(key.value.trim())"
            (change)="applyKey(key.value.trim())"
            (keydown.enter)="applyKey(key.value.trim())"
            [attr.aria-invalid]="invalid"
          />
        </label>
        <p *ngIf="invalid" role="alert">
          Use a parameter name such as lr, or * for all runs.
        </p>
        <p>
          Leave blank to combine names differing only by a seed number. Enter a
          parameter such as lr to group by value, or * for all runs in each
          experiment.
        </p>
        <label
          >Center
          <select
            #center
            [value]="settings.center"
            (change)="
              service.update({
                center: center.value === 'mean' ? 'mean' : 'median'
              })
            "
          >
            <option value="mean">Mean</option>
            <option value="median">Median</option>
          </select>
        </label>
        <label
          >Band
          <select #band [value]="settings.band" (change)="setBand(band.value)">
            <option value="iqr">25–75th percentile</option>
            <option value="stddev">Mean ± 1 SD</option>
            <option value="none">None</option>
          </select>
        </label>
        <label
          >Runs
          <select
            #runs
            [value]="settings.individuals"
            (change)="setIndividuals(runs.value)"
          >
            <option value="hide">Hide</option>
            <option value="faint">Faint</option>
            <option value="show">Full opacity</option>
          </select>
        </label>
        <p>
          Each run is smoothed first. Only finite samples logged at the same
          step contribute. Bands need at least two runs. Tables retain
          individual runs.
        </p>
      </ng-container>
    </ng-container>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      label {
        display: grid;
        grid-template-columns: 58px minmax(0, 1fr);
        align-items: center;
        margin-top: 8px;
      }
      input,
      select {
        font: inherit;
        color: inherit;
        background: transparent;
        border: 1px solid #808080;
        border-radius: 3px;
        padding: 5px;
        min-width: 0;
      }
      option {
        color: CanvasText;
        background: Canvas;
      }
      p {
        margin: 6px 0;
        line-height: 1.45;
      }
      [aria-invalid='true'] {
        border-color: #e65100;
      }
    `,
  ],
})
export class SeedControlsComponent {
  @Input() stepAxis = true;
  readonly valid = validGroupingKey;
  invalid = false;
  constructor(readonly service: SeedSettingsService) {}

  applyKey(pattern: string) {
    if (validGroupingKey(pattern)) this.service.update({pattern});
  }

  setBand(band: string) {
    if (band === 'iqr' || band === 'stddev' || band === 'none')
      this.service.update({band});
  }

  setIndividuals(individuals: string) {
    if (
      individuals === 'hide' ||
      individuals === 'faint' ||
      individuals === 'show'
    )
      this.service.update({individuals});
  }
}
