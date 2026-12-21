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
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Injector,
  Input,
  Output,
  ViewChild,
} from '@angular/core';
import {isValidRegex} from '../../../util/matcher';
import {SavedRunGroup} from '../../types';

@Component({
  standalone: false,
  selector: 'run-groups-component',
  templateUrl: 'run_groups_component.ng.html',
  styleUrls: ['run_groups_component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RunGroupsComponent {
  @Input() groups: SavedRunGroup[] = [];
  @Input() activeGroupId: string | null = null;
  /** Whether the current filter could become a group. */
  @Input() canSave = false;

  @Output() save = new EventEmitter<void>();
  @Output() activate = new EventEmitter<string | null>();
  @Output() edit = new EventEmitter<{
    groupId: string;
    name: string;
    regex: string;
  }>();
  @Output() delete = new EventEmitter<string>();

  editedGroup: SavedRunGroup | null = null;

  /** Set when the editor opens, which is when typing should go to it. */
  @ViewChild('name')
  set nameInput(input: ElementRef<HTMLInputElement> | undefined) {
    input?.nativeElement.focus();
  }

  readonly isValidRegex = isValidRegex;

  constructor(
    private readonly host: ElementRef<HTMLElement>,
    private readonly injector: Injector
  ) {}

  trackById(index: number, group: SavedRunGroup) {
    return group.id;
  }

  getTitle(group: SavedRunGroup, index: number): string {
    const shortcut = index < 9 ? `\nShortcut: ${index + 1}` : '';
    const scope = group.isLive
      ? 'Shows every matching run, including new ones'
      : 'Shows the runs you picked';
    return `${group.regex}\n${scope}${shortcut}`;
  }

  startEditing(group: SavedRunGroup) {
    this.editedGroup = group;
  }

  finishEditing(name: string, regex: string) {
    if (!regex || !isValidRegex(regex)) return;
    this.edit.emit({groupId: this.editedGroup!.id, name: name.trim(), regex});
    this.stopEditing();
  }

  /** Closes the editor and gives the focus back to the button it came from. */
  stopEditing() {
    const index = this.groups.findIndex(({id}) => id === this.editedGroup?.id);
    this.editedGroup = null;
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelectorAll<HTMLElement>('button.menu')
          [index]?.focus(),
      {injector: this.injector}
    );
  }
}
