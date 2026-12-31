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
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Inject,
  InjectionToken,
  Input,
  OnChanges,
  Optional,
  NgZone,
  Output,
  SimpleChanges,
  Type,
  ViewChild,
} from '@angular/core';
import {CdkScrollable} from '@angular/cdk/scrolling';

import {
  DEFAULT_STEP_RANGE,
  DeltaMode,
  PluginType,
  StepRange,
} from '../../types';
import {
  areStepRangesEqual,
  formatStepBound,
  isStepRangeActive,
  isStepRangeOrdered,
  parseStepBound,
} from '../../utils';
import {
  CardObserver,
  CARD_RETENTION_VIEWPORTS,
} from '../card_renderer/card_lazy_loader';

export const SHARE_BUTTON_COMPONENT = new InjectionToken<Type<unknown>>(
  'Customizable Share Button'
);

@Component({
  standalone: false,
  selector: 'metrics-main-view-component',
  templateUrl: 'main_view_component.ng.html',
  styleUrls: ['main_view_component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainViewComponent implements OnChanges {
  @ViewChild(CdkScrollable, {static: true})
  set scrollable(scrollable: CdkScrollable | undefined) {
    if (!scrollable) {
      return;
    }
    this.cardObserver?.destroy();
    this.cardObserver = new CardObserver(
      scrollable.getElementRef().nativeElement,
      1,
      this.zone,
      CARD_RETENTION_VIEWPORTS
    );
  }

  @Input() showFilteredView!: boolean;

  @Input() isSidepaneOpen!: boolean;

  @Input() filteredPluginTypes!: Set<PluginType>;

  @Input() initialTagsLoading!: boolean;

  @Input() slideOutMenuOpen!: boolean;

  @Input() syncZoomEnabled: boolean = false;

  @Input() stepRange: StepRange = DEFAULT_STEP_RANGE;

  @Input() isStepAxis: boolean = true;

  @Input() baselineRunName: string | null = null;

  @Input() deltaMode: DeltaMode = DeltaMode.ABSOLUTE;

  @Output() onSettingsButtonClicked = new EventEmitter<void>();

  @Output() onCloseSidepaneButtonClicked = new EventEmitter<void>();

  @Output() onPluginTypeToggled = new EventEmitter<PluginType>();

  @Output() onPluginTypeAllToggled = new EventEmitter<void>();

  @Output() onSyncZoomToggled = new EventEmitter<void>();

  @Output() onResetAllZooms = new EventEmitter<void>();

  @Output() onStepRangeChanged = new EventEmitter<StepRange>();

  @Output() onDeltaModeToggled = new EventEmitter<void>();

  @Output() onBaselineCleared = new EventEmitter<void>();

  @ViewChild('stepMinInput')
  private stepMinInput?: ElementRef<HTMLInputElement>;

  @ViewChild('stepMaxInput')
  private stepMaxInput?: ElementRef<HTMLInputElement>;

  minDraft = '';
  maxDraft = '';
  minInvalid = false;
  maxInvalid = false;
  rangeOrderInvalid = false;

  constructor(
    @Optional()
    @Inject(SHARE_BUTTON_COMPONENT)
    readonly customShareButton: Type<unknown>,
    private readonly zone: NgZone
  ) {}

  readonly PluginType = PluginType;
  readonly DeltaMode = DeltaMode;

  get hasStepRange(): boolean {
    return isStepRangeActive(this.stepRange);
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['stepRange']) {
      this.syncStepDrafts();
    }
  }

  onMinStepInput(event: Event) {
    this.minDraft = (event.target as HTMLInputElement).value;
    this.minInvalid = false;
    this.rangeOrderInvalid = false;
  }

  onMaxStepInput(event: Event) {
    this.maxDraft = (event.target as HTMLInputElement).value;
    this.maxInvalid = false;
    this.rangeOrderInvalid = false;
  }

  commitStepRange(): boolean {
    const min = parseStepBound(this.minDraft);
    const max = parseStepBound(this.maxDraft);
    this.minInvalid = min === 'invalid';
    this.maxInvalid = max === 'invalid';
    if (min === 'invalid' || max === 'invalid') {
      this.rangeOrderInvalid = false;
      return false;
    }

    const nextRange: StepRange = {min, max};
    if (!isStepRangeOrdered(nextRange)) {
      this.rangeOrderInvalid = true;
      return false;
    }

    this.rangeOrderInvalid = false;
    this.minDraft = formatStepBound(min);
    this.maxDraft = formatStepBound(max);
    this.syncInputElements();
    if (!areStepRangesEqual(nextRange, this.stepRange)) {
      this.onStepRangeChanged.emit(nextRange);
    }
    return true;
  }

  commitAndBlurStepInput(event: Event) {
    if (this.commitStepRange()) {
      (event.target as HTMLInputElement).blur();
    }
  }

  revertStepDrafts(event: Event) {
    event.stopPropagation();
    this.syncStepDrafts();
    (event.target as HTMLInputElement).blur();
  }

  clearStepRange() {
    this.minDraft = '';
    this.maxDraft = '';
    this.minInvalid = false;
    this.maxInvalid = false;
    this.rangeOrderInvalid = false;
    this.syncInputElements();
    if (this.hasStepRange) {
      this.onStepRangeChanged.emit(DEFAULT_STEP_RANGE);
    }
  }

  private syncStepDrafts() {
    this.minDraft = formatStepBound(this.stepRange?.min ?? null);
    this.maxDraft = formatStepBound(this.stepRange?.max ?? null);
    this.minInvalid = false;
    this.maxInvalid = false;
    this.rangeOrderInvalid = false;
    this.syncInputElements();
  }

  // Keep native input DOM values in sync even when the normalized string
  // matches the previous bound value (e.g. typing "all" when already "").
  private syncInputElements() {
    if (this.stepMinInput) {
      this.stepMinInput.nativeElement.value = this.minDraft;
    }
    if (this.stepMaxInput) {
      this.stepMaxInput.nativeElement.value = this.maxDraft;
    }
  }

  ngOnDestroy() {
    this.cardObserver?.destroy();
  }

  /** Render one viewport ahead/behind so scrolling can reuse prepared charts. */
  cardObserver!: CardObserver;
}
