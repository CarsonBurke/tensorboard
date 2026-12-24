/* Copyright 2020 The TensorFlow Authors. All Rights Reserved.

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
import {DOCUMENT} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Inject,
  NgZone,
  OnDestroy,
  OnInit,
} from '@angular/core';
import {Store} from '@ngrx/store';
import {fromEvent, Subject} from 'rxjs';
import {filter, take, takeUntil, withLatestFrom} from 'rxjs/operators';
import {State} from '../../app_state';
import {manualReload, sideBarToggled} from '../../core/actions';
import {
  getRunsTableFullScreen,
  getSideBarWidthInPercent,
} from '../../core/store/core_selectors';
import {runGroupActivated} from '../../runs/actions';
import {getSavedRunGroups} from '../../runs/store/runs_selectors';
import {
  getTypingTarget,
  isElementShown,
  isShortcutKeyDown,
} from '../../util/keyboard_shortcuts';

@Component({
  standalone: false,
  selector: 'metrics-dashboard',
  template: `
    <tb-dashboard-layout>
      <runs-selector sidebar></runs-selector>
      <metrics-main-view
        main
        *ngIf="!(runsTableFullScreen$ | async)"
      ></metrics-main-view>
    </tb-dashboard-layout>
  `,
  styleUrls: ['metrics_container.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MetricsDashboardContainer implements OnInit, OnDestroy {
  runsTableFullScreen$;
  private readonly ngUnsubscribe = new Subject<void>();

  constructor(
    readonly store: Store<State>,
    private readonly ngZone: NgZone,
    private readonly hostRef: ElementRef<HTMLElement>,
    @Inject(DOCUMENT) private readonly document: Document
  ) {
    this.runsTableFullScreen$ = this.store.select(getRunsTableFullScreen);
  }

  ngOnInit() {
    // The main view, which has the shortcuts for charts, is gone while the runs
    // table takes the full screen. These work then too.
    this.ngZone.runOutsideAngular(() => {
      fromEvent<KeyboardEvent>(this.document, 'keydown')
        .pipe(
          takeUntil(this.ngUnsubscribe),
          filter(
            (event) =>
              isShortcutKeyDown(event, this.document) &&
              !getTypingTarget(event) &&
              isElementShown(this.hostRef.nativeElement)
          ),
          withLatestFrom(
            this.store.select(getSideBarWidthInPercent),
            this.runsTableFullScreen$
          )
        )
        .subscribe(([event, sideBarWidth, isFullScreen]) => {
          this.handleShortcut(event, sideBarWidth === 0 && !isFullScreen);
        });
    });
  }

  ngOnDestroy() {
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  private handleShortcut(event: KeyboardEvent, isSideBarHidden: boolean) {
    switch (event.key) {
      case '[':
        event.preventDefault();
        this.ngZone.run(() => this.store.dispatch(sideBarToggled()));
        break;
      case 'f': {
        if (event.shiftKey) break;
        event.preventDefault();
        if (isSideBarHidden) {
          // Leaving the zone renders the side bar, and with it the filter.
          this.ngZone.run(() => this.store.dispatch(sideBarToggled()));
        }
        const runInput =
          this.hostRef.nativeElement.querySelector<HTMLInputElement>(
            'runs-data-table .run-filter input'
          );
        runInput?.focus();
        runInput?.select();
        break;
      }
      case 'r':
        if (event.shiftKey) break;
        event.preventDefault();
        this.ngZone.run(() => this.store.dispatch(manualReload()));
        break;
      default:
        if (/^[0-9]$/.test(event.key)) {
          event.preventDefault();
          this.ngZone.run(() => this.activateRunGroup(Number(event.key)));
        }
        break;
    }
  }

  /** Switches to the group at the 1-based position, or with 0 to no group. */
  private activateRunGroup(position: number) {
    this.store
      .select(getSavedRunGroups)
      .pipe(take(1))
      .subscribe((groups) => {
        const group = groups[position - 1];
        if (group || position === 0) {
          this.store.dispatch(runGroupActivated({groupId: group?.id ?? null}));
        }
      });
  }
}
