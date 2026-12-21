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
import {Injectable} from '@angular/core';
import {Actions, createEffect, ofType} from '@ngrx/effects';
import {Store} from '@ngrx/store';
import {combineLatest, merge} from 'rxjs';
import {
  distinctUntilChanged,
  filter,
  map,
  tap,
  withLatestFrom,
} from 'rxjs/operators';
import {State} from '../../app_state';
import {
  getActiveRunGroupId,
  getEnvironment,
  getExperimentIdsFromRoute,
  getRunSelectorRegexFilter,
  getSavedRunGroups,
  getUngroupedRunView,
} from '../../selectors';
import * as runsActions from '../actions';
import {RunGroupsDataSource} from './run_groups_data_source';
import {getNamespace} from './runs_local_storage_effects';

@Injectable()
export class RunGroupsLocalStorageEffects {
  /** @export */
  readonly hydrateRunGroups$;
  /** @export */
  readonly persistRunGroups$;

  constructor(
    private readonly actions$: Actions,
    private readonly store: Store<State>,
    private readonly dataSource: RunGroupsDataSource
  ) {
    const namespace$ = combineLatest([
      this.store.select(getEnvironment),
      this.store.select(getExperimentIdsFromRoute),
    ]).pipe(
      map(([environment, experimentIds]) =>
        getNamespace(environment.data_location, experimentIds)
      ),
      distinctUntilChanged()
    );

    this.hydrateRunGroups$ = createEffect(() =>
      merge(
        namespace$.pipe(
          map((namespace) => ({
            namespace,
            activeGroupId:
              namespace && this.dataSource.getState(namespace).activeGroupId,
            isFromAnotherTab: false,
          }))
        ),
        // Another tab changed the groups. This one keeps its own active group.
        this.dataSource.changedElsewhere$.pipe(
          withLatestFrom(namespace$, this.store.select(getActiveRunGroupId)),
          map(([, namespace, activeGroupId]) => ({
            namespace,
            activeGroupId,
            isFromAnotherTab: true,
          }))
        )
      ).pipe(
        withLatestFrom(this.store.select(getRunSelectorRegexFilter)),
        filter(([{namespace}]) => namespace !== null),
        map(([{namespace, activeGroupId, isFromAnotherTab}, regexFilter]) => {
          const {groups, ungroupedView} = this.dataSource.getState(namespace!);
          // On load the filter comes from the URL, and decides whether the
          // group that was active last still is.
          const active = groups.find(({id}) => id === activeGroupId);
          return runsActions.runGroupsHydrated({
            groups,
            activeGroupId: active?.regex === regexFilter ? active.id : null,
            ...(ungroupedView ? {ungroupedView} : {}),
            isFromAnotherTab,
          });
        })
      )
    );

    this.persistRunGroups$ = createEffect(
      () =>
        this.actions$.pipe(
          ofType(
            runsActions.runGroupSaved,
            runsActions.runGroupActivated,
            runsActions.runGroupEdited,
            runsActions.runGroupDeleted,
            runsActions.runGroupMatchesLoaded,
            runsActions.runSelectionToggled,
            runsActions.singleRunSelected,
            runsActions.runPageSelectionToggled
          ),
          withLatestFrom(
            namespace$,
            this.store.select(getSavedRunGroups),
            this.store.select(getActiveRunGroupId),
            this.store.select(getUngroupedRunView)
          ),
          tap(([, namespace, groups, activeGroupId, ungroupedView]) => {
            if (!namespace) return;
            this.dataSource.setState(namespace, {
              groups,
              activeGroupId,
              ...(activeGroupId === null ? {} : {ungroupedView}),
            });
          })
        ),
      {dispatch: false}
    );
  }
}
