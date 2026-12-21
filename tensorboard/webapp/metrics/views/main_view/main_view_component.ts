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
  EventEmitter,
  Inject,
  InjectionToken,
  Input,
  Optional,
  NgZone,
  Output,
  Type,
  ViewChild,
} from '@angular/core';
import {CdkScrollable} from '@angular/cdk/scrolling';

import {PluginType, SCALARS_SMOOTHING_MAX, XAxisType} from '../../types';
import {CommandsComponent} from './commands_component';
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
export class MainViewComponent {
  @ViewChild(CommandsComponent) commands?: CommandsComponent;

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

  @Input() cardColumns: number | null = null;
  @Input() cardMinWidth: number | null = null;
  @Input() scalarSmoothing!: number;
  @Input() xAxisType!: XAxisType;
  @Input() availablePlugins!: Set<PluginType>;
  @Input() emptyMessage = '';
  @Input() focusCharts = false;

  @Output() focusChartsChange = new EventEmitter<boolean>();
  @Output() cardColumnsChanged = new EventEmitter<number | null>();
  @Output() scalarSmoothingChanged = new EventEmitter<number>();
  @Output() xAxisTypeChanged = new EventEmitter<XAxisType>();

  readonly smoothingMax = SCALARS_SMOOTHING_MAX;

  changeSmoothing(input: HTMLInputElement) {
    if (!Number.isFinite(input.valueAsNumber)) {
      input.value = String(this.scalarSmoothing);
      return;
    }
    const value = Math.min(this.smoothingMax, Math.max(0, input.valueAsNumber));
    input.value = String(value);
    this.scalarSmoothingChanged.emit(value);
  }

  toggleSettings() {
    if (this.focusCharts) {
      this.focusChartsChange.emit(false);
      if (this.isSidepaneOpen) return;
    }
    this.onSettingsButtonClicked.emit();
  }

  settingsWidth = 268;
  readonly minSettingsWidth = 240;
  readonly maxSettingsWidth = 480;

  beginResize(event: PointerEvent) {
    if (event.button !== 0) return;
    const separator = event.currentTarget as HTMLElement;
    separator.setPointerCapture(event.pointerId);
  }

  resizeSettings(event: PointerEvent) {
    const separator = event.currentTarget as HTMLElement;
    if (!separator.hasPointerCapture(event.pointerId)) return;
    const right = separator.parentElement!.getBoundingClientRect().right;
    this.setSettingsWidth(right - event.clientX);
  }

  setSettingsWidth(width: number) {
    this.settingsWidth = Math.round(
      Math.max(this.minSettingsWidth, Math.min(this.maxSettingsWidth, width))
    );
  }
  comparisonOpen = false;

  @Input() showFilteredView!: boolean;

  @Input() isSidepaneOpen!: boolean;

  @Input() filteredPluginTypes!: Set<PluginType>;

  @Input() initialTagsLoading!: boolean;

  @Input() slideOutMenuOpen!: boolean;

  @Input() syncZoomEnabled: boolean = false;

  @Output() onSettingsButtonClicked = new EventEmitter<void>();

  @Output() onCloseSidepaneButtonClicked = new EventEmitter<void>();

  @Output() onPluginTypeToggled = new EventEmitter<PluginType>();

  @Output() onPluginTypeAllToggled = new EventEmitter<void>();

  @Output() onSyncZoomToggled = new EventEmitter<void>();

  @Output() onResetAllZooms = new EventEmitter<void>();

  constructor(
    @Optional()
    @Inject(SHARE_BUTTON_COMPONENT)
    readonly customShareButton: Type<unknown>,
    private readonly zone: NgZone
  ) {}

  readonly PluginType = PluginType;

  ngOnDestroy() {
    this.cardObserver?.destroy();
  }

  /** Render one viewport ahead/behind so scrolling can reuse prepared charts. */
  cardObserver!: CardObserver;
}
