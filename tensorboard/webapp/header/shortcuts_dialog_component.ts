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
import {ChangeDetectionStrategy, Component} from '@angular/core';

interface Shortcut {
  /** Pressed together. */
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  shortcuts: Shortcut[];
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
  selector: 'shortcuts-dialog',
  templateUrl: './shortcuts_dialog_component.ng.html',
  styleUrls: ['./shortcuts_dialog_component.css'],
})
export class ShortcutsDialogComponent {
  // The keys are handled in `MetricsDashboardContainer` and
  // `MainViewContainer`, the gestures in `LineChartInteractiveViewComponent`.
  readonly groups: ShortcutGroup[] = [
    {
      title: 'Time Series',
      shortcuts: [
        {keys: ['/'], description: 'Filter tags'},
        {keys: ['f'], description: 'Filter runs'},
        {keys: ['1–9'], description: 'Switch to a saved group of runs'},
        {keys: ['0'], description: 'Leave the group of runs'},
        {keys: ['Esc'], description: 'Leave a filter'},
        {keys: ['['], description: 'Show or hide the runs sidebar'},
        {keys: [']'], description: 'Show or hide the settings'},
        {keys: ['r'], description: 'Reload data'},
        {keys: ['s'], description: 'Set step range'},
        {keys: ['x'], description: 'Sync X-axis zoom across charts'},
        {keys: ['Shift', 'Z'], description: 'Reset zoom on all charts'},
      ],
    },
    {
      title: 'On the chart under the pointer',
      shortcuts: [
        {keys: ['l'], description: 'Switch the Y axis between linear and log'},
        {keys: ['z'], description: 'Reset zoom'},
        {keys: ['Drag'], description: 'Zoom in on an area'},
        {keys: ['Shift', 'Drag'], description: 'Pan'},
        {keys: ['Alt', 'Scroll'], description: 'Zoom in or out'},
        {keys: ['Double-click'], description: 'Reset zoom'},
      ],
    },
  ];
}
