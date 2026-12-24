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
import {of, timer} from 'rxjs';
import {
  catchError,
  map,
  switchMap,
  takeWhile,
  withLatestFrom,
} from 'rxjs/operators';
import {State} from '../../app_state';
import {MetricsDataSource, PluginType} from '../../metrics/data_source';
import {getDashboardRuns, getExperimentIdsFromRoute} from '../../selectors';
import {escapeForRegex} from '../../util/string';
import * as actions from '../actions';

const TYPING_PAUSE_IN_MS = 150;

/** A log directory can hold hundreds of thousands of tags. */
const MAX_NUM_TAGS = 100;

/** Finds scalar tags for the runs table among those its runs have logged. */
@Injectable()
export class RunMetricSearchEffects {
  /** @export */
  readonly searchRunMetrics$;

  constructor(
    actions$: Actions,
    store: Store<State>,
    metricsDataSource: MetricsDataSource
  ) {
    this.searchRunMetrics$ = createEffect(() =>
      actions$.pipe(
        ofType(actions.runMetricSearchChanged),
        // A new search cancels the one before it while still waiting for a
        // pause, so that no older response passes for its result.
        switchMap(({query}) =>
          (query ? timer(TYPING_PAUSE_IN_MS) : of(0)).pipe(
            switchMap(() => store.select(getDashboardRuns)),
            // Without runs there is nothing to find. Search again once the
            // first ones are loaded.
            takeWhile((runs) => !runs.length, true),
            withLatestFrom(store.select(getExperimentIdsFromRoute)),
            switchMap(([runs, experimentIds]) =>
              metricsDataSource.fetchTagMetadata(experimentIds ?? [], {
                runIds: runs.map(({id}) => id),
                query: `(?i)${escapeForRegex(query)}`,
                plugins: [PluginType.SCALARS],
                groupOffset: 0,
                groupLimit: 0,
                groups: [],
                filteredOffset: 0,
                filteredLimit: MAX_NUM_TAGS,
                pinnedTags: [],
              })
            ),
            map(({catalog}) =>
              actions.runMetricOptionsLoaded({
                options: {
                  tags: (catalog?.cards ?? []).map(({tag}) => tag),
                  total: catalog?.totalCards ?? 0,
                },
              })
            ),
            catchError(() => of(actions.runMetricSearchFailed()))
          )
        )
      )
    );
  }
}
