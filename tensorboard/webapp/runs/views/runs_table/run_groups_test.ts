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
import {OverlayContainer} from '@angular/cdk/overlay';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatMenuModule} from '@angular/material/menu';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {Action, Store} from '@ngrx/store';
import {MockStore} from '@ngrx/store/testing';
import {State} from '../../../app_state';
import {
  getActiveRunGroupId,
  getRunSelectorRegexFilter,
  getSavedRunGroups,
} from '../../../selectors';
import {MatIconTestingModule} from '../../../testing/mat_icon_module';
import {provideMockTbStore} from '../../../testing/utils';
import {
  runGroupActivated,
  runGroupDeleted,
  runGroupEdited,
  runGroupSaved,
} from '../../actions';
import {SavedRunGroup} from '../../types';
import {RunGroupsComponent} from './run_groups_component';
import {RunGroupsContainer} from './run_groups_container';

const GROUPS: SavedRunGroup[] = [
  {id: '1', name: '', regex: 'ppo', isLive: true, runIds: ['a', 'b']},
  {id: '2', name: 'Mine', regex: 'sac', isLive: false, runIds: ['c']},
];

describe('run groups', () => {
  let store: MockStore<State>;
  let dispatched: Action[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatIconTestingModule, MatMenuModule, NoopAnimationsModule],
      declarations: [RunGroupsComponent, RunGroupsContainer],
      providers: [provideMockTbStore()],
    }).compileComponents();
    store = TestBed.inject<Store<State>>(Store) as MockStore<State>;
    dispatched = [];
    (spyOn(store, 'dispatch') as jasmine.Spy).and.callFake((action: Action) => {
      dispatched.push(action);
    });
  });

  afterEach(() => {
    store?.resetSelectors();
  });

  function create(
    groups = GROUPS,
    activeId: string | null = '2',
    filter = ''
  ): ComponentFixture<RunGroupsContainer> {
    store.overrideSelector(getSavedRunGroups, groups);
    store.overrideSelector(getActiveRunGroupId, activeId);
    store.overrideSelector(getRunSelectorRegexFilter, filter);
    store.refreshState();
    const fixture = TestBed.createComponent(RunGroupsContainer);
    fixture.detectChanges();
    return fixture;
  }

  function query<T extends HTMLElement>(
    fixture: ComponentFixture<RunGroupsContainer>,
    selector: string
  ): T[] {
    return [...fixture.nativeElement.querySelectorAll(selector)];
  }

  function openMenuItem(
    fixture: ComponentFixture<RunGroupsContainer>,
    selector: string
  ) {
    query(fixture, '.menu')[1].click();
    fixture.detectChanges();
    const overlay = TestBed.inject(OverlayContainer).getContainerElement();
    overlay.querySelector<HTMLElement>(selector)!.click();
    fixture.detectChanges();
  }

  it('shows nothing without groups and a filter', () => {
    const fixture = create([], null);
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });

  it('switches between groups and leaves the active one', () => {
    const fixture = create();
    const buttons = query(fixture, '.activate');
    expect(buttons.map((el) => el.textContent!.trim())).toEqual([
      'ppo2',
      'Mine1',
    ]);
    expect(buttons.map((el) => el.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
    ]);
    buttons[0].click();
    buttons[1].click();
    expect(dispatched).toEqual([
      runGroupActivated({groupId: '1'}),
      runGroupActivated({groupId: null}),
    ]);
  });

  it('offers to save only a valid filter that is not saved yet', () => {
    for (const filter of ['', '(', 'ppo']) {
      expect(query(create(GROUPS, null, filter), '.save')).toEqual([]);
    }
    query(create(GROUPS, null, 'td3'), '.save')[0].click();
    expect(dispatched).toEqual([runGroupSaved()]);
  });

  it('edits the name and the filter in place', () => {
    const fixture = create();
    openMenuItem(fixture, '.edit-group');
    const [name] = query<HTMLInputElement>(fixture, '.name-input');
    const [regex] = query<HTMLInputElement>(fixture, '.regex-input');
    expect([name.value, regex.value]).toEqual(['Mine', 'sac']);
    expect(document.activeElement).toBe(name);

    regex.value = '(';
    regex.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const [save] = query<HTMLButtonElement>(fixture, '.save-edit');
    expect(save.disabled).toBe(true);

    name.value = ' SAC ';
    regex.value = 'sac_';
    regex.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    save.click();
    fixture.detectChanges();
    expect(dispatched).toEqual([
      runGroupEdited({groupId: '2', name: 'SAC', regex: 'sac_'}),
    ]);
    expect(query(fixture, '.editor')).toEqual([]);
  });

  it('cancels an edit with Escape', () => {
    const fixture = create();
    openMenuItem(fixture, '.edit-group');
    query(fixture, '.name-input')[0].dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})
    );
    fixture.detectChanges();
    expect(query(fixture, '.editor')).toEqual([]);
    expect(document.activeElement).toBe(query(fixture, 'button.menu')[1]);
    expect(dispatched).toEqual([]);
  });

  it('deletes a group', () => {
    openMenuItem(create(), '.delete-group');
    expect(dispatched).toEqual([runGroupDeleted({groupId: '2'})]);
  });
});
