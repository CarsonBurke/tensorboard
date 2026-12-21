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
import {createSelector, Store} from '@ngrx/store';
import {State} from '../../../app_state';
import {isValidRegex} from '../../../util/matcher';
import {
  runGroupActivated,
  runGroupDeleted,
  runGroupEdited,
  runGroupSaved,
} from '../../actions';
import {
  getActiveRunGroupId,
  getRunSelectorRegexFilter,
  getSavedRunGroups,
} from '../../store/runs_selectors';

const getCanSaveGroup = createSelector(
  getRunSelectorRegexFilter,
  getSavedRunGroups,
  (regex, groups) =>
    regex !== '' &&
    isValidRegex(regex) &&
    !groups.some((group) => group.regex === regex)
);

/** Saved run filters, one click away from each other. */
@Component({
  standalone: false,
  selector: 'run-groups',
  template: `
    <run-groups-component
      [groups]="(groups$ | async) ?? []"
      [activeGroupId]="activeGroupId$ | async"
      [canSave]="(canSave$ | async) ?? false"
      (save)="onSave()"
      (activate)="onActivate($event)"
      (edit)="onEdit($event)"
      (delete)="onDelete($event)"
    ></run-groups-component>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RunGroupsContainer {
  readonly groups$;
  readonly activeGroupId$;
  readonly canSave$;

  constructor(private readonly store: Store<State>) {
    this.groups$ = this.store.select(getSavedRunGroups);
    this.activeGroupId$ = this.store.select(getActiveRunGroupId);
    this.canSave$ = this.store.select(getCanSaveGroup);
  }

  onSave() {
    this.store.dispatch(runGroupSaved());
  }

  onActivate(groupId: string | null) {
    this.store.dispatch(runGroupActivated({groupId}));
  }

  onEdit(change: {groupId: string; name: string; regex: string}) {
    this.store.dispatch(runGroupEdited(change));
  }

  onDelete(groupId: string) {
    this.store.dispatch(runGroupDeleted({groupId}));
  }
}
