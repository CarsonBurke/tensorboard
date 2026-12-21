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
import {ScrollingModule} from '@angular/cdk/scrolling';
import {NO_ERRORS_SCHEMA} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {provideMockActions} from '@ngrx/effects/testing';
import {Action, Store} from '@ngrx/store';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {Subject} from 'rxjs';
import {buildNavigatedAction} from '../../../app_routing/testing';
import {State} from '../../../app_state';
import {manualReload} from '../../../core/actions';
import {
  fetchRunsSucceeded,
  runSelectorRegexFilterChanged,
} from '../../../runs/actions';
import {
  getDashboardRuns,
  getNonEmptyCardIdsWithMetadata,
  getRunCatalog,
} from '../../../selectors';
import {buildMockState} from '../../../testing/utils';
import {metricsTagFilterChanged, scalarPinPatternChanged} from '../../actions';
import {PluginType} from '../../types';
import {CommandsComponent, CommandsDialog} from './commands_component';
import {MainViewComponent} from './main_view_component';
import {MainViewContainer} from './main_view_container';

describe('Time Series commands', () => {
  let store: MockStore<State>;
  let actions: Subject<Action>;
  let dialog: MatDialog;

  beforeEach(async () => {
    actions = new Subject<Action>();
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, NoopAnimationsModule, ScrollingModule],
      declarations: [
        MainViewComponent,
        MainViewContainer,
        CommandsComponent,
        CommandsDialog,
      ],
      providers: [
        provideMockStore({initialState: buildMockState()}),
        provideMockActions(actions),
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    store = TestBed.inject(Store) as MockStore<State>;
    store.overrideSelector(getDashboardRuns, []);
    store.overrideSelector(getNonEmptyCardIdsWithMetadata, [
      {
        tag: 'train/loss.1',
        cardId: 'loss',
        runId: null,
        plugin: PluginType.SCALARS,
      },
    ]);
    dialog = TestBed.inject(MatDialog);
  });

  afterEach(() => {
    dialog.closeAll();
    store.resetSelectors();
    actions.complete();
  });

  it('shows help, respects editing and does not reopen over a dialog', () => {
    const fixture = TestBed.createComponent(MainViewContainer);
    fixture.detectChanges();
    const input = document.createElement('input');
    fixture.nativeElement.appendChild(input);
    input.dispatchEvent(
      new KeyboardEvent('keydown', {key: '?', bubbles: true})
    );
    expect(dialog.openDialogs.length).toBe(0);
    document.dispatchEvent(new KeyboardEvent('keydown', {key: '?'}));
    expect(dialog.openDialogs.length).toBe(1);
    expect(dialog.openDialogs[0].componentInstance.page).toBe('help');
    document.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'k', ctrlKey: true})
    );
    expect(dialog.openDialogs.length).toBe(1);
  });

  it('opens from the keyboard and searches for a literal metric, including punctuation', async () => {
    const dispatch = spyOn(store, 'dispatch');
    const fixture = TestBed.createComponent(MainViewContainer);
    fixture.detectChanges();
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      cancelable: true,
    });
    document.dispatchEvent(event);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(event.defaultPrevented).toBeTrue();
    const input = document.querySelector<HTMLInputElement>(
      'metrics-commands-dialog input'
    )!;
    input.value = 'loss.1';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown'}));
    expect(dialog.openDialogs[0].componentInstance.active).toBe(1);
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowUp'}));
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    expect(dispatch).toHaveBeenCalledWith(
      metricsTagFilterChanged({tagFilter: '^train/loss\\.1$'})
    );
  });

  it('keeps invalid pin expressions out of the store', async () => {
    const dispatch = spyOn(store, 'dispatch');
    const fixture = TestBed.createComponent(CommandsComponent);
    fixture.detectChanges();
    fixture.componentInstance.open('pins');
    await fixture.whenStable();
    const input = document.querySelector<HTMLInputElement>(
      'metrics-commands-dialog input'
    )!;
    for (const pattern of ['[', 'loss$']) {
      input.value = pattern;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    }
    expect(dispatch).toHaveBeenCalledOnceWith(
      scalarPinPatternChanged({pattern: 'loss$'})
    );
  });

  it('uses catalog totals across pages and drops the count on a filter change', () => {
    store.overrideSelector(getRunCatalog, {
      offset: 0,
      runIds: ['a'],
      totals: {exp: 50},
    });
    const fixture = TestBed.createComponent(CommandsComponent);
    fixture.detectChanges();
    actions.next(manualReload());
    actions.next(
      buildNavigatedAction({beforeNamespaceId: 'a', afterNamespaceId: 'a'})
    );
    actions.next(
      fetchRunsSucceeded({
        experimentIds: ['exp'],
        runsForAllExperiments: [],
        newRuns: {},
        catalog: {offset: 10, runIds: ['b'], totals: {exp: 52}},
      })
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('+2 runs');
    actions.next(runSelectorRegexFilterChanged({regexString: 'foo'}));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('+2 runs');
  });
});
