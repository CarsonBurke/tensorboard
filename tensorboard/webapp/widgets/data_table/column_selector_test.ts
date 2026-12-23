/* Copyright 2023 The TensorFlow Authors. All Rights Reserved.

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
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {MatIconTestingModule} from '../../testing/mat_icon_module';
import {DataLoadState} from '../../types/data';
import {ColumnSelectorComponent} from './column_selector_component';
import {ColumnHeader, ColumnHeaderType} from './types';

const LEARNING_RATE: ColumnHeader = {
  type: ColumnHeaderType.HPARAM,
  name: 'lr',
  displayName: 'Learning Rate',
  enabled: true,
};

const BATCH_SIZE: ColumnHeader = {
  type: ColumnHeaderType.HPARAM,
  name: 'batch_size',
  displayName: 'Batch Size',
  enabled: false,
  tags: ['tag1', 'tag2'],
};

const EPISODIC_RETURN: ColumnHeader = {
  type: ColumnHeaderType.RUN_METRIC,
  name: 'metric:charts/episodic_return',
  fullName: 'charts/episodic_return',
  displayName: 'episodic_return',
  enabled: false,
};

describe('column selector', () => {
  let fixture: ComponentFixture<ColumnSelectorComponent>;
  let toggled: string[];
  let searches: string[];

  function setInputs(inputs: Partial<ColumnSelectorComponent>) {
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const texts = (css: string) =>
    fixture.debugElement
      .queryAll(By.css(css))
      .map(({nativeElement}) => nativeElement.textContent.trim());

  const getInput = (): HTMLInputElement =>
    fixture.debugElement.query(By.css('input')).nativeElement;

  function search(text: string) {
    getInput().value = text;
    getInput().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function press(key: string) {
    const event = new KeyboardEvent('keydown', {key, cancelable: true});
    getInput().dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  beforeEach(fakeAsync(() => {
    TestBed.configureTestingModule({
      declarations: [ColumnSelectorComponent],
      imports: [MatIconTestingModule],
    });
    fixture = TestBed.createComponent(ColumnSelectorComponent);
    toggled = [];
    searches = [];
    fixture.componentInstance.columnToggled.subscribe(({name}) =>
      toggled.push(name)
    );
    fixture.componentInstance.searchChanged.subscribe((query) =>
      searches.push(query)
    );
    setInputs({
      selectableColumns: [LEARNING_RATE, BATCH_SIZE, EPISODIC_RETURN],
    });
    tick();
  }));

  it('focuses the search and asks for columns on opening', () => {
    expect(document.activeElement).toBe(getInput());
    expect(searches).toEqual(['']);
  });

  it('lists metrics before hyperparameters', () => {
    expect(texts('.title')).toEqual([
      'Metrics, latest value',
      'Hyperparameters',
    ]);
    expect(texts('.option .name')).toEqual([
      'charts/episodic_return',
      'Learning Rate',
      'Batch Size',
    ]);
    expect(texts('.prefix')).toEqual(['charts/', '', '']);
  });

  it('marks the columns that are in use', () => {
    const selected = fixture.debugElement
      .queryAll(By.css('.option'))
      .map(({nativeElement}) => nativeElement.getAttribute('aria-selected'));
    expect(selected).toEqual(['false', 'true', 'false']);
    expect(fixture.debugElement.queryAll(By.css('.checked')).length).toBe(1);
  });

  it('toggles a column when it is clicked', () => {
    const [, learningRate, batchSize] = fixture.debugElement.queryAll(
      By.css('.option')
    );
    learningRate.nativeElement.click();
    batchSize.nativeElement.click();
    expect(toggled).toEqual(['lr', 'batch_size']);
  });

  it('says how many metrics are not listed', () => {
    expect(texts('.note')).toEqual([]);
    setInputs({numMetricsFound: 1235});
    expect(texts('.note')).toEqual(['1,234 more. Search to find them.']);
    setInputs({numMetricsFound: 1});
    expect(texts('.note')).toEqual([]);
  });

  it('tells a search that is running or failed from one without results', () => {
    setInputs({
      selectableColumns: [],
      metricSearchState: DataLoadState.LOADING,
    });
    search('x');
    expect(texts('.note')).toEqual(['Searching…']);
    expect(texts('[role=status]')).toEqual(['Searching…']);
    expect(getInput().hasAttribute('aria-activedescendant')).toBeFalse();
    setInputs({metricSearchState: DataLoadState.FAILED});
    expect(texts('.note')).toEqual(['The search for metrics failed.']);
    expect(texts('[role=status]')).toEqual(['The search for metrics failed.']);
    setInputs({metricSearchState: DataLoadState.LOADED});
    expect(texts('.note')).toEqual(['Nothing matches.']);
    expect(texts('[role=status]')).toEqual(['Nothing matches.']);
  });

  it('keeps a metric that is only listed for being in use after turning it off', () => {
    const [first, second] = ['first', 'second'].map((displayName) => ({
      ...EPISODIC_RETURN,
      name: `metric:${displayName}`,
      fullName: displayName,
      displayName,
      enabled: true,
    }));
    setInputs({
      selectableColumns: [EPISODIC_RETURN, first, second, LEARNING_RATE],
    });
    press('ArrowDown');
    press('Enter');
    setInputs({selectableColumns: [EPISODIC_RETURN, second, LEARNING_RATE]});

    expect(texts('.option .name')).toEqual([
      'charts/episodic_return',
      'first',
      'second',
      'Learning Rate',
    ]);
    expect(texts('.active .name')).toEqual(['first']);
    expect(texts('.option[aria-selected=false] .name')).toEqual([
      'charts/episodic_return',
      'first',
    ]);
    press('Enter');
    expect(toggled).toEqual(['metric:first', 'metric:first']);

    search('s');
    expect(texts('.option .name')).toEqual([
      'charts/episodic_return',
      'second',
    ]);
  });

  it('says so when there is nothing to list', () => {
    setInputs({selectableColumns: []});
    expect(texts('.note')).toEqual(['No metrics or hyperparameters.']);
    search('x');
    expect(texts('.note')).toEqual(['Nothing matches.']);
    expect(press('Enter').defaultPrevented).toBeTrue();
    expect(toggled).toEqual([]);
  });

  describe('search', () => {
    it('matches the name, the full name, and the title', () => {
      search('LR');
      expect(texts('.option .name')).toEqual(['Learning Rate']);
      search('batch s');
      expect(texts('.option .name')).toEqual(['Batch Size']);
      search('charts/ep');
      expect(texts('.option .name')).toEqual(['charts/episodic_return']);
      expect(searches).toEqual(['', 'LR', 'batch s', 'charts/ep']);
    });

    it('starts from the first match', () => {
      press('ArrowDown');
      press('ArrowDown');
      search('a');
      expect(texts('.active .name')).toEqual(['charts/episodic_return']);
    });
  });

  describe('keyboard', () => {
    it('moves with the arrows, across sections and within the list', () => {
      const visited: string[] = [];
      for (const key of [
        'ArrowUp',
        'ArrowDown',
        'ArrowDown',
        'ArrowDown',
        'ArrowUp',
      ]) {
        expect(press(key).defaultPrevented).toBeTrue();
        visited.push(texts('.active .name')[0]);
      }
      expect(visited).toEqual([
        'charts/episodic_return',
        'Learning Rate',
        'Batch Size',
        'Batch Size',
        'Learning Rate',
      ]);
      const active = fixture.debugElement.query(By.css('.active'));
      expect(getInput().getAttribute('aria-activedescendant')).toBe(
        active.nativeElement.id
      );
    });

    it('toggles the active column with enter', () => {
      press('ArrowDown');
      press('Enter');
      expect(toggled).toEqual(['lr']);
    });

    it('leaves other keys to the search field', () => {
      expect(press('ArrowLeft').defaultPrevented).toBeFalse();
    });

    it('stays on a column when others come and go', () => {
      press('ArrowDown');
      setInputs({selectableColumns: [LEARNING_RATE, BATCH_SIZE]});
      expect(texts('.active .name')).toEqual(['Learning Rate']);
      setInputs({
        selectableColumns: [EPISODIC_RETURN, LEARNING_RATE, BATCH_SIZE],
      });
      expect(texts('.active .name')).toEqual(['Learning Rate']);
      setInputs({selectableColumns: [EPISODIC_RETURN, BATCH_SIZE]});
      expect(texts('.active .name')).toEqual(['charts/episodic_return']);
    });
  });

  it('renders tags', () => {
    expect(texts('.tag')).toEqual(['tag1', 'tag2']);
  });

  it('offers to load all hyperparameters when some are missing', () => {
    const loadAllColumns = jasmine.createSpy();
    fixture.componentInstance.loadAllColumns.subscribe(loadAllColumns);
    expect(texts('.load-more-columns')).toEqual([]);

    setInputs({hasMoreColumnsToLoad: true, numColumnsLoaded: 1000});
    expect(texts('.load-more-columns')[0]).toContain(
      'Only 1,000 hyperparameters are loaded'
    );
    fixture.debugElement
      .query(By.css('.load-more-columns button'))
      .nativeElement.click();
    expect(loadAllColumns).toHaveBeenCalledTimes(1);
  });
});
