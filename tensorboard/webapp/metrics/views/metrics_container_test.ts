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
import {NO_ERRORS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {Action, Store} from '@ngrx/store';
import {MockStore} from '@ngrx/store/testing';
import {State} from '../../app_state';
import {runGroupActivated} from '../../runs/actions';
import {getSavedRunGroups} from '../../runs/store/runs_selectors';
import {RunsSelectorContainer} from '../../runs/views/runs_selector/runs_selector_container';
import {provideMockTbStore} from '../../testing/utils';
import {MetricsDashboardContainer} from './metrics_container';
import {LayoutModule} from '../../core';
import {manualReload, sideBarToggled} from '../../core/actions';
import {
  getRunsTableFullScreen,
  getSideBarWidthInPercent,
} from '../../core/store/core_selectors';
import {MatIconTestingModule} from '../../testing/mat_icon_module';
import {MainViewContainer} from './main_view/main_view_container';

describe('metrics view', () => {
  let store: MockStore<State>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LayoutModule, MatIconTestingModule],
      declarations: [MetricsDashboardContainer, RunsSelectorContainer],
      providers: [provideMockTbStore()],
      // Ignore errors from components that are out-of-scope for this test:
      // 'runs-selector'.
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(RunsSelectorContainer, {
        set: {
          template: `<runs-data-table
            ><div class="run-filter"><input /></div
          ></runs-data-table>`,
        },
      })
      .compileComponents();

    store = TestBed.inject<Store<State>>(Store) as MockStore<State>;
    store.overrideSelector(getSideBarWidthInPercent, 20);
  });

  afterEach(() => {
    store.resetSelectors();
  });

  it('renders', () => {
    const fixture = TestBed.createComponent(MetricsDashboardContainer);
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('runs-selector'))).not.toBeNull();
  });

  it('hides main view when the runs table is full screen is true', () => {
    store.overrideSelector(getRunsTableFullScreen, true);
    const fixture = TestBed.createComponent(MetricsDashboardContainer);
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.directive(MainViewContainer))
    ).toBeNull();
  });

  describe('keyboard shortcuts', () => {
    let fixture: ComponentFixture<MetricsDashboardContainer>;
    let dispatched: Action[];

    function open(sideBarWidth: number, isFullScreen: boolean) {
      store.overrideSelector(getSideBarWidthInPercent, sideBarWidth);
      store.overrideSelector(getRunsTableFullScreen, isFullScreen);
      fixture = TestBed.createComponent(MetricsDashboardContainer);
      fixture.autoDetectChanges();
      dispatched = [];
      (spyOn(store, 'dispatch') as jasmine.Spy).and.callFake(
        (action: Action) => {
          dispatched.push(action);
          if (action.type === sideBarToggled.type) {
            store.overrideSelector(getSideBarWidthInPercent, 20);
            store.refreshState();
          }
        }
      );
    }

    function press(key: string, init: KeyboardEventInit = {}) {
      document.dispatchEvent(new KeyboardEvent('keydown', {key, ...init}));
    }

    function getRunFilter(): HTMLInputElement | null {
      return fixture.nativeElement.querySelector('.run-filter input');
    }

    afterEach(() => {
      fixture.destroy();
    });

    for (const isFullScreen of [false, true]) {
      it(`work when the runs table full screen is ${isFullScreen}`, () => {
        open(20, isFullScreen);
        press('[');
        press('r');
        expect(dispatched).toEqual([sideBarToggled(), manualReload()]);

        press('f');
        expect(document.activeElement).toBe(getRunFilter());
        expect(dispatched.length).toBe(2);
      });

      it(`switch run groups when the full screen is ${isFullScreen}`, () => {
        store.overrideSelector(
          getSavedRunGroups,
          ['7', '9'].map((id) => ({
            id,
            name: '',
            regex: id,
            isLive: true,
            runIds: [],
          }))
        );
        open(20, isFullScreen);
        for (const key of ['2', '0', '3']) {
          press(key);
        }
        expect(dispatched).toEqual([
          runGroupActivated({groupId: '9'}),
          runGroupActivated({groupId: null}),
        ]);
      });
    }

    it('show the side bar to filter runs in it', () => {
      open(0, false);
      expect(getRunFilter()).toBeNull();

      press('f');
      expect(dispatched).toEqual([sideBarToggled()]);
      expect(getRunFilter()).not.toBeNull();
      expect(document.activeElement).toBe(getRunFilter());
    });

    it('do not hide a full screen runs table to filter runs in it', () => {
      open(0, true);
      press('f');
      expect(dispatched).toEqual([]);
      expect(document.activeElement).toBe(getRunFilter());
    });

    it('accept a bracket that is typed with shift', () => {
      open(20, false);
      press('[', {shiftKey: true});
      expect(dispatched).toEqual([sideBarToggled()]);
    });

    it('are ignored with a modifier and in an inactive dashboard', () => {
      open(20, false);
      press('r', {ctrlKey: true});
      fixture.nativeElement.style.visibility = 'hidden';
      press('r');
      expect(dispatched).toEqual([]);
    });
  });
});
