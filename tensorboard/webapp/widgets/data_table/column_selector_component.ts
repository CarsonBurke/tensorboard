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
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  ViewChild,
} from '@angular/core';
import {DataLoadState} from '../../types/data';
import {ColumnGroup, ColumnHeader} from './types';
import {dataTableUtils} from './utils';

interface Option {
  column: ColumnHeader;
  /** What comes before the display name, such as the group of a metric. */
  prefix: string;
  /** Position among all options, across sections. */
  index: number;
}

interface Section {
  title: string;
  options: Option[];
  /** What the options leave out, or why there are none. */
  note: string;
}

let nextId = 0;

/**
 * Lets the user search for columns, and turn them on and off.
 *
 * The search field keeps the focus. From there the up and down arrows move
 * through the columns and enter toggles one.
 */
@Component({
  standalone: false,
  selector: 'tb-data-table-column-selector-component',
  templateUrl: 'column_selector_component.ng.html',
  styleUrls: ['column_selector_component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColumnSelectorComponent implements OnChanges, AfterViewInit {
  /** The columns to choose from. The enabled ones are in use. */
  @Input() selectableColumns: ColumnHeader[] = [];
  /** How many metrics match the search, including those not in the list. */
  @Input() numMetricsFound = 0;
  @Input() metricSearchState = DataLoadState.LOADED;
  @Input() numColumnsLoaded!: number;
  @Input() hasMoreColumnsToLoad!: boolean;
  @Output() columnToggled = new EventEmitter<ColumnHeader>();
  /** Emits on opening too, with an empty search. */
  @Output() searchChanged = new EventEmitter<string>();
  @Output() loadAllColumns = new EventEmitter<null>();

  @ViewChild('search')
  private readonly searchField!: ElementRef<HTMLInputElement>;

  @ViewChild('columnList')
  private readonly columnList!: ElementRef<HTMLElement>;

  readonly id = `tb-column-selector-${nextId++}`;
  searchInput = '';
  sections: Section[] = [];
  options: Option[] = [];
  /** What to say when there are no sections. */
  emptyNote = '';
  activeIndex = 0;
  /** Follows the column when others come and go. The first one by default. */
  private activeName: string | undefined;
  /** Names of the columns turned on or off since the search changed. */
  private readonly toggled = new Set<string>();

  ngOnChanges() {
    this.updateOptions();
  }

  ngAfterViewInit() {
    // Wait until next tick to prevent https://angular.io/errors/NG0100
    setTimeout(() => {
      this.searchField.nativeElement.focus();
      this.searchChanged.emit('');
    });
  }

  private updateOptions() {
    const search = this.searchInput.toLowerCase();
    const metrics: ColumnHeader[] = [];
    const others: ColumnHeader[] = [];
    for (const column of this.selectableColumns) {
      const {name, fullName, displayName} = column;
      if (
        !(fullName ?? name).toLowerCase().includes(search) &&
        !displayName.toLowerCase().includes(search)
      ) {
        continue;
      }
      const isMetric =
        dataTableUtils.columnToGroup(column) === ColumnGroup.METRIC;
      (isMetric ? metrics : others).push(column);
    }

    // A metric that the search didn't find is only there while it is in use.
    // Keep it when it is turned off, for a second thought.
    const selectableNames = new Set(
      this.selectableColumns.map(({name}) => name)
    );
    for (const {column, index} of this.options) {
      if (this.toggled.has(column.name) && !selectableNames.has(column.name)) {
        metrics.splice(index, 0, {...column, enabled: false});
      }
    }

    this.options = [];
    const toOption = (column: ColumnHeader): Option => {
      const {fullName, displayName} = column;
      const option = {
        column,
        prefix: fullName?.endsWith(displayName)
          ? fullName.slice(0, -displayName.length)
          : '',
        index: this.options.length,
      };
      this.options.push(option);
      return option;
    };
    this.sections = [
      {
        title: 'Metrics, latest value',
        options: metrics.map(toOption),
        note: this.getMetricsNote(metrics.length),
      },
      {
        title: 'Hyperparameters',
        options: others.map(toOption),
        note: '',
      },
    ].filter(({options, note}) => options.length || note);
    this.emptyNote = this.sections.length
      ? ''
      : this.searchInput
      ? 'Nothing matches.'
      : 'No metrics or hyperparameters.';
    this.activeIndex = Math.max(
      0,
      this.options.findIndex(({column}) => column.name === this.activeName)
    );
  }

  /** The notes, for screen readers. The focus never gets to them. */
  get status(): string {
    return this.emptyNote || (this.sections[0]?.note ?? '');
  }

  private getMetricsNote(numListed: number): string {
    switch (this.metricSearchState) {
      case DataLoadState.NOT_LOADED:
      case DataLoadState.LOADING:
        return 'Searching…';
      case DataLoadState.FAILED:
        return 'The search for metrics failed.';
      default:
        const numUnlisted = this.numMetricsFound - numListed;
        return numUnlisted > 0
          ? `${numUnlisted.toLocaleString()} more. Search to find them.`
          : '';
    }
  }

  onSearchInput(value: string) {
    this.searchInput = value;
    this.activeName = undefined;
    this.toggled.clear();
    this.updateOptions();
    this.columnList.nativeElement.scrollTop = 0;
    this.searchChanged.emit(value);
  }

  toggle({column, index}: Option) {
    this.setActive(index);
    this.toggled.add(column.name);
    this.columnToggled.emit(column);
  }

  onKeydown(event: KeyboardEvent) {
    switch (event.key) {
      case 'ArrowUp':
        this.activate(this.activeIndex - 1);
        break;
      case 'ArrowDown':
        this.activate(this.activeIndex + 1);
        break;
      case 'Enter':
        if (this.options.length) this.toggle(this.options[this.activeIndex]);
        break;
      default:
        return;
    }
    // The arrows would move the caret.
    event.preventDefault();
  }

  private activate(index: number) {
    if (index < 0 || index >= this.options.length) return;
    this.setActive(index);
    this.columnList.nativeElement
      .querySelectorAll('[role=option]')
      [index].scrollIntoView({block: 'nearest'});
  }

  private setActive(index: number) {
    this.activeIndex = index;
    this.activeName = this.options[index].column.name;
  }

  trackByColumn(index: number, {column}: Option) {
    return column.name;
  }

  trackByTitle(index: number, {title}: Section) {
    return title;
  }
}
