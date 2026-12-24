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
import {RouteKind} from '../../../app_routing';
import {
  buildHparamSpec,
  buildSessionGroup,
} from '../../../hparams/_redux/testing';
import {
  buildAppRoutingState,
  buildStateFromAppRoutingState,
} from '../../../app_routing/store/testing';
import {buildRoute} from '../../../app_routing/testing';
import {buildExperiment} from '../../../experiments/store/testing';
import {IntervalFilter, DiscreteFilter} from '../../../hparams/types';
import {createRunMetricHeader} from '../../../runs/types';
import {DomainType, Run} from '../../../runs/store/runs_types';
import {
  buildRun,
  buildRunsState,
  buildStateFromRunsState,
} from '../../../runs/store/testing';
import {RunTableItem} from '../../../runs/views/runs_table/types';
import {buildMockState} from '../../../testing/utils';
import {DataLoadState} from '../../../types/data';
import {MetricsState} from '../../store';
import {
  appStateFromMetricsState,
  buildMetricsSettingsState,
  buildMetricsState,
} from '../../testing';
import {PluginType} from '../../types';
import * as selectors from './common_selectors';
import {ColumnHeaderType} from '../card_renderer/scalar_card_types';

describe('common selectors', () => {
  let runIds: Record<string, string[]>;
  let runIdToExpId: Record<string, string>;
  let runMetadata: Record<string, Run>;

  let runTableItems: RunTableItem[];

  let run1: Run;
  let run2: Run;
  let run3: Run;
  let run4: Run;
  let state: ReturnType<typeof buildMockState>;

  beforeEach(() => {
    runIds = {defaultExperimentId: ['run1', 'run2', 'run3']};
    runIdToExpId = {
      run1: 'defaultExperimentId',
      run2: 'defaultExperimentId',
      run3: 'defaultExperimentId',
    };
    runMetadata = {
      run1: {
        id: 'run1',
        name: 'run1',
        startTime: 0,
        hparams: null,
        metrics: null,
      },
      run2: {
        id: 'run2',
        name: 'run2',
        startTime: 0,
        hparams: null,
        metrics: null,
      },
      run3: {
        id: 'run3',
        name: 'run3',
        startTime: 0,
        hparams: null,
        metrics: null,
      },
    };

    runTableItems = [
      {
        run: {
          id: 'run1-id',
          name: 'run1',
          startTime: 0,
          hparams: null,
          metrics: null,
        },
        experimentAlias: {
          aliasNumber: 1,
          aliasText: 'exp1',
        },
        experimentName: 'experiment1',
        selected: true,
        runColor: '#fff',
        hparams: new Map<string, number>([['lr', 5]]),
        metrics: new Map<string, number>([['foo', 1]]),
      },
      {
        run: {
          id: 'run2-id',
          name: 'run2',
          startTime: 0,
          hparams: null,
          metrics: null,
        },
        experimentAlias: {
          aliasNumber: 1,
          aliasText: 'exp1',
        },
        experimentName: 'experiment1',
        selected: true,
        runColor: '#fff',
        hparams: new Map<string, number>([['lr', 3]]),
        metrics: new Map<string, number>([['foo', 2]]),
      },
      {
        run: {
          id: 'run3-id',
          name: 'run1',
          startTime: 0,
          hparams: null,
          metrics: null,
        },
        experimentAlias: {
          aliasNumber: 1,
          aliasText: 'exp2',
        },
        experimentName: 'experiment2',
        selected: true,
        runColor: '#fff',
        hparams: new Map<string, number>([['lr', 1]]),
        metrics: new Map<string, number>([['foo', 3]]),
      },
    ];

    run1 = buildRun({name: 'run 1'});
    run2 = buildRun({id: '2', name: 'run 2'});
    run3 = buildRun({id: '3', name: 'run 3'});
    run4 = buildRun({id: '4', name: 'run 4'});
    state = buildMockState({
      runs: {
        data: {
          regexFilter: '',
          runIds: {
            exp1: ['run1', 'run2'],
            exp2: ['run2', 'run3', 'run4'],
          },
          runMetadata: {
            run1,
            run2,
            run3,
            run4,
          },
        } as any,
        ui: {
          runsTableHeaders: [
            {
              type: ColumnHeaderType.RUN,
              name: 'run',
              displayName: 'Run',
              enabled: true,
              sortable: true,
              removable: false,
              movable: false,
              filterable: false,
            },
            {
              type: ColumnHeaderType.CUSTOM,
              name: 'experimentAlias',
              displayName: 'Experiment',
              enabled: true,
              movable: false,
              sortable: true,
            },
            {
              type: ColumnHeaderType.CUSTOM,
              name: 'fakeRunsHeader',
              displayName: 'Fake Runs Header',
              enabled: true,
            },
          ],
        } as any,
      },
      experiments: {
        data: {
          experimentMap: {
            exp1: buildExperiment({name: 'experiment1', id: 'exp1'}),
            exp2: buildExperiment({name: 'experiment2', id: 'exp2'}),
          },
        },
      },
      app_routing: {
        activeRoute: {
          routeKind: RouteKind.EXPERIMENT,
          params: {
            experimentId: 'defaultExperimentId',
            experimentIds: 'foo:exp1,bar:exp2',
          },
        },
      },
      hparams: {
        dashboardHparamSpecs: [
          buildHparamSpec({name: 'conv_layers', displayName: 'Conv Layers'}),
          buildHparamSpec({
            name: 'conv_kernel_size',
            displayName: 'Conv Kernel Size',
          }),
          buildHparamSpec({
            name: 'dense_layers',
            displayName: 'Dense Layers',
          }),
          buildHparamSpec({name: 'dropout', displayName: 'Dropout'}),
        ],
        dashboardSessionGroups: [],
        dashboardDisplayedHparamColumns: [
          {
            type: ColumnHeaderType.HPARAM,
            name: 'conv_layers',
            displayName: 'Conv Layers',
            enabled: true,
          },
          {
            type: ColumnHeaderType.HPARAM,
            name: 'dense_layers',
            displayName: 'Dense Layers',
            enabled: true,
          },
        ],
      } as any,
    });
  });

  it('keeps the scroll scope across run selection changes but resets for filters', () => {
    const viewState = (selected: boolean, tagFilter = '') =>
      buildMockState({
        ...state,
        ...appStateFromMetricsState(buildMetricsState({tagFilter})),
        ...buildStateFromRunsState(
          buildRunsState(
            {runIds, runIdToExpId, runMetadata},
            {selectionState: new Map([['run1', selected]])}
          )
        ),
      });
    const scope = selectors.getCatalogViewScope(viewState(true));
    expect(selectors.getCatalogViewScope(viewState(false))).toBe(scope);
    expect(selectors.getCatalogViewScope(viewState(true, 'loss'))).not.toBe(
      scope
    );
    expect(
      selectors.getCatalogViewScope(
        buildMockState({
          ...viewState(true),
          ...buildStateFromRunsState(
            buildRunsState({
              runIds,
              runIdToExpId,
              runMetadata,
              regexFilter: 'rtu',
            })
          ),
        })
      )
    ).not.toBe(scope);
  });

  describe('getNoCardsReason', () => {
    const loaded = {state: DataLoadState.LOADED, lastLoadedTimeInMs: 1};
    const loading = {state: DataLoadState.LOADING, lastLoadedTimeInMs: 1};
    const {NoCardsReason} = selectors;
    const reason = (
      loadState: {state: DataLoadState; lastLoadedTimeInMs: number | null},
      checkedRuns: Map<string, boolean>,
      catalogRunIds: string[] | null,
      pluginTypes: PluginType[] = []
    ) =>
      selectors.getNoCardsReason.projector(
        loadState,
        checkedRuns,
        catalogRunIds,
        new Set(pluginTypes)
      );

    it('blames the selection, then the filters, then the data', () => {
      const none = new Map([['run1', false]]);
      const some = new Map([['run1', true]]);
      expect(reason(loaded, new Map(), [])).toBe(
        NoCardsReason.NO_RUNS_SELECTED
      );
      expect(reason(loaded, none, [])).toBe(NoCardsReason.NO_RUNS_SELECTED);
      expect(reason(loaded, some, [])).toBe(
        NoCardsReason.SELECTED_RUNS_FILTERED_OUT
      );
      expect(reason(loaded, some, ['run1'], [PluginType.IMAGES])).toBe(
        NoCardsReason.NO_DATA_OF_CHOSEN_TYPES
      );
      expect(reason(loaded, some, ['run1'])).toBe(NoCardsReason.NO_DATA);
    });

    it('is unknown until the data it depends on has loaded', () => {
      const some = new Map([['run1', true]]);
      expect(
        reason(
          {state: DataLoadState.LOADING, lastLoadedTimeInMs: null},
          new Map(),
          []
        )
      ).toBeNull();
      expect(reason(loading, some, ['run1'])).toBeNull();
      // An unfinished regular expression says nothing about its matches.
      expect(reason(loaded, some, null)).toBeNull();
    });
  });

  describe('getCatalogRunIds', () => {
    function catalogState(options: {
      selection?: Array<[string, boolean]>;
      regexFilter?: string;
      hideEmptyCards?: boolean;
      hparamFilters?: Map<string, DiscreteFilter | IntervalFilter>;
    }) {
      const {selection, regexFilter, hideEmptyCards, hparamFilters} = options;
      return buildMockState({
        ...state,
        ...appStateFromMetricsState(
          buildMetricsState({
            settingOverrides: {hideEmptyCards: hideEmptyCards ?? true},
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIds,
              runIdToExpId,
              runMetadata,
              regexFilter: regexFilter ?? '',
            },
            {
              selectionState: new Map(
                selection ?? [
                  ['run1', true],
                  ['run2', true],
                  ['run3', false],
                ]
              ),
            }
          )
        ),
        hparams: {
          ...state['hparams'],
          dashboardFilters: {
            hparams: hparamFilters ?? new Map(),
            metrics: new Map(),
          },
        },
      });
    }

    it('lists checked runs when nothing filters them', () => {
      expect(selectors.getCatalogRunIds(catalogState({}))).toEqual([
        'run1',
        'run2',
      ]);
    });

    it('excludes checked runs the run search does not match', () => {
      expect(
        selectors.getCatalogRunIds(catalogState({regexFilter: '^run1$'}))
      ).toEqual(['run1']);
    });

    it('excludes unchecked runs the run search matches', () => {
      expect(
        selectors.getCatalogRunIds(catalogState({regexFilter: '^run3$'}))
      ).toEqual([]);
    });

    it('is empty when the run search matches nothing or nothing is checked', () => {
      expect(
        selectors.getCatalogRunIds(catalogState({regexFilter: 'no such run'}))
      ).toEqual([]);
      expect(
        selectors.getCatalogRunIds(
          catalogState({
            selection: [
              ['run1', false],
              ['run2', false],
            ],
          })
        )
      ).toEqual([]);
    });

    it('returns null while the run search is not a valid regex', () => {
      expect(
        selectors.getCatalogRunIds(catalogState({regexFilter: 'rtu('}))
      ).toBeNull();
    });

    it('excludes only the checked runs that column filters reject', () => {
      const filtered = catalogState({
        hparamFilters: new Map([
          [
            'lr',
            {
              type: DomainType.DISCRETE,
              includeUndefined: false,
              filterValues: ['a'],
              possibleValues: ['a', 'b'],
            } as DiscreteFilter,
          ],
        ]),
      });
      expect(
        selectors.getCatalogRunIds({
          ...filtered,
          hparams: {
            ...filtered['hparams'],
            dashboardSessionGroups: [
              buildSessionGroup({
                hparams: {lr: 'a'},
                sessions: [{name: 'run2'}],
              }),
            ],
          } as any,
        })
      ).toEqual(['run2']);
    });

    it('lists every checked run when empty cards are shown', () => {
      expect(
        selectors.getCatalogRunIds(
          catalogState({hideEmptyCards: false, regexFilter: '^run1$'})
        )
      ).toEqual(['run1', 'run2']);
      expect(
        selectors.getCatalogRunIds(
          catalogState({hideEmptyCards: false, regexFilter: 'rtu('})
        )
      ).toEqual(['run1', 'run2']);
    });
  });

  describe('getRenderablePinnedCards', () => {
    function pinnedState(regexFilter: string, hideEmptyCards = true) {
      return buildMockState({
        ...state,
        ...appStateFromMetricsState(
          buildMetricsState({
            settingOverrides: {hideEmptyCards},
            cardToPinnedCopy: new Map([
              ['scalar', 'pinned-scalar'],
              ['histogram', 'pinned-histogram'],
            ]),
            cardMetadataMap: {
              'pinned-scalar': {
                plugin: PluginType.SCALARS,
                tag: 'only/in/run2',
                runId: null,
              },
              'pinned-histogram': {
                plugin: PluginType.HISTOGRAMS,
                tag: 'hist',
                runId: 'run2',
              },
            },
            tagMetadata: {
              ...buildMetricsState().tagMetadata,
              scalars: {
                tagDescriptions: {},
                tagToRuns: {'only/in/run2': ['run2']},
              },
            },
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {runIds, runIdToExpId, runMetadata, regexFilter},
            {
              selectionState: new Map([
                ['run1', true],
                ['run2', true],
              ]),
            }
          )
        ),
      });
    }
    const pinnedIds = (regexFilter: string, hideEmptyCards = true) =>
      selectors
        .getRenderablePinnedCards(pinnedState(regexFilter, hideEmptyCards))
        .map(({cardId}) => cardId);

    it('shows a scalar pin while a catalog run has its tag', () => {
      expect(pinnedIds('')).toEqual(['pinned-scalar', 'pinned-histogram']);
      expect(pinnedIds('^run2$')).toEqual([
        'pinned-scalar',
        'pinned-histogram',
      ]);
    });

    it('hides only scalar pins without a catalog run', () => {
      expect(pinnedIds('^run1$')).toEqual(['pinned-histogram']);
    });

    it('keeps every pin while the run search is not a valid regex', () => {
      expect(pinnedIds('run(')).toEqual(['pinned-scalar', 'pinned-histogram']);
    });

    it('keeps scalar pins when empty cards are shown', () => {
      expect(pinnedIds('^run1$', false)).toEqual([
        'pinned-scalar',
        'pinned-histogram',
      ]);
    });
  });

  describe('getScalarTagsForRunSelection', () => {
    it('returns all tags containing scalar data when no runs are selected', () => {
      const state = buildMockState({
        ...appStateFromMetricsState(
          buildMetricsState({
            tagMetadata: {
              histograms: {
                tagDescriptions: {},
                tagToRuns: {},
              },
              images: {
                tagDescriptions: {},
                tagRunSampledInfo: {},
              },
              scalars: {
                tagDescriptions: {},
                tagToRuns: {
                  'tag-1': ['run1'],
                  'tag-2': ['run2', 'run3'],
                },
              },
            },
          })
        ),
        ...buildStateFromAppRoutingState(
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.EXPERIMENT,
              params: {},
            }),
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIds,
              runIdToExpId,
              runMetadata,
            },
            {
              selectionState: new Map(),
            }
          )
        ),
      });
      expect(selectors.TEST_ONLY.getScalarTagsForRunSelection(state)).toEqual(
        new Set(['tag-1', 'tag-2'])
      );
    });

    it('returns only tags containing selected runs when some runs are selected', () => {
      const state = buildMockState({
        ...appStateFromMetricsState(
          buildMetricsState({
            tagMetadata: {
              histograms: {
                tagDescriptions: {},
                tagToRuns: {},
              },
              images: {
                tagDescriptions: {},
                tagRunSampledInfo: {},
              },
              scalars: {
                tagDescriptions: {},
                tagToRuns: {
                  'tag-1': ['run1'],
                  'tag-2': ['run2', 'run3'],
                },
              },
            },
          })
        ),
        ...buildStateFromAppRoutingState(
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.EXPERIMENT,
              params: {},
            }),
          })
        ),

        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIds,
              runIdToExpId,
              runMetadata,
            },
            {
              selectionState: new Map([
                ['run1', false],
                ['run2', true],
                ['run3', false],
              ]),
            }
          )
        ),
      });
      expect(selectors.TEST_ONLY.getScalarTagsForRunSelection(state)).toEqual(
        new Set(['tag-2'])
      );
    });

    it('returns no tags when hideEmptyCards is false', () => {
      // The only consumer ignores the tags while empty cards are shown, so the
      // walk over the selected runs' tags is skipped.
      const state = buildMockState({
        ...appStateFromMetricsState(
          buildMetricsState({
            tagMetadata: {
              histograms: {tagDescriptions: {}, tagToRuns: {}},
              images: {tagDescriptions: {}, tagRunSampledInfo: {}},
              scalars: {
                tagDescriptions: {},
                tagToRuns: {'tag-1': ['run1'], 'tag-2': ['run2', 'run3']},
              },
            },
            settings: buildMetricsSettingsState({hideEmptyCards: false}),
          })
        ),
        ...buildStateFromAppRoutingState(
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.EXPERIMENT,
              params: {},
            }),
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIds,
              runIdToExpId,
              runMetadata,
            },
            {
              selectionState: new Map([['run2', true]]),
            }
          )
        ),
      });
      expect(selectors.TEST_ONLY.getScalarTagsForRunSelection(state)).toEqual(
        new Set<string>()
      );
    });
  });

  describe('getRenderableCardIdsWithMetadata', () => {
    it('returns all tags containing scalar data when no runs are selected', () => {
      const state = buildMockState({
        ...appStateFromMetricsState(
          buildMetricsState({
            cardList: ['card1', 'card2'],
            cardMetadataMap: {
              card1: {
                plugin: PluginType.SCALARS,
                tag: 'tag-1',
                runId: null,
              },
              card2: {
                plugin: PluginType.SCALARS,
                tag: 'tag-2',
                runId: null,
              },
            },
            tagMetadata: {
              histograms: {
                tagDescriptions: {},
                tagToRuns: {},
              },
              images: {
                tagDescriptions: {},
                tagRunSampledInfo: {},
              },
              scalars: {
                tagDescriptions: {},
                tagToRuns: {
                  'tag-1': ['run1'],
                  'tag-2': ['run2', 'run3'],
                },
              },
            },
            settings: buildMetricsSettingsState({
              hideEmptyCards: true,
            }),
          })
        ),
        ...buildStateFromAppRoutingState(
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.EXPERIMENT,
              params: {},
            }),
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIds,
              runIdToExpId,
              runMetadata,
            },
            {
              selectionState: new Map(),
            }
          )
        ),
      });
      expect(
        selectors.TEST_ONLY.getRenderableCardIdsWithMetadata(state)
      ).toEqual([
        {
          cardId: 'card1',
          plugin: PluginType.SCALARS,
          tag: 'tag-1',
          runId: null,
        },
        {
          cardId: 'card2',
          plugin: PluginType.SCALARS,
          tag: 'tag-2',
          runId: null,
        },
      ]);
    });
  });

  describe('getSortedRenderableCardIdsWithMetadata', () => {
    function buildStateWithSelection(
      metricsState: MetricsState,
      selectionState: Map<string, boolean>
    ) {
      return buildMockState({
        ...appStateFromMetricsState(metricsState),
        ...buildStateFromAppRoutingState(
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.EXPERIMENT,
              params: {},
            }),
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState({runIds, runIdToExpId, runMetadata}, {selectionState})
        ),
      });
    }

    it('shows empty scalar cards when hideEmptyCards is false', () => {
      const state = buildMockState({
        ...appStateFromMetricsState(
          buildMetricsState({
            cardList: ['card1', 'card2', 'card3'],
            cardMetadataMap: {
              card1: {
                plugin: PluginType.SCALARS,
                tag: 'tag-1',
                runId: null,
              },
              card2: {
                plugin: PluginType.SCALARS,
                tag: 'tag-2',
                runId: null,
              },
              card3: {
                plugin: PluginType.HISTOGRAMS,
                tag: 'tag-2',
                runId: 'run1',
              },
              card4: {
                plugin: PluginType.HISTOGRAMS,
                tag: 'tag-2',
                runId: 'run2',
              },
            },
            tagMetadata: {
              histograms: {
                tagDescriptions: {},
                tagToRuns: {},
              },
              images: {
                tagDescriptions: {},
                tagRunSampledInfo: {},
              },
              scalars: {
                tagDescriptions: {},
                tagToRuns: {
                  'tag-1': ['run1'],
                  'tag-2': ['run2', 'run3'],
                },
              },
            },
            settings: buildMetricsSettingsState({
              hideEmptyCards: false,
            }),
          })
        ),
        ...buildStateFromAppRoutingState(
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.EXPERIMENT,
              params: {},
            }),
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIds,
              runIdToExpId,
              runMetadata,
            },
            {
              selectionState: new Map([['run1', true]]),
            }
          )
        ),
      });
      expect(selectors.getSortedRenderableCardIdsWithMetadata(state)).toEqual([
        {
          cardId: 'card1',
          plugin: PluginType.SCALARS,
          tag: 'tag-1',
          runId: null,
        },
        {
          cardId: 'card2',
          plugin: PluginType.SCALARS,
          tag: 'tag-2',
          runId: null,
        },
        {
          cardId: 'card3',
          plugin: PluginType.HISTOGRAMS,
          tag: 'tag-2',
          runId: 'run1',
        },
      ]);
    });

    it('hides empty scalar cards when hideEmptyCards is true', () => {
      const state = buildMockState({
        ...appStateFromMetricsState(
          buildMetricsState({
            cardList: ['card1', 'card2', 'card3'],
            cardMetadataMap: {
              card1: {
                plugin: PluginType.SCALARS,
                tag: 'tag-1',
                runId: null,
              },
              card2: {
                plugin: PluginType.SCALARS,
                tag: 'tag-2',
                runId: null,
              },
              card3: {
                plugin: PluginType.HISTOGRAMS,
                tag: 'tag-2',
                runId: 'run1',
              },
              card4: {
                plugin: PluginType.HISTOGRAMS,
                tag: 'tag-2',
                runId: 'run2',
              },
            },
            tagMetadata: {
              histograms: {
                tagDescriptions: {},
                tagToRuns: {},
              },
              images: {
                tagDescriptions: {},
                tagRunSampledInfo: {},
              },
              scalars: {
                tagDescriptions: {},
                tagToRuns: {
                  'tag-1': ['run1'],
                  'tag-2': ['run2', 'run3'],
                },
              },
            },
            settings: buildMetricsSettingsState({
              hideEmptyCards: true,
            }),
          })
        ),
        ...buildStateFromAppRoutingState(
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.EXPERIMENT,
              params: {},
            }),
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIds,
              runIdToExpId,
              runMetadata,
            },
            {
              selectionState: new Map([['run1', true]]),
            }
          )
        ),
      });
      expect(selectors.getSortedRenderableCardIdsWithMetadata(state)).toEqual([
        {
          cardId: 'card1',
          plugin: PluginType.SCALARS,
          tag: 'tag-1',
          runId: null,
        },
        {
          cardId: 'card3',
          plugin: PluginType.HISTOGRAMS,
          tag: 'tag-2',
          runId: 'run1',
        },
      ]);
    });

    it('reuses the previous array when a run toggle leaves cards unchanged', () => {
      // Sharing the metrics state mirrors the app, where a selection change
      // leaves the card list and its metadata identities untouched.
      const metricsState = buildMetricsState({
        cardList: ['card1', 'card2'],
        cardMetadataMap: {
          card1: {plugin: PluginType.SCALARS, tag: 'tag-1', runId: null},
          card2: {plugin: PluginType.SCALARS, tag: 'tag-2', runId: null},
        },
        settings: buildMetricsSettingsState({hideEmptyCards: false}),
      });
      const before = selectors.getSortedRenderableCardIdsWithMetadata(
        buildStateWithSelection(metricsState, new Map([['run1', true]]))
      );

      const after = selectors.getSortedRenderableCardIdsWithMetadata(
        buildStateWithSelection(
          metricsState,
          new Map([
            ['run1', true],
            ['run2', true],
          ])
        )
      );

      expect(after.map(({cardId}) => cardId)).toEqual(['card1', 'card2']);
      expect(after).toBe(before);
    });

    it('emits a new array when card metadata changes', () => {
      const before = selectors.getSortedRenderableCardIdsWithMetadata(
        buildStateWithSelection(
          buildMetricsState({
            cardList: ['card1'],
            cardMetadataMap: {
              card1: {plugin: PluginType.SCALARS, tag: 'tag-1', runId: null},
            },
            settings: buildMetricsSettingsState({hideEmptyCards: false}),
          }),
          new Map([['run1', true]])
        )
      );

      const after = selectors.getSortedRenderableCardIdsWithMetadata(
        buildStateWithSelection(
          buildMetricsState({
            cardList: ['card1'],
            cardMetadataMap: {
              card1: {
                plugin: PluginType.SCALARS,
                tag: 'tag-1-renamed',
                runId: null,
              },
            },
            settings: buildMetricsSettingsState({hideEmptyCards: false}),
          }),
          new Map([['run1', true]])
        )
      );

      expect(after).not.toBe(before);
      expect(after.map(({tag}) => tag)).toEqual(['tag-1-renamed']);
    });
  });

  describe('matchFilter', () => {
    it('respects includeUndefined when value is undefined', () => {
      expect(
        selectors.TEST_ONLY.utils.matchFilter(
          {
            type: DomainType.INTERVAL,
            minValue: 0,
            maxValue: 10,
            filterLowerValue: 1,
            filterUpperValue: 5,
            includeUndefined: true,
          },
          undefined
        )
      ).toBeTrue();

      expect(
        selectors.TEST_ONLY.utils.matchFilter(
          {
            type: DomainType.INTERVAL,
            minValue: 0,
            maxValue: 10,
            filterLowerValue: 1,
            filterUpperValue: 5,
            includeUndefined: false,
          },
          undefined
        )
      ).toBeFalse();
    });

    it('returns values including value when filter type is DISCRETE and values are strings', () => {
      const filter: DiscreteFilter = {
        type: DomainType.DISCRETE,
        includeUndefined: false,
        possibleValues: [],
        filterValues: ['afoo', 'foob', 'foo', 'fo'],
      };
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 'foo')).toBeTrue();
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 'bar')).toBeFalse();
    });

    it('returns values including value when filter type is DISCRETE and values are numbers', () => {
      const filter: DiscreteFilter = {
        type: DomainType.DISCRETE,
        includeUndefined: false,
        possibleValues: [],
        filterValues: [0, 1, 2, 3, 4],
      };
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 0)).toBeTrue();
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 2)).toBeTrue();
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 5)).toBeFalse();
    });

    it('returns values including value when filter type is DISCRETE and values are booleans', () => {
      const filter: DiscreteFilter = {
        type: DomainType.DISCRETE,
        includeUndefined: false,
        possibleValues: [],
        filterValues: [true, false],
      };
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, true)).toBeTrue();
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, false)).toBeTrue();
      expect(
        selectors.TEST_ONLY.utils.matchFilter(
          {
            type: DomainType.DISCRETE,
            includeUndefined: false,
            possibleValues: [],
            filterValues: [false],
          },
          false
        )
      ).toBeTrue();
    });

    it('checks if value is within bounds when filter type is INTERVAL', () => {
      const filter: IntervalFilter = {
        type: DomainType.INTERVAL,
        includeUndefined: true,
        minValue: 0,
        maxValue: 10,
        filterLowerValue: 1,
        filterUpperValue: 5,
      };
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 0)).toBeFalse();
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 1)).toBeTrue();
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 3)).toBeTrue();
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 5)).toBeTrue();
      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 6)).toBeFalse();

      expect(selectors.TEST_ONLY.utils.matchFilter(filter, 'foo')).toBeFalse();
    });

    it('returns false if filter type is neither DISCRETE nor INTERVAL', () => {
      expect(
        selectors.TEST_ONLY.utils.matchFilter({} as DiscreteFilter, 'foo')
      ).toBeFalse();
    });
  });

  describe('filterRunItemsByRegex', () => {
    it('returns all runs when no regex is provided', () => {
      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByRegex(
          runTableItems,
          '',
          false
        )
      ).toEqual(runTableItems);
    });

    it('only returns runs matching regex', () => {
      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByRegex(
          runTableItems,
          'run',
          false
        )
      ).toEqual(runTableItems);

      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByRegex(
          runTableItems,
          'exp',
          false
        )
      ).toEqual([]);

      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByRegex(
          runTableItems,
          'exp',
          true
        )
      ).toEqual(runTableItems);

      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByRegex(
          runTableItems,
          'run[13]',
          false
        )
      ).toEqual([runTableItems[0], runTableItems[2]]);

      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByRegex(
          runTableItems,
          'run2',
          false
        )
      ).toEqual([runTableItems[1]]);
    });
  });

  describe('getRenderableRuns', () => {
    it('returns all runs associated with each experiment', () => {
      state.app_routing!.activeRoute!.routeKind = RouteKind.COMPARE_EXPERIMENT;
      const results = selectors.TEST_ONLY.getRenderableRuns(state);
      expect(results.length).toEqual(5);
      expect(results[0].run).toEqual({...run1, experimentId: 'exp1'});
      expect(results[1].run).toEqual({...run2, experimentId: 'exp1'});
      expect(results[2].run).toEqual({...run2, experimentId: 'exp2'});
      expect(results[3].run).toEqual({...run3, experimentId: 'exp2'});
      expect(results[4].run).toEqual({...run4, experimentId: 'exp2'});
    });

    it('returns empty list when route does not contain experiments', () => {
      state.app_routing!.activeRoute = {
        routeKind: RouteKind.EXPERIMENTS,
        params: {},
      };
      expect(selectors.TEST_ONLY.getRenderableRuns(state)).toEqual([]);
    });
  });

  describe('filterRunItemsByHparamAndMetricFilter', () => {
    it('filters by hparams using discrete filters', () => {
      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByHparamAndMetricFilter(
          runTableItems,
          new Map([
            [
              'lr',
              {
                type: DomainType.DISCRETE,
                includeUndefined: false,
                possibleValues: [1, 3, 5],
                filterValues: [1],
              },
            ],
          ]),
          new Map()
        ).length
      ).toEqual(1);
      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByHparamAndMetricFilter(
          runTableItems,
          new Map([
            [
              'lr',
              {
                type: DomainType.DISCRETE,
                includeUndefined: false,
                possibleValues: [1, 3, 5],
                filterValues: [1, 5],
              },
            ],
          ]),
          new Map()
        ).length
      ).toEqual(2);

      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByHparamAndMetricFilter(
          runTableItems,
          new Map([
            [
              'who knows',
              {
                type: DomainType.DISCRETE,
                includeUndefined: false,
                possibleValues: [1, 3, 5],
                filterValues: [1, 5],
              },
            ],
          ]),
          new Map()
        ).length
      ).toEqual(0);
    });

    it('filters by hparams using interval filters', () => {
      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByHparamAndMetricFilter(
          runTableItems,
          new Map([
            [
              'lr',
              {
                type: DomainType.INTERVAL,
                minValue: 0,
                maxValue: 10,
                filterLowerValue: 2,
                filterUpperValue: 5,
                includeUndefined: true,
              },
            ],
          ]),
          new Map()
        ).length
      ).toEqual(2);

      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByHparamAndMetricFilter(
          runTableItems,
          new Map([
            [
              'who knows',
              {
                type: DomainType.INTERVAL,
                minValue: 0,
                maxValue: 10,
                filterLowerValue: 2,
                filterUpperValue: 5,
                includeUndefined: false,
              },
            ],
          ]),
          new Map()
        ).length
      ).toEqual(0);
    });

    it('filters by metrics using interval filters', () => {
      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByHparamAndMetricFilter(
          runTableItems,
          new Map(),
          new Map([
            [
              'foo',
              {
                type: DomainType.INTERVAL,
                minValue: 0,
                maxValue: 10,
                filterLowerValue: 2,
                filterUpperValue: 3,
                includeUndefined: false,
              },
            ],
          ])
        ).length
      ).toEqual(2);

      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByHparamAndMetricFilter(
          runTableItems,
          new Map(),
          new Map([
            [
              'bar',
              {
                type: DomainType.INTERVAL,
                minValue: 0,
                maxValue: 10,
                filterLowerValue: 2,
                filterUpperValue: 3,
                includeUndefined: false,
              },
            ],
          ])
        ).length
      ).toEqual(0);
    });

    it('filters by both hparams and metrics', () => {
      expect(
        selectors.TEST_ONLY.utils.filterRunItemsByHparamAndMetricFilter(
          runTableItems,
          new Map([
            [
              'lr',
              {
                type: DomainType.INTERVAL,
                minValue: 0,
                maxValue: 10,
                filterLowerValue: 2,
                filterUpperValue: 5,
                includeUndefined: true,
              },
            ],
          ]),
          new Map([
            [
              'foo',
              {
                type: DomainType.INTERVAL,
                minValue: 0,
                maxValue: 10,
                filterLowerValue: 2,
                filterUpperValue: 3,
                includeUndefined: false,
              },
            ],
          ])
        ).length
      ).toEqual(1);
    });
  });

  describe('getFilteredRenderableRuns', () => {
    it('does not use experiment alias when route is not compare', () => {
      state.runs!.data.regexFilter = 'foo';
      state.app_routing!.activeRoute = {
        routeKind: RouteKind.EXPERIMENT,
        params: {experimentIds: 'exp1'},
      };
      const result = selectors.getFilteredRenderableRuns(state);
      expect(result).toEqual([]);
    });

    it('uses experiment alias when route is compare', () => {
      state.runs!.data.regexFilter = 'foo';
      state.app_routing!.activeRoute!.routeKind = RouteKind.COMPARE_EXPERIMENT;
      const result = selectors.getFilteredRenderableRuns(state);
      expect(result.length).toEqual(2);
      expect(result[0].run.name).toEqual('run 1');
      expect(result[1].run.name).toEqual('run 2');
    });

    it('filters runs by hparam and metrics', () => {
      const spy = spyOn(
        selectors.TEST_ONLY.utils,
        'filterRunItemsByHparamAndMetricFilter'
      ).and.callThrough();
      state.app_routing!.activeRoute = {
        routeKind: RouteKind.EXPERIMENT,
        params: {experimentIds: 'exp1'},
      };
      const results = selectors.getFilteredRenderableRuns(state);
      expect(spy).toHaveBeenCalledOnceWith(results, new Map(), new Map());
    });

    it('returns empty list when no experiments are provided', () => {
      state.app_routing!.activeRoute = {
        routeKind: RouteKind.EXPERIMENTS,
        params: {},
      };
      expect(selectors.getFilteredRenderableRuns(state)).toEqual([]);
    });
  });

  describe('getFilteredRenderableRunsIdsFromRoute', () => {
    it('returns a set of run ids from the route when in compare view', () => {
      state.app_routing!.activeRoute!.routeKind = RouteKind.COMPARE_EXPERIMENT;
      const result = selectors.getFilteredRenderableRunsIds(state);
      expect(result).toEqual(new Set(['1', '2', '3', '4']));
    });

    it('returns a set of run ids from the route when in single experiment view', () => {
      const result = selectors.getFilteredRenderableRunsIds(state);
      expect(result).toEqual(new Set());
    });
  });

  describe('getPotentialHparamColumns', () => {
    const expectedCommonProperties = {
      enabled: false,
      removable: true,
      sortable: true,
      movable: true,
      filterable: true,
      tags: [],
    };

    it('returns empty list when there are no experiments', () => {
      state.app_routing!.activeRoute!.routeKind = RouteKind.EXPERIMENTS;

      expect(selectors.getPotentialHparamColumns(state)).toEqual([]);
    });

    it('creates columns for each hparam', () => {
      expect(selectors.getPotentialHparamColumns(state)).toEqual([
        {
          type: ColumnHeaderType.HPARAM,
          name: 'conv_layers',
          displayName: 'Conv Layers',
          ...expectedCommonProperties,
        },
        {
          type: ColumnHeaderType.HPARAM,
          name: 'conv_kernel_size',
          displayName: 'Conv Kernel Size',
          ...expectedCommonProperties,
        },
        {
          type: ColumnHeaderType.HPARAM,
          name: 'dense_layers',
          displayName: 'Dense Layers',
          ...expectedCommonProperties,
        },
        {
          type: ColumnHeaderType.HPARAM,
          name: 'dropout',
          displayName: 'Dropout',
          ...expectedCommonProperties,
        },
      ]);
    });

    it('sets name as display name when a display name is not provided', () => {
      state.hparams!.dashboardHparamSpecs = [
        buildHparamSpec({name: 'conv_layers', displayName: ''}),
      ];

      expect(selectors.getPotentialHparamColumns(state)).toEqual([
        {
          type: ColumnHeaderType.HPARAM,
          name: 'conv_layers',
          displayName: 'conv_layers',
          ...expectedCommonProperties,
        },
      ]);
    });

    it('sets differs tag', () => {
      state.hparams!.dashboardHparamSpecs = [buildHparamSpec({differs: true})];

      expect(selectors.getPotentialHparamColumns(state)[0].tags).toEqual([
        'differs',
      ]);
    });
  });

  describe('getSelectableColumns', () => {
    it('returns the full list of hparam columns if none are currently displayed', () => {
      state.hparams!.dashboardDisplayedHparamColumns = [];

      expect(selectors.getSelectableColumns(state)).toEqual([
        jasmine.objectContaining({
          type: ColumnHeaderType.HPARAM,
          name: 'conv_layers',
          displayName: 'Conv Layers',
        }),
        jasmine.objectContaining({
          type: ColumnHeaderType.HPARAM,
          name: 'conv_kernel_size',
          displayName: 'Conv Kernel Size',
        }),
        jasmine.objectContaining({
          type: ColumnHeaderType.HPARAM,
          name: 'dense_layers',
          displayName: 'Dense Layers',
        }),
        jasmine.objectContaining({
          type: ColumnHeaderType.HPARAM,
          name: 'dropout',
          displayName: 'Dropout',
        }),
      ]);
    });

    it('marks the columns that are displayed as enabled', () => {
      expect(
        selectors
          .getSelectableColumns(state)
          .map(({name, enabled}) => [name, enabled])
      ).toEqual([
        ['conv_layers', true],
        ['conv_kernel_size', false],
        ['dense_layers', true],
        ['dropout', false],
      ]);
    });
  });

  describe('getRunsTableSelectableColumns', () => {
    it('lists metrics that were found or are in use before the hparams', () => {
      state.runs!.ui.runMetricOptions = {tags: ['acc', 'loss'], total: 2};
      state.runs!.ui.runsTableHeaders = [
        createRunMetricHeader('loss'),
        createRunMetricHeader('not_found'),
        createRunMetricHeader('also_not_found'),
      ];

      expect(
        selectors
          .getRunsTableSelectableColumns(state)
          .map(({fullName, name, enabled}) => [fullName ?? name, enabled])
      ).toEqual([
        ['acc', false],
        ['loss', true],
        ['also_not_found', true],
        ['not_found', true],
        ['conv_layers', true],
        ['conv_kernel_size', false],
        ['dense_layers', true],
        ['dropout', false],
      ]);
    });
  });
});
