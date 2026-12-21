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
import {CdkScrollable, ScrollingModule} from '@angular/cdk/scrolling';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DebugElement,
  ElementRef,
  Input,
  NO_ERRORS_SCHEMA,
  NgZone,
  SimpleChange,
  Type,
  ViewEncapsulation,
} from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {Action, Store} from '@ngrx/store';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {of, ReplaySubject} from 'rxjs';
import {State} from '../../../app_state';
import {manualReload} from '../../../core/actions';
import {buildPluginMetadata} from '../../../core/testing';
import {CustomizationModule} from '../../../customization/customization_module';
import {ChartSyncService} from '../../../widgets/line_chart_v2/chart_sync_service';
import * as selectors from '../../../selectors';
import {
  getMetricsCardMinWidth,
  getMetricsTagGroupExpansionState,
  getMetricsTagGroupPageIndex,
} from '../../../selectors';
import {selectors as settingsSelectors} from '../../../settings';
import {KeyType, sendKey, sendKeys} from '../../../testing/dom';
import {buildMockState} from '../../../testing/utils';
import {DataLoadState} from '../../../types/data';
import {RunColorScale} from '../../../types/ui';
import * as actions from '../../actions';
import {PluginType} from '../../data_source';
import {
  appStateFromMetricsState,
  buildMetricsState,
  createCardMetadata,
} from '../../testing';
import {CardId, XAxisType} from '../../types';
import {ScalarInspection} from '../card_renderer/scalar_inspection';
import {
  ScalarCardSeriesMetadataMap,
  SeriesType,
} from '../card_renderer/scalar_card_types';
import {ScalarInspectorComponent} from './scalar_inspector_component';
import {CardLazyLoader, CardObserver} from '../card_renderer/card_lazy_loader';
import {CardIdWithMetadata} from '../metrics_view_types';
import {CardGridComponent} from './card_grid_component';
import {CardGridContainer} from './card_grid_container';
import {CardGroupToolBarComponent} from './card_group_toolbar_component';
import {CardGroupToolBarContainer} from './card_group_toolbar_container';
import {
  CardGroupsComponent,
  CatalogCardGroup,
  CatalogGroupView,
  CatalogScrollWindow,
  catalogGridColumns,
} from './card_groups_component';
import {CardGroupsContainer} from './card_groups_container';
import * as common_selectors from './common_selectors';
import {EmptyTagMatchMessageComponent} from './empty_tag_match_message_component';
import {EmptyTagMatchMessageContainer} from './empty_tag_match_message_container';
import {FilteredViewComponent} from './filtered_view_component';
import {
  FILTER_VIEW_DEBOUNCE_IN_MS,
  FilteredViewContainer,
} from './filtered_view_container';
import {MainViewComponent, SHARE_BUTTON_COMPONENT} from './main_view_component';
import {MainViewContainer} from './main_view_container';
import {PinnedViewComponent} from './pinned_view_component';
import {PinnedViewContainer} from './pinned_view_container';
import {ViewportControlsComponent} from './viewport_controls_component';

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false,
  selector: 'card-view',
  template: `{{ pluginType }}: {{ cardId }}`,
})
class TestableCard {
  @Input() pluginType!: PluginType;
  @Input() cardId!: CardId;
  @Input() runColorScale!: RunColorScale;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false,
  selector: 'test-share-button',
  template: ``,
})
class TestShareButtonContainer {}

function createNScalarCards(size: number, tag: string = 'tagA') {
  return [...new Array(size)].map((unused, index) => {
    return {
      cardId: `card${index}`,
      plugin: PluginType.SCALARS,
      tag: `${tag}/Scalars_${index}`,
      runId: null,
    };
  });
}

const EXPAND_BUTTON = By.css('[aria-label="Expand group"]');
const PAGINATION_INPUT = By.css('.pagination-input');

describe('metrics main view', () => {
  let store: MockStore<State>;
  let dispatchedActions: Action[] = [];

  function getCardGroupNames(debugElement: DebugElement): string[] {
    return debugElement
      .queryAll(By.css('metrics-card-groups .group-title'))
      .map((debugEl) => debugEl.nativeElement.textContent);
  }

  function getCardGroupCounts(
    fixture: ComponentFixture<MainViewContainer>
  ): string[] {
    return fixture.debugElement
      .queryAll(By.css('metrics-card-groups .group-toolbar'))
      .map((debugEl) => {
        const debugCardCount = debugEl.query(By.css('.group-card-count'));
        return debugCardCount ? debugCardCount.nativeElement.textContent : '';
      });
  }

  function getCardsInGroup(
    fixture: ComponentFixture<MainViewContainer>,
    groupIndex: number
  ) {
    const groups = fixture.debugElement.queryAll(By.css('.card-group'));
    expect(groups.length).toBeGreaterThan(groupIndex);
    return getCards(groups[groupIndex]);
  }

  function getCards(debugElement: DebugElement) {
    return debugElement.queryAll(By.css('card-view'));
  }

  function getCardContents(debugElements: DebugElement[]): string[] {
    return debugElements.map((debugEl) => debugEl.nativeElement.textContent);
  }

  function getCardLazyLoaders(
    cardDebugElements: DebugElement[]
  ): CardLazyLoader[] {
    return cardDebugElements.map((debugElement) => {
      return debugElement.injector.get(CardLazyLoader);
    });
  }

  function assertPagination(
    fixture: ComponentFixture<MainViewContainer>,
    currentIndex: number,
    size: number
  ) {
    const pagination = fixture.debugElement.query(PAGINATION_INPUT);
    expect(pagination).toBeDefined();

    const indexText = pagination.query(By.css('input')).nativeElement.value;
    const otherText = pagination.nativeElement.textContent;
    expect(`${indexText}${otherText}`).toEqual(`${currentIndex} of ${size}`);
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, ScrollingModule],
      declarations: [
        CardGridComponent,
        CardGridContainer,
        CardGroupsComponent,
        CardGroupsContainer,
        CardGroupToolBarComponent,
        CardGroupToolBarContainer,
        EmptyTagMatchMessageComponent,
        EmptyTagMatchMessageContainer,
        FilteredViewComponent,
        FilteredViewContainer,
        MainViewComponent,
        MainViewContainer,
        PinnedViewComponent,
        PinnedViewContainer,
        TestableCard,
        CardLazyLoader,
      ],
      providers: [
        provideMockStore({
          initialState: {
            ...buildMockState({
              ...appStateFromMetricsState(buildMetricsState()),
            }),
          },
        }),
      ],
      // Skip errors for card renderers, which are tested separately.
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    dispatchedActions = [];
    store = TestBed.inject<Store<State>>(Store) as MockStore<State>;
    // Cast to jasmine.Spy for compatibility between NgRx dispatch signature overloads.
    (spyOn(store, 'dispatch') as jasmine.Spy).and.callFake((action: Action) => {
      dispatchedActions.push(action);
    });
    store.overrideSelector(settingsSelectors.getPageSize, 10);
    store.overrideSelector(selectors.getMetricsTagFilter, '');
    store.overrideSelector(getMetricsTagGroupExpansionState, false);
    store.overrideSelector(
      selectors.getCurrentRouteRunSelection,
      new Map<string, boolean>()
    );
    store.overrideSelector(selectors.getRunColorMap, {});
    store.overrideSelector(
      selectors.getMetricsFilteredPluginTypes,
      new Set<PluginType>()
    );
    store.overrideSelector(selectors.getMetricsTagMetadataLoadState, {
      state: DataLoadState.NOT_LOADED,
      lastLoadedTimeInMs: null,
    });
    store.overrideSelector(selectors.isMetricsSettingsPaneOpen, false);
    store.overrideSelector(selectors.isMetricsSlideoutMenuOpen, false);
  });

  afterEach(() => {
    store?.resetSelectors();
  });

  describe('toolbar', () => {
    it('hides redundant filters and keeps a way to clear a stale filter', () => {
      store.overrideSelector(selectors.getPlugins, {
        scalars: buildPluginMetadata({enabled: true}),
        images: buildPluginMetadata({enabled: false}),
        histograms: buildPluginMetadata({enabled: false}),
      });
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();
      expect(fixture.debugElement.query(By.css('.filter-view'))).toBeNull();
      store.overrideSelector(
        selectors.getMetricsFilteredPluginTypes,
        new Set([PluginType.IMAGES])
      );
      store.refreshState();
      fixture.detectChanges();
      expect(
        fixture.debugElement.query(By.css('[data-value="histogram"]'))
      ).toBeNull();
      fixture.debugElement
        .query(By.css('[data-value="all"]'))
        .nativeElement.click();
      expect(dispatchedActions).toEqual([actions.metricsShowAllPlugins()]);
    });

    it('changes axis, smoothing and layout with settings closed', () => {
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();
      function change(label: string, value: string) {
        const field = fixture.nativeElement.querySelector(
          `[aria-label="${label}"]`
        );
        field.value = value;
        field.dispatchEvent(new Event('change'));
      }
      change('Horizontal axis', XAxisType.RELATIVE);
      change('Scalar smoothing', '1');
      change('Chart columns', '3');
      change('Chart columns', 'auto');
      expect(dispatchedActions).toEqual([
        actions.metricsChangeXAxisType({xAxisType: XAxisType.RELATIVE}),
        actions.metricsChangeScalarSmoothing({smoothing: 0.999}),
        actions.metricsChangeCardColumns({cardColumns: 3}),
        actions.metricsChangeCardColumns({cardColumns: null}),
      ]);
    });

    it('caps catalog columns and wraps before a chart becomes unreadable', () => {
      expect(catalogGridColumns(1200, null, 4)).toBe(4);
      expect(catalogGridColumns(1199, null, 4)).toBe(3);
      expect(catalogGridColumns(3000, null, 2)).toBe(2);
      expect(catalogGridColumns(3000, null, null)).toBe(8);
      expect(catalogGridColumns(180, null, 3)).toBe(1);
    });

    it('distinguishes filtered runs from missing metrics', () => {
      store.overrideSelector(selectors.getMetricsTagMetadataLoadState, {
        state: DataLoadState.LOADED,
        lastLoadedTimeInMs: 1,
      });
      store.overrideSelector(selectors.getRunSelectorRegexFilter, 'seed3');
      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([['r', false]])
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();
      const status = () =>
        fixture.nativeElement.querySelector('[role="status"]').textContent;
      expect(status()).toContain('No selected runs match');
      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([['r', true]])
      );
      store.refreshState();
      fixture.detectChanges();
      expect(status()).toContain('No metrics found');
    });

    it('displays visible plugin type in the button toggle', () => {
      store.overrideSelector(
        selectors.getMetricsFilteredPluginTypes,
        new Set<PluginType>()
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const buttons = fixture.debugElement.queryAll(
        By.css('.filter-view-button')
      );
      expect(
        buttons.map((button) => button.attributes['aria-checked'])
      ).toEqual(['true', 'false', 'false', 'false']);

      store.overrideSelector(
        selectors.getMetricsFilteredPluginTypes,
        new Set<PluginType>([PluginType.IMAGES])
      );
      store.refreshState();
      fixture.detectChanges();
      expect(
        buttons.map((button) => button.attributes['aria-checked'])
      ).toEqual(['false', 'false', 'true', 'false']);
    });

    it('dispatches action when clicked on a plugin type', () => {
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const [, scalars, images] = fixture.debugElement.queryAll(
        By.css('.filter-view-button')
      );

      scalars.nativeElement.click();
      scalars.nativeElement.click();
      images.nativeElement.click();
      expect(dispatchedActions).toEqual([
        actions.metricsToggleVisiblePlugin({plugin: PluginType.SCALARS}),
        actions.metricsToggleVisiblePlugin({plugin: PluginType.SCALARS}),
        actions.metricsToggleVisiblePlugin({plugin: PluginType.IMAGES}),
      ]);
    });
  });

  describe('when tags are loading for the first time', () => {
    function isSpinnerVisible(
      fixture: ComponentFixture<MainViewContainer>
    ): boolean {
      return Boolean(fixture.debugElement.query(By.css('mat-spinner')));
    }

    it('shows spinner', () => {
      store.overrideSelector(selectors.getMetricsTagMetadataLoadState, {
        state: DataLoadState.NOT_LOADED,
        lastLoadedTimeInMs: null,
      });
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(isSpinnerVisible(fixture)).toBe(false);

      store.overrideSelector(selectors.getMetricsTagMetadataLoadState, {
        state: DataLoadState.LOADING,
        lastLoadedTimeInMs: null,
      });
      store.refreshState();
      fixture.detectChanges();

      expect(isSpinnerVisible(fixture)).toBe(true);
    });

    it('hides spinner when data is loaded', () => {
      store.overrideSelector(selectors.getMetricsTagMetadataLoadState, {
        state: DataLoadState.LOADING,
        lastLoadedTimeInMs: null,
      });
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      store.overrideSelector(selectors.getMetricsTagMetadataLoadState, {
        state: DataLoadState.LOADED,
        lastLoadedTimeInMs: 1,
      });
      store.refreshState();
      fixture.detectChanges();

      expect(isSpinnerVisible(fixture)).toBe(false);
    });

    it('does not show spinner when data is reloading', () => {
      store.overrideSelector(selectors.getMetricsTagMetadataLoadState, {
        state: DataLoadState.LOADING,
        lastLoadedTimeInMs: 5,
      });
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(isSpinnerVisible(fixture)).toBe(false);
    });
  });

  describe('card grid', () => {
    let selectSpy: jasmine.Spy;

    beforeEach(() => {
      selectSpy = spyOn(store, 'select').and.callThrough();
      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, jasmine.any(String))
        .and.throwError(
          'getMetricsTagGroupExpansionState called with unknown groupName'
        );

      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, 'tagA')
        .and.returnValue(of(true));
    });

    it('renders group by tag name', () => {
      store.overrideSelector(
        common_selectors.getSortedRenderableCardIdsWithMetadata,
        [
          {
            cardId: 'card1',
            plugin: PluginType.SCALARS,
            tag: 'tagA',
            runId: null,
          },
          {
            cardId: 'card2',
            plugin: PluginType.IMAGES,
            tag: 'tagA/Images',
            runId: 'run1',
            sample: 0,
          },
          {
            cardId: 'card3',
            plugin: PluginType.IMAGES,
            tag: 'tagB/meow/cat',
            runId: 'run1',
            sample: 0,
          },
        ]
      );

      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      // Group name includes card count if > 1.
      expect(getCardGroupCounts(fixture)).toEqual(['2 cards', '']);
      expect(getCardGroupNames(fixture.debugElement)).toEqual(['tagA', 'tagB']);

      expect(getCardsInGroup(fixture, 0).length).toBe(2);
      expect(getCardsInGroup(fixture, 1).length).toBe(1);
    });

    it('renders plugins', async () => {
      store.overrideSelector(
        common_selectors.getSortedRenderableCardIdsWithMetadata,
        [
          {
            cardId: 'card1',
            plugin: PluginType.SCALARS,
            tag: 'tagA',
            runId: null,
          },
          {
            cardId: 'card2',
            plugin: PluginType.IMAGES,
            tag: 'tagB',
            runId: 'run1',
            sample: 0,
          },
        ]
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(getCardContents(getCards(fixture.debugElement))).toEqual([
        'scalars: card1',
        'images: card2',
      ]);
    });

    it('filters out plugin type based on filtered plugin type', () => {
      store.overrideSelector(
        selectors.getMetricsFilteredPluginTypes,
        new Set<PluginType>([PluginType.IMAGES, PluginType.HISTOGRAMS])
      );
      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([['run1', true]])
      );
      store.overrideSelector(selectors.getNonEmptyCardIdsWithMetadata, [
        {
          cardId: 'card1',
          plugin: PluginType.SCALARS,
          tag: 'tagA',
          runId: null,
        },
        {
          cardId: 'card2',
          plugin: PluginType.IMAGES,
          tag: 'tagB',
          runId: 'run1',
          sample: 0,
        },
      ]);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(getCardContents(getCards(fixture.debugElement))).toEqual([
        'images: card2',
      ]);
    });

    it('handles going from non-empty cardList to empty cardList', async () => {
      store.overrideSelector(selectors.getNonEmptyCardIdsWithMetadata, [
        {
          cardId: 'card1',
          plugin: PluginType.SCALARS,
          tag: 'tagA',
          runId: null,
        },
      ]);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();
      expect(fixture.debugElement.queryAll(By.css('.card-group')).length).toBe(
        1
      );

      store.overrideSelector(selectors.getNonEmptyCardIdsWithMetadata, []);
      store.refreshState();
      fixture.detectChanges();

      expect(fixture.debugElement.queryAll(By.css('.card-group')).length).toBe(
        0
      );
    });

    describe('lazy loading', () => {
      function createScalarCardMetadata(count: number) {
        const results: CardIdWithMetadata[] = [];
        for (let i = 0; i < count; i++) {
          results.push({
            cardId: `card${i}`,
            plugin: PluginType.SCALARS,
            tag: `tag${i}`,
            runId: null,
          });
        }
        return results;
      }

      function buildIntersectionObserverEntry(
        override: Partial<IntersectionObserverEntry> & {target: Element}
      ): IntersectionObserverEntry {
        return {
          time: 0,
          isIntersecting: false,
          boundingClientRect: new DOMRectReadOnly(),
          intersectionRatio: override.isIntersecting ? 1 : 0,
          intersectionRect: override.isIntersecting
            ? new DOMRectReadOnly(0, 0, 100, 100)
            : new DOMRectReadOnly(),
          rootBounds: new DOMRectReadOnly(),
          ...override,
        };
      }

      function simulateIntersection(
        cardObserver: CardObserver,
        entries: Array<Partial<IntersectionObserverEntry> & {target: Element}>
      ) {
        cardObserver.onCardIntersectionForTest(
          entries.map(buildIntersectionObserverEntry)
        );
      }

      it('reuses the same observer for multiple cards', () => {
        store.overrideSelector(
          selectors.getNonEmptyCardIdsWithMetadata,
          createScalarCardMetadata(3)
        );
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const directives = getCardLazyLoaders(getCards(fixture.debugElement));
        const cardObservers = directives.map((x) => x.cardObserver);
        expect(cardObservers.length).toBe(3);
        expect(cardObservers.every((x) => x === cardObservers[0])).toBe(true);
      });

      it('dispatches actions when observers fire', () => {
        store.overrideSelector(
          selectors.getNonEmptyCardIdsWithMetadata,
          createScalarCardMetadata(3)
        );
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const directives = getCardLazyLoaders(getCards(fixture.debugElement));
        const cardObserver = directives[0].cardObserver!;
        simulateIntersection(cardObserver, [
          {
            time: 10,
            target: directives[0].hostForTest().nativeElement,
            isIntersecting: true,
          },
        ]);

        expect(dispatchedActions).toEqual([
          actions.cardVisibilityChanged({
            enteredCards: [
              {
                elementId: jasmine.any(Symbol) as any,
                cardId: directives[0].cardId,
              },
            ],
            exitedCards: [],
          }),
        ]);

        simulateIntersection(cardObserver, [
          {
            time: 20,
            target: directives[0].hostForTest().nativeElement,
            isIntersecting: false,
          },
          {
            time: 20,
            target: directives[1].hostForTest().nativeElement,
            isIntersecting: true,
          },
          {
            time: 20,
            target: directives[2].hostForTest().nativeElement,
            isIntersecting: true,
          },
        ]);

        expect(dispatchedActions).toEqual([
          actions.cardVisibilityChanged({
            enteredCards: [
              {
                elementId: jasmine.any(Symbol) as any,
                cardId: directives[0].cardId,
              },
            ],
            exitedCards: [],
          }),
          actions.cardVisibilityChanged({
            enteredCards: [
              {
                elementId: jasmine.any(Symbol) as any,
                cardId: directives[1].cardId,
              },
              {
                elementId: jasmine.any(Symbol) as any,
                cardId: directives[2].cardId,
              },
            ],
            exitedCards: [
              {
                elementId: jasmine.any(Symbol) as any,
                cardId: directives[0].cardId,
              },
            ],
          }),
        ]);
      });
    });

    describe('pagination', () => {
      beforeEach(() => {
        store.overrideSelector(settingsSelectors.getPageSize, 2);
        store.overrideSelector(
          common_selectors.getSortedRenderableCardIdsWithMetadata,
          [
            {
              cardId: 'card1',
              plugin: PluginType.SCALARS,
              tag: 'tagA/Scalars',
              runId: null,
            },
            {
              cardId: 'card2',
              plugin: PluginType.IMAGES,
              tag: 'tagA/Images',
              runId: 'run1',
              sample: 0,
            },
            {
              cardId: 'card3',
              plugin: PluginType.HISTOGRAMS,
              tag: 'tagA/Hist',
              runId: 'run1',
              sample: 0,
            },
          ]
        );
        store.overrideSelector(getMetricsTagGroupExpansionState, true);
      });

      it('renders only single page', () => {
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        expect(getCardsInGroup(fixture, 0).length).toBe(2);
        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'histograms: card3',
          'images: card2',
        ]);

        store.overrideSelector(settingsSelectors.getPageSize, 10);
        store.refreshState();
        fixture.detectChanges();
        expect(getCardsInGroup(fixture, 0).length).toBe(3);
      });

      it('responds to page size changes', () => {
        store.overrideSelector(getMetricsTagGroupExpansionState, true);
        store.overrideSelector(
          common_selectors.getSortedRenderableCardIdsWithMetadata,
          createNScalarCards(20)
        );
        store.overrideSelector(settingsSelectors.getPageSize, 50);
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        expect(getCards(fixture.debugElement).length).toBe(20);
        expect(fixture.debugElement.query(PAGINATION_INPUT)).toBeNull();

        store.overrideSelector(settingsSelectors.getPageSize, 10);
        store.refreshState();
        fixture.detectChanges();

        expect(getCards(fixture.debugElement).length).toBe(10);
        assertPagination(fixture, 1, 2);

        store.overrideSelector(settingsSelectors.getPageSize, 3);
        store.refreshState();
        fixture.detectChanges();

        expect(getCards(fixture.debugElement).length).toBe(3);
        assertPagination(fixture, 1, 7);
      });

      it('navigates pages by click on buttons', fakeAsync(() => {
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const prevButton = fixture.debugElement.query(By.css('.prev'));
        const nextButton = fixture.debugElement.query(By.css('.next'));
        nextButton.nativeElement.click();
        store.overrideSelector(getMetricsTagGroupPageIndex, 1);
        store.refreshState();
        tick();
        fixture.detectChanges();

        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'scalars: card1',
        ]);
        assertPagination(fixture, 2, 2);

        // Clipped since we are at the max.
        nextButton.nativeElement.click();
        tick();
        fixture.detectChanges();

        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'scalars: card1',
        ]);
        assertPagination(fixture, 2, 2);

        prevButton.nativeElement.click();
        store.overrideSelector(getMetricsTagGroupPageIndex, 0);
        store.refreshState();
        tick();
        fixture.detectChanges();

        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'histograms: card3',
          'images: card2',
        ]);
        assertPagination(fixture, 1, 2);

        // Stay at 1 when clicking on prev from 1.
        prevButton.nativeElement.click();
        tick();
        fixture.detectChanges();

        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'histograms: card3',
          'images: card2',
        ]);
        assertPagination(fixture, 1, 2);
      }));

      function changeInputValue(
        fixture: ComponentFixture<MainViewContainer>,
        newIndex: number
      ) {
        const input = fixture.debugElement.query(
          By.css('.pagination-input input')
        );
        sendKeys(fixture, input, String(newIndex));
        sendKey(fixture, input, {
          type: KeyType.SPECIAL,
          prevString: String(newIndex),
          key: 'Enter',
          startingCursorIndex: 0,
        });
        input.triggerEventHandler('change', {target: input.nativeElement});
        fixture.detectChanges();
      }

      it('navigates when interacting with the input', fakeAsync(() => {
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        changeInputValue(fixture, 2);
        store.overrideSelector(getMetricsTagGroupPageIndex, 1);
        store.refreshState();
        tick();
        fixture.detectChanges();
        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'scalars: card1',
        ]);

        changeInputValue(fixture, 1);
        store.overrideSelector(getMetricsTagGroupPageIndex, 0);
        store.refreshState();
        tick();
        fixture.detectChanges();
        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'histograms: card3',
          'images: card2',
        ]);

        // clips to the max length.
        changeInputValue(fixture, 5);
        store.overrideSelector(getMetricsTagGroupPageIndex, 1);
        store.refreshState();
        tick();
        fixture.detectChanges();
        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'scalars: card1',
        ]);

        // clips to the min.
        changeInputValue(fixture, -2);
        store.overrideSelector(getMetricsTagGroupPageIndex, 0);
        store.refreshState();
        tick();
        fixture.detectChanges();
        expect(getCardContents(getCardsInGroup(fixture, 0))).toEqual([
          'histograms: card3',
          'images: card2',
        ]);
      }));

      it('rectifies the input to be max/min', () => {
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        changeInputValue(fixture, 2000);
        assertPagination(fixture, 2, 2);

        changeInputValue(fixture, -10);
        assertPagination(fixture, 1, 2);
      });

      it('does not cause inf loop when items=[] with rectification', () => {
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        store.overrideSelector(
          common_selectors.getSortedRenderableCardIdsWithMetadata,
          []
        );
        store.refreshState();
        fixture.detectChanges();

        expect(
          fixture.debugElement.queryAll(By.css('.card-group')).length
        ).toBe(0);
      });
    });

    describe('card width setting', () => {
      beforeEach(() => {
        store.overrideSelector(selectors.getNonEmptyCardIdsWithMetadata, [
          {
            cardId: 'card1',
            plugin: PluginType.SCALARS,
            tag: 'tagA',
            runId: null,
          },
        ]);
      });

      it('sets the min width to be cardMinWidth', () => {
        store.overrideSelector(selectors.getMetricsCardMinWidth, 500);
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        expect(
          fixture.debugElement.query(By.css('.card-grid')).styles[
            'grid-template-columns'
          ]
        ).toBe('repeat(auto-fill, minmax(min(100%, 500px), 1fr))');
      });

      it('does not set the max width with invalid width value', () => {
        store.overrideSelector(selectors.getMetricsCardMinWidth, null);
        let fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        expect(
          fixture.debugElement.query(By.css('.card-grid')).styles[
            'grid-template-columns'
          ]
        ).toBe('');

        store.overrideSelector(selectors.getMetricsCardMinWidth, -50);
        fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();
        expect(
          fixture.debugElement.query(By.css('.card-grid')).styles[
            'grid-template-columns'
          ]
        ).toBe('');

        store.overrideSelector(selectors.getMetricsCardMinWidth, 20);
        fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        expect(
          fixture.debugElement.query(By.css('.card-grid')).styles[
            'grid-template-columns'
          ]
        ).toBe('');

        store.overrideSelector(selectors.getMetricsCardMinWidth, 10000);
        fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        expect(
          fixture.debugElement.query(By.css('.card-grid')).styles[
            'grid-template-columns'
          ]
        ).toBe('');
      });

      it('resets the card min width', () => {
        const getMetricsCardMinWidthSubject = new ReplaySubject<number | null>(
          1
        );
        getMetricsCardMinWidthSubject.next(500);
        selectSpy
          .withArgs(getMetricsCardMinWidth)
          .and.returnValue(getMetricsCardMinWidthSubject);
        let fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        expect(
          fixture.debugElement.query(By.css('.card-grid')).styles[
            'grid-template-columns'
          ]
        ).toBe('repeat(auto-fill, minmax(min(100%, 500px), 1fr))');

        getMetricsCardMinWidthSubject.next(null);
        fixture.detectChanges();

        expect(
          fixture.debugElement.query(By.css('.card-grid')).styles[
            'grid-template-columns'
          ]
        ).toBe('');
      });
    });
  });

  describe('expansion', () => {
    let selectSpy: jasmine.Spy;

    beforeEach(() => {
      selectSpy = spyOn(store, 'select').and.callThrough();
      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, jasmine.any(String))
        .and.throwError(
          'getMetricsTagGroupExpansionState called with unknown groupName'
        );

      store.overrideSelector(settingsSelectors.getPageSize, 2);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(5)
      );
    });

    it('renders 0 cards in a collapsed group', () => {
      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, 'tagA')
        .and.returnValue(of(false));
      store.overrideSelector(settingsSelectors.getPageSize, 5);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(10)
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(fixture.debugElement.query(EXPAND_BUTTON)).not.toBeNull();
      expect(getCardContents(getCards(fixture.debugElement))).toEqual([]);
    });

    it('renders N = items.length cards when N < pageSize and expanded', () => {
      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, 'tagA')
        .and.returnValue(of(true));
      store.overrideSelector(settingsSelectors.getPageSize, 10);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(4)
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(fixture.debugElement.query(EXPAND_BUTTON)).not.toBeNull();
      expect(getCardContents(getCards(fixture.debugElement))).toEqual([
        'scalars: card0',
        'scalars: card1',
        'scalars: card2',
        'scalars: card3',
      ]);
    });

    it('renders N = pageSize cards when items.length < N and expanded', () => {
      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, 'tagA')
        .and.returnValue(of(true));
      store.overrideSelector(settingsSelectors.getPageSize, 5);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(10)
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(fixture.debugElement.query(EXPAND_BUTTON)).not.toBeNull();
      expect(getCards(fixture.debugElement).length).toBe(5);
    });

    it('does not render next or prev when collapsed', () => {
      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, 'tagA')
        .and.returnValue(of(false));
      store.overrideSelector(settingsSelectors.getPageSize, 5);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(15)
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.prev'))).toBeNull();
      expect(fixture.debugElement.query(By.css('.next'))).toBeNull();
    });

    it('does not render next or prev when items.length <= pageSize and expanded', () => {
      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, 'tagA')
        .and.returnValue(of(true));
      store.overrideSelector(settingsSelectors.getPageSize, 5);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(3)
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.prev'))).toBeNull();
      expect(fixture.debugElement.query(By.css('.next'))).toBeNull();
    });

    it('responds to expansion change', () => {
      const getExpansionStateSubject = new ReplaySubject<boolean>(1);
      getExpansionStateSubject.next(false);
      selectSpy
        .withArgs(getMetricsTagGroupExpansionState, 'tagA')
        .and.returnValue(getExpansionStateSubject);
      store.overrideSelector(settingsSelectors.getPageSize, 5);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(10)
      );
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(getCards(fixture.debugElement).length).toBe(0);

      getExpansionStateSubject.next(true);
      fixture.detectChanges();

      expect(getCards(fixture.debugElement).length).toBe(5);

      getExpansionStateSubject.next(false);
      fixture.detectChanges();

      expect(getCards(fixture.debugElement).length).toBe(0);
    });

    it(
      'dispatches `metricsTagGroupExpansionChanged` action when expansion ' +
        'toggle is clicked',
      () => {
        selectSpy
          .withArgs(getMetricsTagGroupExpansionState, 'tagA')
          .and.returnValue(of(true));
        store.overrideSelector(settingsSelectors.getPageSize, 5);
        store.overrideSelector(
          selectors.getNonEmptyCardIdsWithMetadata,
          createNScalarCards(10)
        );
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        fixture.debugElement.query(EXPAND_BUTTON).nativeElement.click();
        expect(dispatchedActions).toEqual([
          actions.metricsTagGroupExpansionChanged({tagGroup: 'tagA'}),
        ]);
      }
    );
  });

  describe('filter view', () => {
    beforeEach(() => {
      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([
          ['run1', true],
          ['run2', true],
        ])
      );
      store.overrideSelector(selectors.getNonEmptyCardIdsWithMetadata, [
        {
          cardId: 'card1',
          plugin: PluginType.SCALARS,
          tag: 'tagA',
          runId: null,
        },
        {
          cardId: 'card2',
          plugin: PluginType.IMAGES,
          tag: 'tagA/Images',
          runId: 'run1',
          sample: 0,
        },
        {
          cardId: 'card3',
          plugin: PluginType.IMAGES,
          tag: 'tagB/meow/cat',
          runId: 'run2',
          sample: 0,
        },
      ]);
      store.overrideSelector(
        common_selectors.TEST_ONLY.getScalarTagsForRunSelection,
        new Set(['tagA'])
      );
    });

    it('preloads expanded groups within one viewport of their actual DOM bounds', fakeAsync(() => {
      const root = document.createElement('div');
      const host = document.createElement('div');
      root.appendChild(host);
      Object.defineProperty(root, 'clientHeight', {value: 1148});
      Object.defineProperty(host, 'clientWidth', {value: 1568});
      spyOn(root, 'getBoundingClientRect').and.returnValue(
        new DOMRect(0, 0, 1568, 1148)
      );
      spyOn(host, 'getBoundingClientRect').and.returnValue(
        new DOMRect(0, 0, 1568, 3000)
      );
      const view = new CardGroupsComponent(
        new ElementRef(host),
        {markForCheck() {}} as ChangeDetectorRef,
        TestBed.inject(NgZone),
        {getElementRef: () => new ElementRef(root)} as unknown as CdkScrollable
      );
      view.cardGroups = [
        'far-above',
        'above',
        'visible',
        'below',
        'far-below',
      ].map((groupName) => ({
        groupName,
        totalCards: 100,
        items: [],
      }));
      [-1748, -1000, 600, 1148, 2296].forEach((top) => {
        const group = document.createElement('div');
        group.className = 'card-group';
        host.appendChild(group);
        spyOn(group, 'getBoundingClientRect').and.returnValue(
          new DOMRect(0, top, 1568, 600)
        );
      });
      view.catalog = {
        groupOffset: 0,
        totalGroups: 5,
        expanded: new Map(
          view.cardGroups.map(({groupName}) => [groupName, true])
        ),
        pages: new Map(),
        pageSize: 12,
        cardMinWidth: 335,
        scope: 'selected-run',
        viewport: {
          groupOffset: 0,
          groupLimit: 40,
          visibleGroups: [],
          filteredOffset: 0,
          filteredLimit: 40,
        },
      };
      const requested = jasmine.createSpy('viewport requested');
      view.viewportChanged.subscribe(requested);
      view.ngAfterViewInit();
      tick(16);
      expect(requested).toHaveBeenCalledWith(
        jasmine.objectContaining({visibleGroups: ['above', 'visible', 'below']})
      );
      view.ngOnDestroy();
    }));

    it('retains unloaded category height but allows intrinsic loaded content to shrink', fakeAsync(() => {
      const root = document.createElement('div');
      const host = document.createElement('div');
      const group = document.createElement('div');
      group.className = 'card-group';
      const grid = document.createElement('div');
      grid.className = 'card-grid';
      group.appendChild(grid);
      const gridRect = spyOn(grid, 'getBoundingClientRect').and.returnValue(
        new DOMRect(0, 41, 400, 1558)
      );
      host.appendChild(group);
      root.appendChild(host);
      Object.defineProperty(root, 'clientHeight', {value: 600});
      Object.defineProperty(root, 'scrollTop', {value: 0, writable: true});
      Object.defineProperty(root, 'scrollHeight', {value: 1600});
      Object.defineProperty(host, 'clientWidth', {value: 400});
      spyOn(root, 'getBoundingClientRect').and.returnValue(
        new DOMRect(0, 0, 400, 600)
      );
      spyOn(host, 'getBoundingClientRect').and.callFake(
        () => new DOMRect(0, -root.scrollTop, 400, 1600)
      );
      const groupRect = spyOn(group, 'getBoundingClientRect').and.callFake(
        () => {
          expect(NgZone.isInAngularZone()).toBeFalse();
          return new DOMRect(0, 0, 400, 1600);
        }
      );
      const markForCheck = jasmine.createSpy('markForCheck');
      const zone = TestBed.inject(NgZone);
      const view = new CardGroupsComponent(
        new ElementRef(host),
        {markForCheck} as unknown as ChangeDetectorRef,
        zone,
        {getElementRef: () => new ElementRef(root)} as unknown as CdkScrollable
      );
      view.cardGroups = [
        {groupName: 'table', totalCards: 1, items: createNScalarCards(1)},
      ];
      view.catalog = {
        groupOffset: 0,
        totalGroups: 1,
        expanded: new Map([['table', true]]),
        pages: new Map(),
        pageSize: 12,
        cardMinWidth: 335,
        scope: 'selected-run',
        viewport: {
          groupOffset: 0,
          groupLimit: 40,
          visibleGroups: [],
          filteredOffset: 0,
          filteredLimit: 40,
        },
      };
      view.ngOnChanges({
        catalog: new SimpleChange(null, view.catalog, true),
      });
      zone.run(() => view.ngAfterViewInit());
      tick(32);
      expect(view.reservedHeight(view.cardGroups[0])).toBe(1599);

      const previousGroups = view.cardGroups;
      view.cardGroups = [{groupName: 'table', totalCards: 1, items: []}];
      // An unloaded grid's natural height is smaller than its loaded run table.
      gridRect.and.returnValue(new DOMRect(0, 41, 400, 352));
      view.ngOnChanges({
        cardGroups: new SimpleChange(previousGroups, view.cardGroups, false),
      });
      tick(16);
      expect(view.reservedHeight(view.cardGroups[0])).toBe(1599);

      const enterAngular = spyOn(zone, 'run').and.callThrough();
      markForCheck.calls.reset();
      root.scrollTop = 10;
      groupRect.calls.reset();
      root.dispatchEvent(new Event('scroll'));
      tick(16);
      expect(enterAngular).not.toHaveBeenCalled();
      expect(markForCheck).not.toHaveBeenCalled();
      expect(groupRect).not.toHaveBeenCalled();

      // The outer group still has its old reservation when loaded content
      // shrinks; measuring that box would permanently retain 1599px.
      const unloadedGroups = view.cardGroups;
      view.cardGroups = [
        {groupName: 'table', totalCards: 1, items: createNScalarCards(1)},
      ];
      view.ngOnChanges({
        cardGroups: new SimpleChange(unloadedGroups, view.cardGroups, false),
      });
      tick(16);
      expect(view.reservedHeight(view.cardGroups[0])).toBe(393);
      view.ngOnDestroy();
    }));

    it('requests the final categories at a compressed catalog end', fakeAsync(() => {
      const root = document.createElement('div');
      const host = document.createElement('div');
      root.appendChild(host);
      Object.defineProperties(root, {
        clientHeight: {value: 655},
        scrollHeight: {value: 8_000_000},
        scrollTop: {value: 7_999_345, writable: true},
      });
      Object.defineProperty(host, 'clientWidth', {value: 837});
      spyOn(root, 'getBoundingClientRect').and.returnValue(
        new DOMRect(0, 0, 837, 655)
      );
      spyOn(host, 'getBoundingClientRect').and.callFake(
        () => new DOMRect(0, -root.scrollTop, 837, 8_000_000)
      );
      const view = new CardGroupsComponent(
        new ElementRef(host),
        {markForCheck() {}} as ChangeDetectorRef,
        TestBed.inject(NgZone),
        {getElementRef: () => new ElementRef(root)} as unknown as CdkScrollable
      );
      view.catalog = {
        groupOffset: 0,
        totalGroups: 1_000_003,
        expanded: new Map(),
        pages: new Map(),
        pageSize: 12,
        cardMinWidth: 335,
        scope: 'selected-run',
        viewport: {
          groupOffset: 0,
          groupLimit: 40,
          visibleGroups: [],
          filteredOffset: 0,
          filteredLimit: 40,
        },
      };
      const requested = jasmine.createSpy('viewport requested');
      view.viewportChanged.subscribe(requested);
      view.ngAfterViewInit();
      tick(16);
      // A compressed spacer's last viewport covers far more categories than
      // one window; the end must still map to the window that finishes it.
      const {groupOffset, groupLimit} = requested.calls.mostRecent().args[0];
      expect(groupOffset).toBeLessThan(view.catalog.totalGroups);
      expect(groupOffset + groupLimit).toBeGreaterThanOrEqual(
        view.catalog.totalGroups
      );
      view.ngOnDestroy();
    }));

    it('never writes the scroll position when a new window arrives', fakeAsync(() => {
      const root = document.createElement('div');
      const host = document.createElement('div');
      root.appendChild(host);
      let scrollTop = 4_000;
      const scrollTopWrites: number[] = [];
      Object.defineProperties(root, {
        clientHeight: {value: 655},
        scrollHeight: {value: 100_000},
        scrollTop: {
          get: () => scrollTop,
          set: (value: number) => {
            scrollTopWrites.push(value);
            scrollTop = value;
          },
        },
      });
      Object.defineProperty(host, 'clientWidth', {value: 837});
      spyOn(root, 'getBoundingClientRect').and.returnValue(
        new DOMRect(0, 0, 837, 655)
      );
      spyOn(host, 'getBoundingClientRect').and.callFake(
        () => new DOMRect(0, -root.scrollTop, 837, 100_000)
      );
      const view = new CardGroupsComponent(
        new ElementRef(host),
        {markForCheck() {}} as ChangeDetectorRef,
        TestBed.inject(NgZone),
        {getElementRef: () => new ElementRef(root)} as unknown as CdkScrollable
      );
      view.catalog = {
        groupOffset: 0,
        totalGroups: 2_000,
        expanded: new Map(),
        pages: new Map(),
        pageSize: 12,
        cardMinWidth: 335,
        scope: 'selected-run',
        viewport: {
          groupOffset: 0,
          groupLimit: 100,
          visibleGroups: [],
          filteredOffset: 0,
          filteredLimit: 40,
        },
      };
      view.ngAfterViewInit();
      tick(16);

      // The reader keeps scrolling between the response and the next frame.
      // Restoring a position captured at either moment would undo that input;
      // holding the content in place is left to browser scroll anchoring.
      const previousCatalog = view.catalog;
      view.catalog = {...previousCatalog, groupOffset: 60};
      view.cardGroups = Array.from({length: 100}, (_, index) => ({
        groupName: `category-${60 + index}`,
        items: [],
      }));
      view.ngOnChanges({
        catalog: new SimpleChange(previousCatalog, view.catalog, false),
        cardGroups: new SimpleChange([], view.cardGroups, false),
      });
      scrollTop = 4_600;
      root.dispatchEvent(new Event('scroll'));
      tick(32);

      expect(scrollTopWrites).toEqual([]);
      expect(root.scrollTop).toBe(4_600);
      view.ngOnDestroy();
    }));

    it('reaches the final cards when scrolling to a compressed catalog end', fakeAsync(() => {
      const root = document.createElement('div');
      const host = document.createElement('div');
      root.appendChild(host);
      Object.defineProperties(root, {
        clientHeight: {value: 655},
        scrollHeight: {value: 8_000_000},
        scrollTop: {value: 7_999_345, writable: true},
      });
      Object.defineProperty(host, 'clientWidth', {value: 837});
      spyOn(root, 'getBoundingClientRect').and.returnValue(
        new DOMRect(0, 0, 837, 655)
      );
      spyOn(host, 'getBoundingClientRect').and.callFake(
        () => new DOMRect(0, -root.scrollTop, 837, 8_000_000)
      );
      const view = new FilteredViewComponent(
        new ElementRef(host),
        {markForCheck() {}} as ChangeDetectorRef,
        TestBed.inject(NgZone),
        {getElementRef: () => new ElementRef(root)} as unknown as CdkScrollable
      );
      view.catalog = {
        totalCards: 1_000_000,
        filteredOffset: 0,
        cardMinWidth: 300,
        scope: 'selected-run',
        viewport: {
          groupOffset: 0,
          groupLimit: 40,
          visibleGroups: [],
          filteredOffset: 0,
          filteredLimit: 40,
        },
      };
      const requested = jasmine.createSpy('viewport requested');
      view.viewportChanged.subscribe(requested);
      view.ngAfterViewInit();
      tick(16);
      expect(requested).toHaveBeenCalledWith(
        jasmine.objectContaining({filteredOffset: 999_960, filteredLimit: 40})
      );
      const enterAngular = spyOn(
        TestBed.inject(NgZone),
        'run'
      ).and.callThrough();
      requested.calls.reset();
      tick(16);
      root.dispatchEvent(new Event('scroll'));
      tick(16);
      expect(requested).not.toHaveBeenCalled();
      expect(enterAngular).not.toHaveBeenCalled();
      // Buffer logical rows, not physical spacer pixels: a physical viewport
      // in the compressed middle can represent more cards than a whole window.
      root.scrollTop = 4_000_000;
      root.dispatchEvent(new Event('scroll'));
      tick(16);
      const {filteredOffset, filteredLimit} =
        requested.calls.mostRecent().args[0];
      const firstCard = 499_994;
      expect(filteredOffset).toBeLessThanOrEqual(firstCard);
      expect(filteredOffset + filteredLimit).toBeGreaterThan(firstCard);
      view.ngOnDestroy();
    }));

    function getFilterViewContainer(
      fixture: ComponentFixture<MainViewContainer>
    ): DebugElement {
      return fixture.debugElement.query(By.directive(FilteredViewContainer));
    }

    function getFilterviewCardContents(
      fixture: ComponentFixture<MainViewContainer>
    ) {
      return getCardContents(getCards(getFilterViewContainer(fixture)));
    }

    function createComponent(
      initialTagFilter: string
    ): ComponentFixture<MainViewContainer> {
      store.overrideSelector(selectors.getMetricsTagFilter, initialTagFilter);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();
      updateComponent(fixture);
      return fixture;
    }

    function updateComponent(fixture: ComponentFixture<MainViewContainer>) {
      tick(FILTER_VIEW_DEBOUNCE_IN_MS);
      fixture.detectChanges();
    }

    it('shows flat list of matching cards', fakeAsync(() => {
      const fixture = createComponent('tagA');

      expect(getCardGroupNames(getFilterViewContainer(fixture))).toEqual([]);
      expect(getFilterviewCardContents(fixture)).toEqual([
        'scalars: card1',
        'images: card2',
      ]);
    }));

    it('ignores case when matching the regex', fakeAsync(() => {
      const fixture = createComponent('taga');

      expect(getCardGroupNames(getFilterViewContainer(fixture))).toEqual([]);
      expect(getFilterviewCardContents(fixture)).toEqual([
        'scalars: card1',
        'images: card2',
      ]);
    }));

    it('filters out card based on plugin type and filteredPluginTypes', fakeAsync(() => {
      store.overrideSelector(
        selectors.getMetricsFilteredPluginTypes,
        new Set<PluginType>([PluginType.IMAGES, PluginType.HISTOGRAMS])
      );
      const fixture = createComponent('tagA');

      expect(getCardGroupNames(getFilterViewContainer(fixture))).toEqual([]);
      expect(getFilterviewCardContents(fixture)).toEqual(['images: card2']);
    }));

    it('removes the main view and hides pinned cards while filtering, then restores them', fakeAsync(() => {
      store.overrideSelector(common_selectors.getRenderablePinnedCards, [
        {cardId: 'card1', ...createCardMetadata(PluginType.SCALARS)},
        {cardId: 'card2', ...createCardMetadata(PluginType.IMAGES)},
      ]);
      const fixture = createComponent('');

      expect(
        fixture.debugElement.query(By.css('.main metrics-card-groups'))
      ).not.toBeNull();
      expect(
        getCardContents(
          getCards(
            fixture.debugElement.query(By.css('.main metrics-pinned-view'))
          )
        )
      ).toEqual(['scalars: card1', 'images: card2']);

      store.overrideSelector(selectors.getMetricsTagFilter, 'tagA');
      store.refreshState();
      fixture.detectChanges();
      updateComponent(fixture);

      const mainView = fixture.debugElement.query(
        By.css('.main metrics-card-groups')
      );
      expect(mainView).toBeNull();
      const pinnedViewDebugEl = fixture.debugElement.query(
        By.css('.main metrics-pinned-view')
      );
      expect(pinnedViewDebugEl.styles['display']).toBe('none');
      const cardContents = getCardContents(getCards(pinnedViewDebugEl));
      expect(cardContents).toEqual(['scalars: card1', 'images: card2']);
      expect(getFilterviewCardContents(fixture)).toEqual([
        'scalars: card1',
        'images: card2',
      ]);

      store.overrideSelector(selectors.getMetricsTagFilter, '');
      store.refreshState();
      updateComponent(fixture);

      expect(getFilterViewContainer(fixture)).toBeNull();
      expect(
        fixture.debugElement.query(By.css('.main metrics-card-groups'))
      ).not.toBeNull();
      expect(pinnedViewDebugEl.styles['display']).toBe('');
      expect(getCardContents(getCards(pinnedViewDebugEl))).toEqual([
        'scalars: card1',
        'images: card2',
      ]);
    }));

    it('updates the list on tagFilter change', fakeAsync(() => {
      const fixture = createComponent('tagA');

      store.overrideSelector(selectors.getMetricsTagFilter, 'tagA/');
      store.refreshState();
      updateComponent(fixture);

      expect(getFilterviewCardContents(fixture)).toEqual(['images: card2']);
    }));

    it('does not show the collapse/expand control', fakeAsync(() => {
      store.overrideSelector(settingsSelectors.getPageSize, 5);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(10)
      );
      const fixture = createComponent('tagA');

      expect(getFilterViewContainer(fixture).query(EXPAND_BUTTON)).toBeNull();
    }));

    it('does not limit number of items to 3', fakeAsync(() => {
      store.overrideSelector(settingsSelectors.getPageSize, 5);
      store.overrideSelector(
        common_selectors.getSortedRenderableCardIdsWithMetadata,
        createNScalarCards(10)
      );
      const fixture = createComponent('tagA');

      expect(getFilterviewCardContents(fixture)).toEqual([
        'scalars: card0',
        'scalars: card1',
        'scalars: card2',
        'scalars: card3',
        'scalars: card4',
      ]);
    }));

    it('shows an empty list when started with malformed regex filter', fakeAsync(() => {
      store.overrideSelector(settingsSelectors.getPageSize, 5);
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        createNScalarCards(10)
      );
      const fixture = createComponent('*');

      expect(getFilterviewCardContents(fixture)).toEqual([]);
    }));

    it('shows a warning when no cards match current query', fakeAsync(() => {
      store.overrideSelector(
        common_selectors.getSortedRenderableCardIdsWithMetadata,
        createNScalarCards(100)
      );
      const fixture = createComponent('^no_match_please$');

      expect(
        fixture.debugElement
          .query(By.css('metrics-filtered-view'))
          .nativeElement.textContent.trim()
      ).toContain(
        'No matches for tag filter /^no_match_please$/ out of 100 tags.'
      );
    }));

    it('shows a warning about unmatched plugin type', fakeAsync(() => {
      store.overrideSelector(
        selectors.getMetricsFilteredPluginTypes,
        new Set([PluginType.IMAGES, PluginType.HISTOGRAMS])
      );
      store.overrideSelector(
        common_selectors.getSortedRenderableCardIdsWithMetadata,
        createNScalarCards(100)
      );

      const fixture = createComponent('.');

      expect(
        fixture.debugElement
          .query(By.css('metrics-filtered-view'))
          .nativeElement.textContent.trim()
      ).toContain(
        'No matches for tag filter /./ and image or histogram ' +
          'visualization filter out of 100 tags.'
      );
    }));

    it(
      'shows previous list when changed to malformed regex and it shows ' +
        'the correct list when regex is fixed',
      fakeAsync(() => {
        store.overrideSelector(settingsSelectors.getPageSize, 5);
        store.overrideSelector(
          common_selectors.getSortedRenderableCardIdsWithMetadata,
          createNScalarCards(10)
        );

        const fixture = createComponent('tagA');

        store.overrideSelector(selectors.getMetricsTagFilter, 'tagA/Scalars_[');
        store.refreshState();
        updateComponent(fixture);

        expect(getFilterviewCardContents(fixture)).toEqual([
          'scalars: card0',
          'scalars: card1',
          'scalars: card2',
          'scalars: card3',
          'scalars: card4',
        ]);

        store.overrideSelector(
          selectors.getMetricsTagFilter,
          'tagA/Scalars_[0-2]'
        );
        store.refreshState();
        updateComponent(fixture);

        expect(getFilterviewCardContents(fixture)).toEqual([
          'scalars: card0',
          'scalars: card1',
          'scalars: card2',
        ]);
      })
    );

    it('hides single-run cards based on the run selection', fakeAsync(() => {
      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([
          ['run1', false],
          ['run2', true],
        ])
      );
      const fixture = createComponent('tag');

      expect(getFilterviewCardContents(fixture)).toEqual([
        'scalars: card1',
        'images: card3',
      ]);

      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([
          ['run1', true],
          ['run2', false],
        ])
      );
      store.refreshState();
      updateComponent(fixture);

      expect(getFilterviewCardContents(fixture)).toEqual([
        'scalars: card1',
        'images: card2',
      ]);
    }));

    describe('perf', () => {
      beforeEach(() => {
        store.overrideSelector(
          selectors.getCurrentRouteRunSelection,
          new Map([
            ['run1', true],
            ['run2', true],
          ])
        );
        store.overrideSelector(selectors.getNonEmptyCardIdsWithMetadata, [
          {
            cardId: 'card1',
            plugin: PluginType.SCALARS,
            tag: 'tagA',
            runId: null,
          },
          {
            cardId: 'card2',
            plugin: PluginType.IMAGES,
            tag: 'tagA/Images',
            runId: 'run1',
            sample: 0,
          },
          {
            cardId: 'card3',
            plugin: PluginType.IMAGES,
            tag: 'tagB/meow/cat',
            runId: 'run2',
            sample: 0,
          },
        ]);
      });

      it('does not update the card when irrelevant runSelection changes', fakeAsync(() => {
        store.overrideSelector(
          selectors.getCurrentRouteRunSelection,
          new Map([
            ['run1', true],
            ['run2', true],
          ])
        );
        const fixture = createComponent('tagA');
        const gridContainer = fixture.debugElement.query(
          By.directive(CardGridContainer)
        );

        const before = gridContainer.componentInstance.cardIdsWithMetadata;

        store.overrideSelector(
          selectors.getCurrentRouteRunSelection,
          new Map([
            ['run1', true],
            ['run2', true],
            ['run3', false],
          ])
        );
        store.refreshState();
        updateComponent(fixture);

        const after = gridContainer.componentInstance.cardIdsWithMetadata;
        expect(before).toBe(after);
      }));

      it('updates the card when relevant runSelection changes', fakeAsync(() => {
        // All scalar and image cards are rendered.
        store.overrideSelector(
          selectors.getCurrentRouteRunSelection,
          new Map([
            ['run1', true],
            ['run2', true],
          ])
        );
        const fixture = createComponent('tagA');
        const gridContainer = fixture.debugElement.query(
          By.directive(CardGridContainer)
        );

        const before = gridContainer.componentInstance.cardIdsWithMetadata;

        // While the scalar is still rendered, the image card ('card2') does
        // not render and, thus, should change the cardIdsWithMetadata.
        store.overrideSelector(
          selectors.getCurrentRouteRunSelection,
          new Map([
            ['run1', false],
            ['run2', true],
          ])
        );
        store.refreshState();
        updateComponent(fixture);

        const after = gridContainer.componentInstance.cardIdsWithMetadata;
        expect(before).not.toEqual(after);
      }));
    });
  });

  describe('pinned view', () => {
    function queryDirective(
      fixture: ComponentFixture<MainViewContainer>,
      directive: Type<any>
    ): DebugElement {
      return fixture.debugElement.query(By.directive(directive));
    }

    it('only shows a pinned section when there are pinned cards', () => {
      store.overrideSelector(common_selectors.getRenderablePinnedCards, []);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const pinnedViewDebugEl = queryDirective(fixture, PinnedViewContainer);
      expect(pinnedViewDebugEl.query(By.css('.group-toolbar'))).toBeNull();

      store.overrideSelector(common_selectors.getRenderablePinnedCards, [
        {cardId: 'card1', ...createCardMetadata()},
      ]);
      store.refreshState();
      fixture.detectChanges();

      expect(pinnedViewDebugEl.query(By.css('.group-toolbar'))).toBeTruthy();
    });

    it('shows pinned card copies', () => {
      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([['run1', true]])
      );
      store.overrideSelector(common_selectors.getRenderablePinnedCards, [
        {cardId: 'card1', ...createCardMetadata(PluginType.SCALARS)},
        {cardId: 'card2', ...createCardMetadata(PluginType.IMAGES)},
      ]);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const pinnedViewDebugEl = queryDirective(fixture, PinnedViewContainer);
      const cardContents = getCardContents(getCards(pinnedViewDebugEl));
      expect(cardContents).toEqual(['scalars: card1', 'images: card2']);
    });

    it('ignores the run selection filter', () => {
      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([['run1', false]])
      );
      const originalCardMetadata = [
        {
          cardId: 'card1',
          plugin: PluginType.IMAGES,
          tag: 'tagA/Images',
          runId: 'run1',
          sample: 0,
        },
      ];
      store.overrideSelector(
        selectors.getNonEmptyCardIdsWithMetadata,
        originalCardMetadata
      );
      store.overrideSelector(common_selectors.getRenderablePinnedCards, [
        {...originalCardMetadata[0], cardId: 'pinnedCopy1'},
      ]);
      store.overrideSelector(selectors.getMetricsTagFilter, '');
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const pinnedViewDebugEl = queryDirective(fixture, PinnedViewContainer);
      const cardContents = getCardContents(getCards(pinnedViewDebugEl));
      expect(cardContents).toEqual(['images: pinnedCopy1']);
    });

    it('ignores filteredPluginTypes', () => {
      store.overrideSelector(
        selectors.getMetricsFilteredPluginTypes,
        new Set([PluginType.IMAGES])
      );
      store.overrideSelector(
        selectors.getCurrentRouteRunSelection,
        new Map([['run1', true]])
      );
      store.overrideSelector(common_selectors.getRenderablePinnedCards, [
        {cardId: 'card1', ...createCardMetadata(PluginType.SCALARS)},
        {cardId: 'card2', ...createCardMetadata(PluginType.IMAGES)},
      ]);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const pinnedViewDebugEl = queryDirective(fixture, PinnedViewContainer);
      const cardContents = getCardContents(getCards(pinnedViewDebugEl));
      expect(cardContents).toEqual(['scalars: card1', 'images: card2']);
    });

    describe('new pinned indicator', () => {
      const byCss = {
        INDICATOR: By.css('.new-card-pinned'),
      };

      it('does not show any indicator when no cards ever pinned', () => {
        store.overrideSelector(selectors.getLastPinnedCardTime, 0);
        store.refreshState();

        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const indicator = fixture.debugElement.query(byCss.INDICATOR);
        expect(indicator).toBeNull();
      });

      it('does not show any indicator if card pinned before load', () => {
        store.overrideSelector(selectors.getLastPinnedCardTime, 100);
        store.refreshState();

        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const indicator = fixture.debugElement.query(byCss.INDICATOR);
        expect(indicator).toBeNull();
      });

      it('shows an indication when pin a new card', () => {
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        store.overrideSelector(common_selectors.getRenderablePinnedCards, [
          {cardId: 'pinned', ...createCardMetadata()},
        ]);
        store.overrideSelector(selectors.getLastPinnedCardTime, 100);
        store.refreshState();
        fixture.detectChanges();

        const indicator = fixture.debugElement.query(byCss.INDICATOR);
        expect(indicator).toBeTruthy();
      });
    });

    describe('clear all pins button', () => {
      beforeEach(() => {
        store.overrideSelector(selectors.getEnableGlobalPins, true);
      });

      it('does not show the button if getEnableGlobalPins is false', () => {
        store.overrideSelector(selectors.getEnableGlobalPins, false);
        store.overrideSelector(common_selectors.getRenderablePinnedCards, []);
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const clearAllButton = fixture.debugElement.query(
          By.css('[aria-label="Clear all pinned cards"]')
        );
        expect(clearAllButton).toBeNull();
      });

      it('does not show the button if there is no pinned card', () => {
        store.overrideSelector(common_selectors.getRenderablePinnedCards, []);
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const clearAllButton = fixture.debugElement.query(
          By.css('[aria-label="Clear all pinned cards"]')
        );
        expect(clearAllButton).toBeNull();
      });

      it('shows the button if there is a pinned card', () => {
        store.overrideSelector(common_selectors.getRenderablePinnedCards, [
          {cardId: 'card1', ...createCardMetadata(PluginType.SCALARS)},
          {cardId: 'card2', ...createCardMetadata(PluginType.IMAGES)},
        ]);
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const clearAllButton = fixture.debugElement.query(
          By.css('[aria-label="Clear all pinned cards"]')
        );
        expect(clearAllButton).toBeTruthy();
      });

      it('dispatch clear all action when the button is clicked', () => {
        store.overrideSelector(common_selectors.getRenderablePinnedCards, [
          {cardId: 'card1', ...createCardMetadata(PluginType.SCALARS)},
          {cardId: 'card2', ...createCardMetadata(PluginType.IMAGES)},
        ]);
        const fixture = TestBed.createComponent(MainViewContainer);
        fixture.detectChanges();

        const clearAllButton = fixture.debugElement.query(
          By.css('[aria-label="Clear all pinned cards"]')
        );
        clearAllButton.nativeElement.click();

        expect(dispatchedActions).toEqual([
          actions.metricsClearAllPinnedCards(),
        ]);
      });
    });
  });

  describe('slideout menu', () => {
    it('does not render slideout menu when sidepanel when closed', () => {
      store.overrideSelector(selectors.isMetricsSettingsPaneOpen, false);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const slideoutMenu = fixture.debugElement.query(
        By.css('.slide-out-menu')
      );
      expect(slideoutMenu).toBeFalsy();
    });

    it('renders non-expanded slideout menu when closed', () => {
      store.overrideSelector(selectors.isMetricsSettingsPaneOpen, true);
      store.overrideSelector(selectors.isMetricsSlideoutMenuOpen, false);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const slideoutMenu = fixture.debugElement.query(
        By.css('.slide-out-menu')
      );
      expect(slideoutMenu).toBeTruthy();

      expect(
        slideoutMenu.nativeElement.classList.contains('slide-out-menu-expanded')
      ).toBe(false);
    });

    it('renders expanded slideout menu when open', () => {
      store.overrideSelector(selectors.isMetricsSettingsPaneOpen, true);
      store.overrideSelector(selectors.isMetricsSlideoutMenuOpen, true);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const slideoutMenu = fixture.debugElement.query(
        By.css('.slide-out-menu')
      );
      expect(slideoutMenu).toBeTruthy();

      expect(
        slideoutMenu.nativeElement.classList.contains('slide-out-menu-expanded')
      ).toBe(true);
    });
  });

  describe('sidepane', () => {
    it('resizes settings with the keyboard within bounds', () => {
      store.overrideSelector(selectors.isMetricsSettingsPaneOpen, true);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();
      const separator =
        fixture.nativeElement.querySelector('.settings-resizer');
      function resize(key: string) {
        separator.dispatchEvent(new KeyboardEvent('keydown', {key}));
        fixture.detectChanges();
        return Number(separator.getAttribute('aria-valuenow'));
      }
      expect(resize('ArrowLeft')).toBe(284);
      expect(resize('Home')).toBe(240);
      expect(resize('ArrowRight')).toBe(240);
      expect(resize('End')).toBe(480);
      expect(resize('ArrowLeft')).toBe(480);
    });

    it('focuses charts without overwriting the saved settings preference', () => {
      store.overrideSelector(selectors.isMetricsSettingsPaneOpen, true);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();
      const focus = jasmine.createSpy('focus');
      fixture.componentInstance.focusChartsChange.subscribe(focus);
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'g'}));
      expect(focus).toHaveBeenCalledOnceWith(true);
      fixture.componentRef.setInput('focusCharts', true);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.sidebar')).toBeNull();
      fixture.nativeElement.querySelector('.settings-button').click();
      expect(focus).toHaveBeenCalledWith(false);
      expect(dispatchedActions).toEqual([]);
    });
    it('renders settings pane opened when store says it is opened', () => {
      store.overrideSelector(selectors.isMetricsSettingsPaneOpen, true);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.sidebar'))).toBeTruthy();

      store.overrideSelector(selectors.isMetricsSettingsPaneOpen, false);
      store.refreshState();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.sidebar'))).toBeFalsy();
    });

    it('fires action when toggling a gear button', () => {
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      const settingsButton = fixture.debugElement.query(
        By.css('[aria-label="Toggle settings side pane"]')
      );
      settingsButton.nativeElement.click();
      expect(dispatchedActions).toEqual([actions.metricsSettingsPaneToggled()]);
    });

    it('dispatches closed action when clicked on sidepane close button', () => {
      store.overrideSelector(selectors.isMetricsSettingsPaneOpen, true);
      const fixture = TestBed.createComponent(MainViewContainer);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.sidebar'))).toBeTruthy();

      const closeButton = fixture.debugElement.query(
        By.css('[aria-label="Close side pane"]')
      );
      closeButton.nativeElement.click();

      expect(dispatchedActions).toEqual([actions.metricsSettingsPaneClosed()]);
    });
  });
});

// Categories are deliberately taller than the 41px the catalog estimates, as
// expanded ones are: replacing rendered categories with an estimate, or the
// reverse, then moves everything after them unless the browser compensates.
@Component({
  standalone: false,
  selector: 'testable-catalog',
  template: `
    <div cdkScrollable class="testable-catalog-scroller">
      <metrics-card-groups-component
        [cardGroups]="cardGroups"
        [catalog]="catalog"
      ></metrics-card-groups-component>
    </div>
  `,
  styles: [
    `
      .testable-catalog-scroller {
        height: 300px;
        overflow-y: scroll;
      }
      .testable-catalog-scroller .card-group {
        height: 60px;
      }
    `,
  ],
  encapsulation: ViewEncapsulation.None,
})
class TestableCatalog {
  cardGroups: CatalogCardGroup[] = [];
  catalog: CatalogGroupView | null = null;
}

describe('catalog scroll anchoring', () => {
  let fixture: ComponentFixture<TestableCatalog>;
  let scroller: HTMLElement;

  function showWindow(groupOffset: number) {
    fixture.componentInstance.cardGroups = Array.from(
      {length: 60},
      (_, index) => ({groupName: `category-${groupOffset + index}`, items: []})
    );
    fixture.componentInstance.catalog = {
      groupOffset,
      totalGroups: 1000,
      expanded: new Map(),
      pages: new Map(),
      pageSize: 12,
      cardMinWidth: null,
      scope: 'selected-run',
      viewport: {
        groupOffset,
        groupLimit: 60,
        visibleGroups: [],
        filteredOffset: 0,
        filteredLimit: 40,
      },
    };
    fixture.detectChanges();
  }

  function nextFrame() {
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  }

  function offsetInViewport(element: Element) {
    return (
      element.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    );
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScrollingModule],
      declarations: [CardGroupsComponent, TestableCatalog],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    fixture = TestBed.createComponent(TestableCatalog);
    scroller = fixture.nativeElement.querySelector(
      '.testable-catalog-scroller'
    );
    showWindow(0);
  });

  it('holds rendered categories in place when the window moves', async () => {
    scroller.scrollTop = 40 * 60 + 10;
    await nextFrame();
    const category = scroller.querySelectorAll('.card-group')[40];
    expect(offsetInViewport(category)).toBe(-10);

    // 20 categories of 60px leave the window for 20 estimates of 41px.
    showWindow(20);
    await nextFrame();

    expect(category.isConnected).toBeTrue();
    expect(offsetInViewport(category)).toBe(-10);
    expect(scroller.scrollTop).toBe(40 * 60 + 10 - 20 * (60 - 41));
  });

  it('holds rendered categories in place when the window moves back', async () => {
    showWindow(20);
    scroller.scrollTop = 20 * 41 + 5 * 60 + 10;
    await nextFrame();
    const category = scroller.querySelectorAll('.card-group')[5];
    expect(offsetInViewport(category)).toBe(-10);

    showWindow(0);
    await nextFrame();

    expect(offsetInViewport(category)).toBe(-10);
    expect(scroller.scrollTop).toBe(25 * 60 + 10);
  });

  it('does not anchor to an unloaded stretch', async () => {
    // Past the 60 rendered categories: only the trailing estimate is in view.
    scroller.scrollTop = 18_000;
    await nextFrame();

    // The estimate stands for a position in the catalog. Following it as the
    // categories before it resize would carry the reader away from the
    // position whose categories are being requested.
    const category = scroller.querySelector<HTMLElement>('.card-group')!;
    category.style.height = '500px';
    await nextFrame();

    expect(scroller.scrollTop).toBe(18_000);
  });
});

describe('catalog scroll window', () => {
  let root: HTMLElement;
  let host: HTMLElement;
  let scrollWindow: CatalogScrollWindow;

  // Scroll events and resize observations are both delivered while a frame is
  // rendered, so they have run by the following frame's animation callbacks.
  function nextFrame() {
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  }

  function distanceFromEnd() {
    return root.scrollHeight - root.clientHeight - root.scrollTop;
  }

  beforeEach(() => {
    root = document.createElement('div');
    root.style.cssText = 'height: 100px; overflow-y: scroll;';
    host = document.createElement('div');
    host.style.height = '1000px';
    root.appendChild(host);
    document.body.appendChild(root);
    scrollWindow = new CatalogScrollWindow(
      root,
      host,
      TestBed.inject(NgZone),
      () => {}
    );
  });

  afterEach(() => {
    scrollWindow.destroy();
    root.remove();
  });

  it('keeps a reader at the end there while the end loads', async () => {
    root.scrollTop = root.scrollHeight;
    await nextFrame();

    host.style.height = '1500px';
    await nextFrame();
    expect(distanceFromEnd()).toBe(0);
  });

  it('leaves a reader who is not at the end where they are', async () => {
    root.scrollTop = 300;
    await nextFrame();

    host.style.height = '1500px';
    await nextFrame();
    expect(root.scrollTop).toBe(300);
  });

  it('does not treat the top of unscrollable content as its end', async () => {
    host.style.height = '50px';
    root.dispatchEvent(new Event('scroll'));

    host.style.height = '1000px';
    await nextFrame();
    expect(root.scrollTop).toBe(0);
  });

  it('shows the update the end, not the position the resize left', async () => {
    const sawBottom: boolean[] = [];
    scrollWindow.destroy();
    scrollWindow = new CatalogScrollWindow(
      root,
      host,
      TestBed.inject(NgZone),
      () => sawBottom.push(scrollWindow.isAtBottom())
    );
    root.scrollTop = root.scrollHeight;
    await nextFrame();
    sawBottom.length = 0;

    // As when a window arrives: content resizes and an update is scheduled
    // before the browser has laid anything out. An update that saw the stale
    // position would request the window for it.
    host.style.height = '1500px';
    scrollWindow.invalidate();
    await nextFrame();

    expect(sawBottom.length).toBeGreaterThan(0);
    expect(sawBottom).not.toContain(false);
  });

  it('keeps following the end through keys that scroll to it', async () => {
    root.scrollTop = root.scrollHeight;
    await nextFrame();

    // A second End or Page Down at the end scrolls nothing.
    root.dispatchEvent(new KeyboardEvent('keydown', {key: 'End'}));
    host.style.height = '1500px';
    await nextFrame();
    expect(distanceFromEnd()).toBe(0);
  });

  it('does not follow the end after a click', async () => {
    const control = document.createElement('button');
    host.appendChild(control);
    root.scrollTop = root.scrollHeight;
    await nextFrame();

    // Such as expanding the last category: what it reveals grows downward
    // from a control that must stay under the pointer.
    control.click();
    host.style.height = '1500px';
    await nextFrame();
    expect(distanceFromEnd()).toBe(500);
  });

  it('follows the end again once the reader scrolls back to it', async () => {
    root.scrollTop = root.scrollHeight;
    await nextFrame();
    root.click();
    host.style.height = '1500px';
    await nextFrame();

    root.scrollTop = root.scrollHeight;
    await nextFrame();
    host.style.height = '2000px';
    await nextFrame();
    expect(distanceFromEnd()).toBe(0);
  });

  it('does not follow the end for a view that does not hold it', async () => {
    scrollWindow.destroy();
    scrollWindow = new CatalogScrollWindow(
      root,
      host,
      TestBed.inject(NgZone),
      () => {},
      () => false
    );
    root.scrollTop = root.scrollHeight;
    await nextFrame();

    host.style.height = '1500px';
    await nextFrame();
    expect(distanceFromEnd()).toBe(500);
  });

  it('stops following the end once destroyed', async () => {
    root.scrollTop = root.scrollHeight;
    await nextFrame();

    scrollWindow.destroy();
    host.style.height = '1500px';
    await nextFrame();
    expect(distanceFromEnd()).toBe(500);
  });
});

describe('customizable share button ', () => {
  it('renders share button when it is provided', async () => {
    await TestBed.configureTestingModule({
      imports: [CustomizationModule, ScrollingModule],
      declarations: [
        MainViewComponent,
        MainViewContainer,
        TestShareButtonContainer,
      ],
      providers: [
        {
          provide: SHARE_BUTTON_COMPONENT,
          useValue: TestShareButtonContainer,
        },
        provideMockStore({
          initialState: buildMockState(
            appStateFromMetricsState(buildMetricsState())
          ),
        }),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(MainViewContainer);
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css('test-share-button'))
    ).toBeTruthy();
  });

  it('does not render share button when it is not provided', async () => {
    await TestBed.configureTestingModule({
      imports: [ScrollingModule],
      declarations: [MainViewComponent, MainViewContainer],
      providers: [
        provideMockStore({
          initialState: buildMockState(
            appStateFromMetricsState(buildMetricsState())
          ),
        }),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(MainViewContainer);
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('test-share-button'))).toBeNull();
  });
});

describe('chart sync toolbar and keyboard shortcuts', () => {
  let store: MockStore<State>;
  let chartSync: ChartSyncService;
  let dispatchedActions: Action[];

  beforeEach(async () => {
    window.localStorage.removeItem('tb_sync_zoom_enabled');
    await TestBed.configureTestingModule({
      imports: [
        NoopAnimationsModule,
        ScrollingModule,
        ViewportControlsComponent,
      ],

      declarations: [
        MainViewComponent,
        MainViewContainer,
        ScalarInspectorComponent,
      ],
      providers: [
        provideMockStore({
          initialState: buildMockState(
            appStateFromMetricsState(buildMetricsState())
          ),
        }),
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    dispatchedActions = [];
    store = TestBed.inject<Store<State>>(Store) as MockStore<State>;
    (spyOn(store, 'dispatch') as jasmine.Spy).and.callFake((action: Action) => {
      dispatchedActions.push(action);
    });
    store.overrideSelector(selectors.getMetricsTagFilter, '');
    store.overrideSelector(
      selectors.getMetricsFilteredPluginTypes,
      new Set<PluginType>()
    );
    store.overrideSelector(selectors.getMetricsTagMetadataLoadState, {
      state: DataLoadState.LOADED,
      lastLoadedTimeInMs: 1,
    });
    store.overrideSelector(selectors.isMetricsSettingsPaneOpen, false);
    store.overrideSelector(selectors.isMetricsSlideoutMenuOpen, false);
    chartSync = TestBed.inject(ChartSyncService);
    chartSync.setSyncZoomEnabled(false);
  });

  afterEach(() => {
    window.localStorage.removeItem('tb_sync_zoom_enabled');
    store?.resetSelectors();
  });

  it('edits a numeric range, pans and undoes without hijacking text input', () => {
    const fixture = TestBed.createComponent(MainViewContainer);
    fixture.detectChanges();
    chartSync.setSyncZoomEnabled(true);
    fixture.detectChanges();
    const controls = fixture.nativeElement.querySelector(
      'metrics-viewport-controls'
    ) as HTMLElement;
    controls.querySelector<HTMLButtonElement>('.bounds')!.click();
    const editor = controls.querySelector('dialog')!;
    const [start, end] = editor.querySelectorAll('input');
    start.value = '10';
    end.value = '5';
    const submit = editor.querySelector<HTMLButtonElement>(
      'button[type=submit]'
    )!;
    submit.click();
    fixture.detectChanges();
    expect(editor.open).toBeTrue();
    expect(editor.querySelector('[role=alert]')).not.toBeNull();
    expect(chartSync.currentXExtent).toBeNull();
    end.value = '30';
    submit.click();
    fixture.detectChanges();
    expect(editor.open).toBeFalse();
    expect(dispatchedActions).toContain(
      actions.metricsSharedWindowChanged({x: [10, 30]})
    );
    document.dispatchEvent(new KeyboardEvent('keydown', {key: ']'}));
    expect(chartSync.currentXExtent).toEqual([15, 35]);
    start.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Backspace', bubbles: true})
    );
    expect(chartSync.currentXExtent).toEqual([15, 35]);
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Backspace'}));
    expect(chartSync.currentXExtent).toEqual([10, 30]);
  });

  it('freezes all visible series, discloses missing coverage and compares exact observations only', () => {
    const fixture = TestBed.createComponent(MainViewContainer);
    fixture.detectChanges();
    const inspection = TestBed.inject(ScalarInspection);
    const metadata: ScalarCardSeriesMetadataMap = {};
    const series = [[0, 8], [0, 8], [4], [7, 10], [9], [8], [8]].map(
      (steps, index) => {
        const id = 'run' + index;
        metadata[id] = {
          type: SeriesType.ORIGINAL,
          id,
          alias: null,
          color: '#111',
          displayName: id,
          visible: index !== 5,
          aux: index === 6,
        };
        return {
          id,
          points: steps.map((x) => ({
            x,
            step: x,
            wallTime: x,
            relativeTimeInMs: x,
            value: x + index,
            y: 0,
          })),
        };
      }
    );
    chartSync.setHoveredCardControls({
      toggleLogScale: () => {},
      resetZoom: () => {},
      inspect: () =>
        inspection.freeze(
          'eval/loss',
          XAxisType.STEP,
          series,
          metadata,
          true,
          8.1
        ),
    });
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'i'}));
    fixture.detectChanges();
    expect(chartSync.frozenStep$.value).toBe(8);
    expect(inspection.snapshot$.value!.rows.map((row) => row.coverage)).toEqual(
      ['exact', 'exact', 'ended', 'nearest', 'starts']
    );
    const rows = fixture.debugElement.queryAll(
      By.css('metrics-scalar-inspector tbody tr')
    );
    expect(rows.length).toBe(5);
    rows[0].query(By.css('button')).nativeElement.click();
    fixture.detectChanges();
    expect(chartSync.baselineRunId$.value).toBe('run0');
    expect(
      rows.map((row) =>
        row.queryAll(By.css('td'))[2].nativeElement.textContent.trim()
      )
    ).toEqual(['—', '+1', '—', '—', '—']);
    expect(rows[2].query(By.css('td')).nativeElement.textContent.trim()).toBe(
      '—'
    );
    chartSync.setHover(2, Symbol());
    expect(chartSync.frozenStep$.value).toBe(8);
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
    fixture.detectChanges();
    expect(chartSync.frozenStep$.value).toBeNull();
    expect(inspection.snapshot$.value).toBeNull();
    expect(chartSync.baselineRunId$.value).toBe('run0');
  });

  it('uses C and the toolbar to open and close the pinned comparison', () => {
    const fixture = TestBed.createComponent(MainViewContainer);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.compare-button');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'c'}));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('metrics-comparison')
    ).not.toBeNull();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    button.click();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('metrics-comparison')
    ).toBeNull();
  });

  it('toggles sync X zoom and triggers reset all zooms from toolbar and keyboard shortcuts', () => {
    const fixture = TestBed.createComponent(MainViewContainer);
    fixture.detectChanges();

    let resetAllCount = 0;
    const sub = chartSync.resetAllZooms$.subscribe(() => resetAllCount++);
    const toggleLogSpy = jasmine.createSpy('toggleLogScale');
    const resetZoomSpy = jasmine.createSpy('resetZoom');
    chartSync.setHoveredCardControls({
      toggleLogScale: toggleLogSpy,
      resetZoom: resetZoomSpy,
    });

    const syncBtn = fixture.debugElement.query(By.css('.sync-zoom-button'));
    expect(syncBtn.attributes['aria-pressed']).toBe('false');
    syncBtn.nativeElement.click();
    fixture.detectChanges();
    expect(chartSync.isSyncZoomEnabled()).toBeTrue();
    expect(syncBtn.attributes['aria-pressed']).toBe('true');

    // Keyboard shortcuts: x toggles sync zoom, r reloads, l toggles log scale, z resets card, Shift+Z resets all.
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'x'}));
    expect(chartSync.isSyncZoomEnabled()).toBeFalse();

    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'r'}));
    expect(dispatchedActions).toContain(manualReload());

    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'l'}));
    expect(toggleLogSpy).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'z'}));
    expect(resetZoomSpy).toHaveBeenCalledTimes(1);

    // '/' focuses tag filter input inside the view, 'f' focuses run filter input.
    const tagFilterHost = fixture.nativeElement.querySelector(
      'metrics-tag-filter'
    ) as HTMLElement;
    const tagInput = document.createElement('input');
    tagFilterHost.appendChild(tagInput);
    const runTable = document.createElement('runs-data-table');
    const runFilterWrap = document.createElement('div');
    runFilterWrap.className = 'run-filter';
    const runInput = document.createElement('input');
    runFilterWrap.appendChild(runInput);
    runTable.appendChild(runFilterWrap);
    document.body.appendChild(runTable);
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', {key: '/'}));
      expect(document.activeElement).toBe(tagInput);
      tagInput.blur();

      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'f'}));
      expect(document.activeElement).toBe(runInput);
      runInput.blur();
    } finally {
      tagInput.remove();
      runTable.remove();
    }

    document.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Z', shiftKey: true})
    );
    expect(resetAllCount).toBe(1);
    expect(dispatchedActions).toContain(actions.allCardViewBoxesReset());

    // Modifier keys and key repeat are ignored.
    const reloadCountBefore = dispatchedActions.filter(
      (a) => a.type === manualReload.type
    ).length;
    document.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'r', ctrlKey: true})
    );
    document.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'r', repeat: true})
    );
    expect(
      dispatchedActions.filter((a) => a.type === manualReload.type).length
    ).toBe(reloadCountBefore);

    // Shortcuts are ignored when a dialog backdrop is open.
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'x'}));
      expect(chartSync.isSyncZoomEnabled()).toBeFalse();
    } finally {
      dialog.remove();
    }

    // Shortcuts are ignored when the view is hidden (inactive plugin tab).
    fixture.nativeElement.style.visibility = 'hidden';
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'x'}));
    expect(chartSync.isSyncZoomEnabled()).toBeFalse();
    fixture.nativeElement.style.visibility = '';

    // Shortcuts must still work when non-text inputs (checkboxes, sliders) have focus.
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    document.body.appendChild(checkbox);
    try {
      checkbox.focus();
      checkbox.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'x', bubbles: true})
      );
      expect(chartSync.isSyncZoomEnabled()).toBeTrue();
      checkbox.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'x', bubbles: true})
      );
      expect(chartSync.isSyncZoomEnabled()).toBeFalse();
    } finally {
      checkbox.remove();
    }

    // Shortcuts must be ignored while focused inside an input (or Shadow DOM input)
    // and Escape blurs the focused input.
    const input = document.createElement('input');
    document.body.appendChild(input);
    const shadowHost = document.createElement('div');
    const shadowRoot = shadowHost.attachShadow({mode: 'open'});
    const shadowInput = document.createElement('input');
    shadowRoot.appendChild(shadowInput);
    document.body.appendChild(shadowHost);
    try {
      input.focus();
      input.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'x', bubbles: true})
      );
      expect(chartSync.isSyncZoomEnabled()).toBeFalse();

      input.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})
      );
      expect(document.activeElement).not.toBe(input);

      shadowInput.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'x',
          bubbles: true,
          composed: true,
        })
      );
      expect(chartSync.isSyncZoomEnabled()).toBeFalse();
    } finally {
      input.remove();
      shadowHost.remove();
      sub.unsubscribe();
      chartSync.setHoveredCardControls(null);
      fixture.destroy();
    }
  });
});
