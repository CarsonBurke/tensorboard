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

import {PluginType} from '../../types';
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
