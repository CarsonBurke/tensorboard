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
  ChangeDetectionStrategy,
  Component,
  Input,
  NO_ERRORS_SCHEMA,
  SimpleChange,
  ViewChild,
} from '@angular/core';
import {fakeAsync, TestBed, tick} from '@angular/core/testing';
import {MatButtonModule} from '@angular/material/button';
import {MatCheckboxModule} from '@angular/material/checkbox';
import {MatMenuModule} from '@angular/material/menu';
import {MatTooltip} from '@angular/material/tooltip';
import {By} from '@angular/platform-browser';
import {sendKeys} from '../../../testing/dom';
import {MatIconTestingModule} from '../../../testing/mat_icon_module';
import {ContentCellComponent} from '../../../widgets/data_table/content_cell_component';
import {DataTableComponent} from '../../../widgets/data_table/data_table_component';
import {DataTableModule} from '../../../widgets/data_table/data_table_module';
import {HeaderCellComponent} from '../../../widgets/data_table/header_cell_component';
import {
  ColumnHeader,
  ColumnHeaderType,
  SortingInfo,
  SortingOrder,
  TableData,
} from '../../../widgets/data_table/types';
import {FilterInputModule} from '../../../widgets/filter_input/filter_input_module';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import {createRunMetricHeader} from '../../types';
import {RunNamePartsPipe} from './run_name_pipe';
import {RunsDataTable} from './runs_data_table';
import {RUN_START_TIME_SORT_KEY} from './sorting_utils';

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false,
  selector: 'testable-comp',
  template: `
    <runs-data-table
      [data]="data"
      [headers]="headers"
      [sortingInfo]="sortingInfo"
      [scrollTop]="scrollTop"
      [viewportHeight]="viewportHeight"
      [regexFilter]="regexFilter"
      [catalog]="catalog"
      (sortDataBy)="sortDataBy($event)"
      (orderColumns)="orderColumns($event)"
      (onSelectionToggle)="onSelectionToggle($event)"
      (onRangeSelectionToggle)="onRangeSelectionToggle($event)"
      (onAllSelectionToggle)="onAllSelectionToggle($event)"
      (onRegexFilterChange)="onRegexFilterChange($event)"
      (onOnlyRunSelected)="onOnlyRunSelected($event)"
    ></runs-data-table>
  `,
})
class TestableComponent {
  @ViewChild('RunsDataTable')
  dataTable!: RunsDataTable;

  @Input() headers!: ColumnHeader[];
  @Input() data!: TableData[];
  @Input() sortingInfo!: SortingInfo;
  @Input() scrollTop = 0;
  @Input() viewportHeight = 0;
  @Input() regexFilter = '';
  @Input() catalog: RunsDataTable['catalog'] = null;

  @Input() onSelectionToggle!: (runId: string) => void;
  @Input() onRangeSelectionToggle: (runIds: string[]) => void = () => {};
  @Input() onAllSelectionToggle!: (runIds: string[]) => void;
  @Input() onRegexFilterChange!: (regex: string) => void;
  @Input() onOnlyRunSelected!: (runId: string) => void;

  sortDataBy(_sortingInfo: SortingInfo) {}
  orderColumns(_event: unknown) {}
}

describe('runs_data_table', () => {
  let sortDataBySpy: jasmine.Spy;
  let onSelectionToggleSpy: jasmine.Spy;
  let onAllSelectionToggleSpy: jasmine.Spy;
  let onOnlyRunSelectedSpy: jasmine.Spy;
  let onRegexFilterChangeSpy: jasmine.Spy;
  function createComponent(input: {
    data?: TableData[];
    headers?: ColumnHeader[];
    sortingInfo?: SortingInfo;
    scrollTop?: number;
    viewportHeight?: number;
  }) {
    const fixture = TestBed.createComponent(TestableComponent);
    fixture.componentInstance.data = input.data || [
      {id: 'runid', run: 'run name'},
    ];
    fixture.componentInstance.scrollTop = input.scrollTop || 0;
    fixture.componentInstance.viewportHeight = input.viewportHeight || 0;

    fixture.componentInstance.headers = input.headers || [
      {
        name: 'run',
        type: ColumnHeaderType.RUN,
        displayName: 'Run',
        enabled: true,
      },
      {
        name: 'disabled_header',
        type: ColumnHeaderType.MAX_VALUE,
        displayName: 'disabled',
        enabled: false,
      },
      {
        name: 'other_header',
        type: ColumnHeaderType.HPARAM,
        displayName: 'Display This',
        enabled: true,
      },
    ];

    fixture.componentInstance.sortingInfo = input.sortingInfo || {
      name: 'test',
      order: SortingOrder.ASCENDING,
    };

    onSelectionToggleSpy = jasmine.createSpy();
    fixture.componentInstance.onSelectionToggle = onSelectionToggleSpy;

    onAllSelectionToggleSpy = jasmine.createSpy();
    fixture.componentInstance.onAllSelectionToggle = onAllSelectionToggleSpy;

    onOnlyRunSelectedSpy = jasmine.createSpy();
    fixture.componentInstance.onOnlyRunSelected = onOnlyRunSelectedSpy;

    onRegexFilterChangeSpy = jasmine.createSpy();
    fixture.componentInstance.onRegexFilterChange = onRegexFilterChangeSpy;

    sortDataBySpy = spyOn(fixture.componentInstance, 'sortDataBy');

    fixture.detectChanges();
    return fixture;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        DataTableModule,
        FilterInputModule,
        MatIconTestingModule,
        MatButtonModule,
        MatCheckboxModule,
        MatMenuModule,
      ],
      declarations: [TestableComponent, RunsDataTable, RunNamePartsPipe],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
  });

  afterAll(() => {
    // These elements are being left in the dom from the tooltip. Removing them
    // to prevent them from affecting other tests.
    document
      .querySelectorAll('.cdk-describedby-message-container')
      .forEach((el) => {
        el.remove();
      });
  });

  it('renders', () => {
    const fixture = createComponent({});
    expect(
      fixture.debugElement.query(By.directive(RunsDataTable))
    ).toBeTruthy();
  });

  it('projects headers plus color and selected column', () => {
    const fixture = createComponent({});
    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );
    const headers = dataTable.queryAll(By.directive(HeaderCellComponent));

    expect(headers.length).toBe(5);
    expect(headers[0].componentInstance.header.name).toEqual('selected');
    expect(headers[1].componentInstance.header.name).toEqual('color');
    expect(headers[2].componentInstance.header.name).toEqual('run');
    expect(headers[3].componentInstance.header.name).toEqual('disabled_header');
    expect(headers[4].componentInstance.header.name).toEqual('other_header');
  });

  it('shows the values of metrics and hparams, formatted', () => {
    const metric = createRunMetricHeader('losses/value_loss');
    const hparam = {
      name: 'learning_rate',
      type: ColumnHeaderType.HPARAM,
      displayName: 'learning_rate',
      enabled: true,
      tags: ['differs'],
    };
    const run = {
      name: 'run',
      type: ColumnHeaderType.RUN,
      displayName: 'Run',
      enabled: true,
    };
    const fixture = createComponent({
      headers: [run, metric, hparam],
      data: [
        {id: '1', run: 'a', [metric.name]: 1234.5678, learning_rate: 3e-5},
        {id: '2', run: 'b', learning_rate: 'auto'},
      ],
    });
    const properties = fixture.debugElement.queryAll(By.css('.property'));
    const headers = properties.slice(0, 2);
    const cells = properties.slice(2);

    // The titles can break after an underscore.
    expect(
      headers.map(({nativeElement}) => nativeElement.textContent.trim())
    ).toEqual(['value_\u200bloss', 'learning_\u200brate']);
    expect(
      headers.map(
        (header) =>
          header.query(By.directive(MatTooltip)).injector.get(MatTooltip)
            .message
      )
    ).toEqual(['losses/value_loss', 'learning_rate']);
    expect(
      cells.map(({nativeElement}) => nativeElement.textContent.trim())
    ).toEqual(['1,235', '3e-5', '–', 'auto']);
    expect(cells.map(({nativeElement}) => nativeElement.title)).toEqual([
      '1234.5678',
      '0.00003',
      '',
      'auto',
    ]);
  });

  it('opens the list of properties to add from the run header', () => {
    const fixture = createComponent({});
    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );
    const openColumnSelector = spyOn(
      dataTable.componentInstance,
      'openColumnSelector'
    );
    dataTable.query(By.css('.add-property-button')).nativeElement.click();

    expect(openColumnSelector).toHaveBeenCalledTimes(1);
    expect(dataTable.query(By.css('.right-section'))).toBeNull();
  });

  it('projects content for each header, selected, and color column', () => {
    const fixture = createComponent({
      data: [{id: 'runid', run: 'run name', color: 'red', other_header: 'foo'}],
    });
    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );
    const cells = dataTable.queryAll(By.directive(ContentCellComponent));

    expect(cells.length).toBe(5);
    expect(cells[0].componentInstance.header.name).toEqual('selected');
    expect(cells[1].componentInstance.header.name).toEqual('color');
    expect(cells[2].componentInstance.header.name).toEqual('run');
    expect(cells[3].componentInstance.header.name).toEqual('disabled_header');
    expect(cells[4].componentInstance.header.name).toEqual('other_header');
  });

  it('renders the sort control in the run header', () => {
    const fixture = createComponent({});

    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );
    const headers = dataTable.queryAll(By.directive(HeaderCellComponent));

    const runHeader = headers.find(
      (h) => h.componentInstance.header.name === 'run'
    )!;

    expect(runHeader.query(By.css('.run-sort-menu-button'))).toBeTruthy();
  });

  describe('color column', () => {
    it('renders group by control in color header', () => {
      const fixture = createComponent({});

      const dataTable = fixture.debugElement.query(
        By.directive(DataTableComponent)
      );
      const headers = dataTable.queryAll(By.directive(HeaderCellComponent));

      const colorHeader = headers.find(
        (h) => h.componentInstance.header.name === 'color'
      )!;

      expect(colorHeader.query(By.css('runs-group-menu-button'))).toBeTruthy();
    });

    it('does not render the sort control in the color header', () => {
      const fixture = createComponent({});

      const dataTable = fixture.debugElement.query(
        By.directive(DataTableComponent)
      );
      const headers = dataTable.queryAll(By.directive(HeaderCellComponent));

      const colorHeader = headers.find(
        (h) => h.componentInstance.header.name === 'color'
      )!;

      expect(colorHeader.query(By.css('.run-sort-menu-button'))).toBeNull();
    });

    it('emits sort requests for run sort menu options', () => {
      const fixture = createComponent({});
      const runsDataTable = fixture.debugElement.query(
        By.directive(RunsDataTable)
      );

      runsDataTable.componentInstance.sortRunsByDefault();
      runsDataTable.componentInstance.sortRunsByNewest();
      runsDataTable.componentInstance.sortRunsByOldest();

      expect(sortDataBySpy.calls.allArgs()).toEqual([
        [{name: 'run', order: SortingOrder.ASCENDING}],
        [{name: RUN_START_TIME_SORT_KEY, order: SortingOrder.DESCENDING}],
        [{name: RUN_START_TIME_SORT_KEY, order: SortingOrder.ASCENDING}],
      ]);
    });

    it('renders color picker button in color content cells', () => {
      const fixture = createComponent({});

      const dataTable = fixture.debugElement.query(
        By.directive(DataTableComponent)
      );
      const cells = dataTable.queryAll(By.directive(ContentCellComponent));

      const colorCells = cells.filter((cell) => {
        return cell.componentInstance.header.name === 'color';
      });

      expect(colorCells.length).toBe(1);

      colorCells.forEach((cell) => {
        // This only tests that the button with the same class as the color
        // picker button is rendered. Technically there could be another button
        // with the same class here and it would still pass.
        expect(cell.query(By.css('button.run-color-swatch'))).toBeTruthy();
      });
    });

    // If the call to extendHeaders produces a new color header on each call, then
    // the content gets re-rendered when the color picker opens. This causes the
    // color picker modal to close immediately. This test ensures that we keep
    // the same reference to the color header and continue to use that reference
    // instead of creating a new one on each call.
    it('extendHeaders does not produce new color header on each call', () => {
      const fixture = createComponent({});
      const runsDataTable = fixture.debugElement.query(
        By.directive(RunsDataTable)
      );
      const {headers} = runsDataTable.componentInstance;

      expect(
        runsDataTable.componentInstance
          .extendHeaders(headers)
          .find((header: ColumnHeader) => header.name === 'color')
      ).toBe(
        runsDataTable.componentInstance
          .extendHeaders(headers)
          .find((header: ColumnHeader) => header.name === 'color')
      );
    });
  });

  it('adds checkbox to selected column', () => {
    const fixture = createComponent({});

    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );
    const headers = dataTable.queryAll(By.directive(HeaderCellComponent));
    const cells = dataTable.queryAll(By.directive(ContentCellComponent));

    const selectedHeader = headers.find(
      (h) => h.componentInstance.header.name === 'selected'
    )!;

    const selectedContentCells = cells.filter((cell) => {
      return cell.componentInstance.header.name === 'selected';
    });

    expect(selectedHeader.query(By.css('mat-checkbox'))).toBeTruthy();

    expect(selectedContentCells.length).toBe(1);
    selectedContentCells.forEach((cell) => {
      expect(cell.query(By.css('mat-checkbox'))).toBeTruthy();
    });
  });

  it('adds ExperimentAlias widget on experimentAlias column', () => {
    const fixture = createComponent({
      headers: [
        {
          name: 'experimentAlias',
          type: ColumnHeaderType.CUSTOM,
          displayName: 'Experiment Alias',
          enabled: true,
        },
      ],
    });

    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );

    const cells = dataTable.queryAll(By.directive(ContentCellComponent));

    const selectedContentCells = cells.filter((cell) => {
      return cell.componentInstance.header.name === 'experimentAlias';
    });

    expect(selectedContentCells.length).toBe(1);
    selectedContentCells.forEach((cell) => {
      expect(cell.query(By.css('tb-experiment-alias'))).toBeTruthy();
    });
  });

  it('emits onAllSelectionToggle event when selected header checkbox is clicked', () => {
    const fixture = createComponent({});

    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );
    const headers = dataTable.queryAll(By.directive(HeaderCellComponent));

    const selectedHeader = headers.find(
      (h) => h.componentInstance.header.name === 'selected'
    )!;

    const selectedCheckbox = selectedHeader.query(By.css('mat-checkbox'));

    selectedCheckbox.nativeElement.dispatchEvent(new MouseEvent('click'));

    expect(onAllSelectionToggleSpy).toHaveBeenCalledWith(['runid']);
  });

  it('emits onSelectionToggle event when selected content checkbox is clicked', () => {
    const fixture = createComponent({});

    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );
    const cells = dataTable.queryAll(By.directive(ContentCellComponent));

    const selectedContentCells = cells.filter((cell) => {
      return cell.componentInstance.header.name === 'selected';
    });

    const firstCheckbox = selectedContentCells[0].query(By.css('mat-checkbox'));

    firstCheckbox.nativeElement.dispatchEvent(
      new MouseEvent('click', {detail: 1})
    );

    expect(onSelectionToggleSpy).toHaveBeenCalledWith('runid');
  });

  it('visually checks a run immediately when clicked', () => {
    const fixture = createComponent({});
    const dataTable = fixture.debugElement.query(
      By.directive(DataTableComponent)
    );
    const selectedCell = dataTable
      .queryAll(By.directive(ContentCellComponent))
      .find((cell) => cell.componentInstance.header.name === 'selected')!;
    const checkbox = selectedCell.query(By.css('input[type="checkbox"]'));

    checkbox.nativeElement.click();
    fixture.detectChanges();

    expect(checkbox.nativeElement.checked).toBeTrue();
  });

  it('treats a double click on a checkbox as two clicks', () => {
    const fixture = createComponent({});
    const checkbox = fixture.debugElement.query(
      By.css('tb-data-table-content-cell mat-checkbox')
    ).nativeElement;

    checkbox.dispatchEvent(new MouseEvent('click', {detail: 1}));
    checkbox.dispatchEvent(new MouseEvent('click', {detail: 2}));

    expect(onSelectionToggleSpy.calls.allArgs()).toEqual([
      ['runid'],
      ['runid'],
    ]);
    expect(onOnlyRunSelectedSpy).not.toHaveBeenCalled();
  });

  it('selects a single run from the button in its row', () => {
    const fixture = createComponent({
      data: [
        {id: 'a', run: 'run a'},
        {id: 'b', run: 'run b'},
      ],
    });
    const buttons = fixture.debugElement.queryAll(By.css('.only-button'));

    expect(buttons.map((b) => b.attributes['aria-label'])).toEqual([
      'Select only run a',
      'Select only run b',
    ]);
    buttons[1].nativeElement.click();

    expect(onOnlyRunSelectedSpy).toHaveBeenCalledOnceWith('b');
    expect(onSelectionToggleSpy).not.toHaveBeenCalled();
  });

  it('applies filter text that arrives without a key press', () => {
    const fixture = createComponent({});
    const input = fixture.debugElement.query(
      By.css('tb-filter-input input')
    ).nativeElement;

    input.value = 'pasted';
    input.dispatchEvent(
      new InputEvent('input', {bubbles: true, inputType: 'insertFromPaste'})
    );

    expect(onRegexFilterChangeSpy).toHaveBeenCalledOnceWith('pasted');
  });

  it('flags an invalid filter until it becomes valid', () => {
    const fixture = createComponent({});
    const icon = () => fixture.debugElement.query(By.css('.error-icon'));
    expect(icon()).toBeNull();

    fixture.componentInstance.regexFilter = 'lr(';
    fixture.detectChanges();
    expect(icon()).toBeTruthy();

    fixture.componentInstance.regexFilter = 'lr(1|3)';
    fixture.detectChanges();
    expect(icon()).toBeNull();
  });

  it('counts every run in scope rather than the loaded rows', () => {
    const fixture = createComponent({
      data: [{id: 'a', run: 'a'}],
    });
    const count = () =>
      fixture.debugElement
        .query(By.css('.run-count'))
        .nativeElement.textContent.trim();
    expect(count()).toBe('1 run');

    fixture.componentInstance.catalog = {
      runIds: ['a'],
      totals: {exp1: 5000, exp2: 635},
      offset: 0,
    };
    fixture.detectChanges();
    expect(count()).toBe('5,635 runs');

    fixture.componentInstance.regexFilter = 'ppo';
    fixture.componentInstance.catalog = {
      runIds: ['a'],
      totals: {exp1: 16},
      offset: 0,
    };
    fixture.detectChanges();
    expect(count()).toBe('16 matches');
    expect(
      fixture.debugElement.query(By.css('mat-checkbox')).nativeElement.title
    ).toBe('Toggle all 16 matching runs');
  });

  it('fire onRegexFilterChange when input is entered into the tb-filter-input', () => {
    const fixture = createComponent({});
    const filterInput = fixture.debugElement.query(By.css('tb-filter-input'));

    expect(filterInput).toBeTruthy();

    sendKeys(fixture, filterInput.query(By.css('input')), 'myRegex');

    expect(onRegexFilterChangeSpy).toHaveBeenCalledWith('myRegex');
  });

  it('keeps a run row mounted when its displayed values change', () => {
    const fixture = createComponent({
      data: [{id: 'run1', run: 'Original', color: 'orange'}],
    });
    const firstRow = fixture.debugElement.query(
      By.css('tb-data-table-content-row')
    ).nativeElement;

    fixture.componentInstance.data = [
      {id: 'run1', run: 'Renamed', color: 'blue'},
    ];
    fixture.detectChanges();

    const updatedRow = fixture.debugElement.query(
      By.css('tb-data-table-content-row')
    ).nativeElement;
    expect(updatedRow).toBe(firstRow);
    expect(updatedRow.textContent).toContain('Renamed');
  });

  it('shows the time that a name ends with apart from it', () => {
    const run = 'HalfCheetah-v4__ppo_clip_anneal_ctrl__1__1700000000';
    const fixture = createComponent({
      data: [
        {id: '1', run},
        {id: '2', run: 'baseline'},
      ],
    });
    const [timed, plain] = fixture.debugElement.queryAll(By.css('.run-name'));

    expect(timed.nativeElement.title).toBe(run);
    expect(timed.query(By.css('.text')).nativeElement.textContent).toBe(
      'HalfCheetah-v4__ppo_clip_anneal_ctrl__1'
    );
    expect(timed.query(By.css('.time')).nativeElement.textContent).toContain(
      '2023'
    );
    expect(plain.nativeElement.textContent).toBe('baseline');
    expect(plain.query(By.css('.time'))).toBeNull();
  });

  it('fills the color swatch of selected runs only', () => {
    const fixture = createComponent({
      data: [
        {id: 'run1', run: 'run1', color: 'orange', selected: true},
        {id: 'run2', run: 'run2', color: 'blue', selected: false},
      ],
    });

    expect(
      fixture.debugElement
        .queryAll(By.css('.run-color-swatch'))
        .map((swatch) => swatch.nativeElement.matches('.unselected'))
    ).toEqual([false, true]);
  });

  it('only renders the visible window of a large run list', () => {
    const data = Array.from({length: 100}, (_, index) => ({
      id: `run${index}`,
      run: `Run ${index}`,
    }));
    const fixture = createComponent({
      data,
      scrollTop: 80 * 32,
      viewportHeight: 10 * 32,
    });

    expect(
      fixture.debugElement.queryAll(By.css('tb-data-table-content-row')).length
    ).toBeLessThan(data.length);

    const renderedRunIds = fixture.debugElement
      .queryAll(By.css('tb-data-table-content-row'))
      .map((row) => row.attributes['data-id']);
    expect(renderedRunIds).not.toContain('run0');
    expect(renderedRunIds).toContain('run99');
  });
  it('seeks unseen catalog windows by scrolling and renders the returned window', fakeAsync(() => {
    const table = new RunsDataTable();
    table.viewportHeight = 480;
    table.data = [{id: 'exp/first', run: 'first'}];
    table.catalog = {
      runIds: ['exp/first'],
      totals: {exp: 1_000_000},
      offset: 0,
    };
    table.scrollTop = 5_000_000;
    const requested: Array<{offset: number; limit: number}> = [];
    table.windowChanged.subscribe((window) => requested.push(window));
    table.ngOnChanges({scrollTop: new SimpleChange(0, table.scrollTop, false)});
    tick();
    expect(requested.length).toBe(1);
    expect(requested[0].offset).toBeGreaterThan(400_000);
    expect(requested[0].limit).toBeLessThan(200);
    const window = requested[0];
    table.data = Array.from({length: window.limit}, (_, index) => ({
      id: `exp/${window.offset + index}`,
      run: String(window.offset + index),
    }));
    table.catalog = {
      runIds: table.data.map(({id}) => id),
      totals: {exp: 1_000_000},
      offset: window.offset,
    };
    table.ngOnChanges({catalog: new SimpleChange(null, table.catalog, false)});
    tick();
    expect(requested.length).toBe(1);
    expect(table.visibleData.some(({id}) => id === 'exp/first')).toBeFalse();
    expect(
      table.visibleData.every(({id}) => table.catalog!.runIds.includes(id))
    ).toBeTrue();
    expect(table.visibleData.length).toBeGreaterThan(0);
    table.scrollTop = 0;
    table.ngOnChanges({scrollTop: new SimpleChange(5_000_000, 0, false)});
    tick();
    expect(requested[1].offset).toBe(0);
  }));

  it('supports shift-click range selection and deselection', () => {
    const onRangeSpy = jasmine.createSpy('onRangeSelectionToggle');
    const fixture = createComponent({
      data: [
        {id: 'r0', run: 'Run 0', selected: false},
        {id: 'r1', run: 'Run 1', selected: false},
        {id: 'r2', run: 'Run 2', selected: false},
        {id: 'r3', run: 'Run 3', selected: false},
      ],
    });
    fixture.componentInstance.onRangeSelectionToggle = onRangeSpy;
    fixture.detectChanges();

    const dataTable = fixture.debugElement.query(By.directive(RunsDataTable))
      .componentInstance as RunsDataTable;

    // Select r0, then shift-click r2 to select r1 and r2.
    dataTable.selectionClick(new MouseEvent('click', {detail: 1}), 'r0');
    fixture.componentInstance.data = [
      {id: 'r0', run: 'Run 0', selected: true},
      {id: 'r1', run: 'Run 1', selected: false},
      {id: 'r2', run: 'Run 2', selected: false},
      {id: 'r3', run: 'Run 3', selected: false},
    ];
    fixture.detectChanges();

    dataTable.selectionClick(
      new MouseEvent('click', {detail: 1, shiftKey: true}),
      'r2'
    );
    expect(onRangeSpy).toHaveBeenCalledOnceWith(['r1', 'r2']);

    // Now all of r0..r2 are selected; clicking r0 deselects it, and shift-clicking r2 deselects r1..r2.
    onRangeSpy.calls.reset();
    fixture.componentInstance.data = [
      {id: 'r0', run: 'Run 0', selected: true},
      {id: 'r1', run: 'Run 1', selected: true},
      {id: 'r2', run: 'Run 2', selected: true},
      {id: 'r3', run: 'Run 3', selected: false},
    ];
    fixture.detectChanges();
    dataTable.selectionClick(new MouseEvent('click', {detail: 1}), 'r0');
    fixture.componentInstance.data = [
      {id: 'r0', run: 'Run 0', selected: false},
      {id: 'r1', run: 'Run 1', selected: true},
      {id: 'r2', run: 'Run 2', selected: true},
      {id: 'r3', run: 'Run 3', selected: false},
    ];
    fixture.detectChanges();
    dataTable.selectionClick(
      new MouseEvent('click', {detail: 1, shiftKey: true}),
      'r2'
    );
    expect(onRangeSpy).toHaveBeenCalledOnceWith(['r1', 'r2']);
  });

  it('highlights only selected runs on row hover and clears on leave, virtual scroll, deselect, or destroy', () => {
    const chartSync = TestBed.inject(ChartSyncService);
    const manyRuns = Array.from({length: 80}, (_, i) => ({
      id: `run${i}`,
      run: `Run ${i}`,
      selected: i === 0,
    }));
    const fixture = createComponent({
      data: manyRuns,
      scrollTop: 0,
      viewportHeight: 10 * 32,
    });
    const hostEl = fixture.debugElement.query(By.directive(RunsDataTable))
      .nativeElement as HTMLElement;
    const rows = fixture.debugElement.queryAll(
      By.css('tb-data-table-content-row')
    );

    // Unselected row does not highlight.
    rows[1].nativeElement.dispatchEvent(
      new MouseEvent('mouseover', {bubbles: true})
    );
    expect(chartSync.highlightedRunId$.getValue()).toBeNull();

    // Selected row highlights.
    rows[0].nativeElement.dispatchEvent(
      new MouseEvent('mouseover', {bubbles: true})
    );
    expect(chartSync.highlightedRunId$.getValue()).toBe('run0');

    // Scrolling the hovered row out of the virtual viewport clears the highlight.
    fixture.componentInstance.scrollTop = 60 * 32;
    fixture.detectChanges();
    expect(chartSync.highlightedRunId$.getValue()).toBeNull();

    // Scroll back, hover run0 again, then deselect it -> highlight clears.
    fixture.componentInstance.scrollTop = 0;
    fixture.detectChanges();
    const firstRow = fixture.debugElement.query(
      By.css('tb-data-table-content-row[data-id="run0"]')
    );
    firstRow.nativeElement.dispatchEvent(
      new MouseEvent('mouseover', {bubbles: true})
    );
    expect(chartSync.highlightedRunId$.getValue()).toBe('run0');
    fixture.componentInstance.data = manyRuns.map((r) => ({
      ...r,
      selected: false,
    }));
    fixture.detectChanges();
    expect(chartSync.highlightedRunId$.getValue()).toBeNull();

    // Re-select, hover, and verify host mouseleave clears highlight.
    fixture.componentInstance.data = manyRuns;
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('tb-data-table-content-row[data-id="run0"]'))
      .nativeElement.dispatchEvent(
        new MouseEvent('mouseover', {bubbles: true})
      );
    expect(chartSync.highlightedRunId$.getValue()).toBe('run0');
    hostEl.dispatchEvent(new MouseEvent('mouseleave'));
    expect(chartSync.highlightedRunId$.getValue()).toBeNull();

    // Hover again and destroy -> highlight clears.
    fixture.debugElement
      .query(By.css('tb-data-table-content-row[data-id="run0"]'))
      .nativeElement.dispatchEvent(
        new MouseEvent('mouseover', {bubbles: true})
      );
    expect(chartSync.highlightedRunId$.getValue()).toBe('run0');
    fixture.destroy();
    expect(chartSync.highlightedRunId$.getValue()).toBeNull();
  });
});
