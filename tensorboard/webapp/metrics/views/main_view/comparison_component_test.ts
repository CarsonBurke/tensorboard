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
import {fakeAsync, TestBed, tick} from '@angular/core/testing';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {State} from '../../../app_state';
import {getRunDisplayNames} from '../../../runs/store/runs_selectors';
import {buildRun} from '../../../runs/store/testing';
import {buildMockState} from '../../../testing/utils';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {cardVisibilityChanged} from '../../actions';
import {buildScalarStepData, createCardMetadata} from '../../testing';
import {getFilteredRenderableRuns} from './common_selectors';
import {ComparisonComponent} from './comparison_component';

describe('ComparisonComponent', () => {
  let store: MockStore<State>;
  let sync: ChartSyncService;

  beforeEach(async () => {
    const initialState = buildMockState({
      metrics: {
        cardToPinnedCopy: new Map([['card', 'pin']]),
        cardMetadataMap: {pin: createCardMetadata()},
        timeSeriesData: {
          histograms: {},
          images: {},
          scalars: {
            tagA: {
              runToLoadState: {},
              runToSeries: {
                a: [
                  buildScalarStepData({step: 2, value: 5}),
                  buildScalarStepData({step: 4, value: 7}),
                ],
                b: [buildScalarStepData({step: 2, value: 3})],
              },
            },
          },
        },
      },
    });
    await TestBed.configureTestingModule({
      declarations: [ComparisonComponent],
      providers: [provideMockStore({initialState})],
    }).compileComponents();
    store = TestBed.inject(MockStore);
    sync = TestBed.inject(ChartSyncService);
    store.overrideSelector(
      getRunDisplayNames,
      new Map([
        ['a', 'Alpha'],
        ['b', 'Beta'],
      ])
    );
    store.overrideSelector(
      getFilteredRenderableRuns,
      ['a', 'b', 'c'].map((id) => ({
        run: buildRun({id}),
        selected: id !== 'c',
        runColor: 'red',
        experimentName: '',
        experimentAlias: {aliasText: '', aliasNumber: 1},
        hparams: new Map(),
        metrics: new Map(),
      }))
    );
  });

  afterEach(() => store.resetSelectors());

  it('compares selected runs, tracks frozen steps and releases the pin and highlight', fakeAsync(() => {
    const dispatch: jasmine.Spy = spyOn(store, 'dispatch');
    const fixture = TestBed.createComponent(ComparisonComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.query.step).toBe(2);
    expect(component.rows.map((row) => row.name)).toEqual(['Alpha', 'Beta']);
    const visibility = dispatch.calls.first().args[0] as ReturnType<
      typeof cardVisibilityChanged
    >;
    expect(visibility.enteredCards.map((card) => card.cardId)).toEqual(['pin']);
    fixture.nativeElement.querySelector('.star').click();
    expect(sync.baselineRunId$.value).toBe('a');
    expect(component.rows[1].cells[0].delta).toBe(-2);
    sync.frozenStep$.next(4);
    expect(component.rows[1].cells[0].value).toBeNull();
    expect(component.rows[1].cells[0].delta).toBeNull();
    fixture.nativeElement.querySelector('.run').click();
    expect(sync.highlightedRunId$.value).toBe('a');
    sync.setHighlightedRunId('b');
    expect(sync.highlightedRunId$.value).toBe('b');
    sync.clearHighlightedRunId('b');
    expect(sync.highlightedRunId$.value).toBe('a');
    sync.setHighlightedRunId('b');
    fixture.destroy();
    expect(sync.getFocusedRunId()).toBeNull();
    expect(sync.highlightedRunId$.value).toBe('b');
    sync.clearHighlightedRunId('b');
    expect(sync.highlightedRunId$.value).toBeNull();
    expect(dispatch).toHaveBeenCalledWith(
      cardVisibilityChanged({
        enteredCards: [],
        exitedCards: visibility.enteredCards,
      })
    );
  }));
});
