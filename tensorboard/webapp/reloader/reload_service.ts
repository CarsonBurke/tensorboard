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
import {Injectable, Optional} from '@angular/core';
import {Store} from '@ngrx/store';
import {BehaviorSubject, NEVER, Observable, of} from 'rxjs';
import {finalize, takeUntil} from 'rxjs/operators';
import {manualReload, reload} from '../core/actions';
import {TBServerDataSource} from '../webapp_data_source/tb_server_data_source';

/** One backend rescan and one refetch for simultaneous timer, button or key requests. */
@Injectable({providedIn: 'root'})
export class ReloadService {
  private readonly scanning = new BehaviorSubject(false);
  private readonly scanFailed = new BehaviorSubject(false);
  readonly scanning$ = this.scanning.asObservable();
  readonly scanFailed$ = this.scanFailed.asObservable();

  constructor(
    private readonly store: Store,
    @Optional() private readonly source: TBServerDataSource | null
  ) {}

  request(
    mode: 'manual' | 'auto' = 'manual',
    cancel$: Observable<void> = NEVER
  ) {
    if (this.scanning.value) return;
    this.scanning.next(true);
    // Embedded dashboards may only provide the plugin's data source.
    const scan$ = this.source?.requestBackendReload() ?? of(undefined);
    scan$
      .pipe(
        takeUntil(cancel$),
        finalize(() => this.scanning.next(false))
      )
      .subscribe({
        next: () => {
          this.scanFailed.next(false);
          this.store.dispatch(mode === 'manual' ? manualReload() : reload());
        },
        error: () => {
          this.scanFailed.next(true);
          // A failing rescan endpoint must not freeze automatic snapshot reads.
          if (mode === 'auto') this.store.dispatch(reload());
        },
      });
  }
}
