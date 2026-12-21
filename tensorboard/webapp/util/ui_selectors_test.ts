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
  buildAppRoutingState,
  buildStateFromAppRoutingState,
} from '../app_routing/store/testing';
import {buildRoute} from '../app_routing/testing';
import {RouteKind} from '../app_routing/types';
import {State} from '../app_state';
import {DataLoadState} from '../types/data';
import {
  buildExperiment,
  buildExperimentState,
  buildStateFromExperimentsState,
} from '../experiments/store/testing';
import {
  buildFeatureFlag,
  buildState as buildStateFromFeatureFlagState,
  buildFeatureFlagState,
} from '../feature_flag/store/testing';
import {
  buildRun,
  buildRunsState,
  buildStateFromRunsState,
} from '../runs/store/testing';
import {
  getExperiment,
  getExperimentIdsFromRoute,
  getExperimentIdToAliasMap,
  getRouteKind,
  getRunSelectionMap,
} from '../selectors';
import {
  buildColorPalette,
  createSettings as buildSettings,
  createState as appStateFromSettingsState,
  createSettingsState as buildSettingsState,
} from '../settings/testing';
import {buildMockState} from '../testing/utils';
import {ColorPalette, DEFAULT_PALETTE} from './colors';
import {
  getCurrentRouteRunSelection,
  getMultiRunCardLoadState,
  getRunColorMap,
} from './ui_selectors';

describe('ui_selectors test', () => {
  beforeEach(() => {
    // Clear memoization in the internal selectors.
    getExperimentIdsFromRoute.release();
    getRunSelectionMap.release();
    getCurrentRouteRunSelection.release();
    getExperiment.release();
    getExperimentIdToAliasMap.release();
    getRouteKind.release();
  });

  describe('#getMultiRunCardLoadState', () => {
    it('ignores a deselected run that is still loading', () => {
      const runStates = {
        tagRunIds: ['run1', 'run2'],
        runToLoadState: {
          run1: DataLoadState.LOADED,
          run2: DataLoadState.LOADING,
        },
      };

      expect(
        getMultiRunCardLoadState('card1').projector(
          runStates,
          new Map([
            ['run1', true],
            ['run2', false],
          ])
        )
      ).toBe(DataLoadState.LOADED);
      expect(
        getMultiRunCardLoadState('card1').projector(
          runStates,
          new Map([
            ['run1', true],
            ['run2', true],
          ])
        )
      ).toBe(DataLoadState.LOADING);
    });
  });

  describe('#getCurrentRouteRunSelection', () => {
    it('returns selection map of current experiments', () => {
      const state = buildMockState({
        ...buildStateFromAppRoutingState(
          // The route only contains experiments 123 and 234
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.COMPARE_EXPERIMENT,
              params: {experimentIds: 'exp1:123,exp2:234'},
            }),
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIdToExpId: {
                r1: '123',
                r2: '234',
                r3: '345',
              },
            },
            {
              selectionState: new Map([
                ['r1', true],
                ['r2', false],
                ['r3', true],
              ]),
            }
          )
        ),
        ...buildStateFromExperimentsState(
          buildExperimentState({
            experimentMap: {
              '123': buildExperiment({id: '123', name: 'Experiment 123'}),
              '234': buildExperiment({id: '234', name: 'Experiment 234'}),
              '345': buildExperiment({id: '345', name: 'Experiment 345'}),
            },
          })
        ),
      });

      // Runs form experiment 345 are not included in the final result.
      expect(getCurrentRouteRunSelection(state)).toEqual(
        new Map([
          ['r1', true],
          ['r2', false],
        ])
      );
    });

    it('returns null if current route does not have experimentIds', () => {
      const state = buildMockState({
        ...buildStateFromAppRoutingState(
          buildAppRoutingState({
            activeRoute: buildRoute({
              routeKind: RouteKind.UNKNOWN,
              params: {},
            }),
          })
        ),
        ...buildStateFromRunsState(
          buildRunsState(
            {
              runIdToExpId: {
                r1: '234',
                r2: '234',
              },
            },
            {
              selectionState: new Map([
                ['r1', true],
                ['r2', false],
              ]),
            }
          )
        ),
        ...buildStateFromExperimentsState(
          buildExperimentState({
            experimentMap: {
              '234': buildExperiment({id: '234', name: 'Experiment 234'}),
            },
          })
        ),
      });

      expect(getCurrentRouteRunSelection(state)).toBeNull();
    });

    describe('regex filter', () => {
      it('filters runs based on regex and run name', () => {
        const state = buildMockState({
          ...buildStateFromAppRoutingState(
            buildAppRoutingState({
              activeRoute: buildRoute({
                routeKind: RouteKind.EXPERIMENT,
                params: {experimentId: '234'},
              }),
            })
          ),
          ...buildStateFromRunsState(
            buildRunsState(
              {
                runIds: {
                  '234': ['234/run1', '234/run2', '234/run3'],
                },
                runIdToExpId: {
                  '234/run1': '234',
                  '234/run2': '234',
                  '234/run3': '234',
                },
                runMetadata: {
                  '234/run1': buildRun({id: '234/run1', name: 'run1'}),
                  '234/run2': buildRun({id: '234/run2', name: 'run2'}),
                  '234/run3': buildRun({id: '234/run3', name: 'run3'}),
                },
                regexFilter: '^r.n[1]',
              },
              {
                selectionState: new Map([
                  ['234/run1', true],
                  ['234/run2', true],
                  ['234/run3', false],
                ]),
              }
            )
          ),
          ...buildStateFromExperimentsState(
            buildExperimentState({
              experimentMap: {
                '234': buildExperiment({id: '234', name: 'Experiment 234'}),
              },
            })
          ),
        });

        expect(getCurrentRouteRunSelection(state)).toEqual(
          new Map([
            ['234/run1', true],
            ['234/run2', false],
            ['234/run3', false],
          ])
        );
      });

      it('keeps the same map when a regex change leaves selection unchanged', () => {
        const buildState = (regexFilter: string) =>
          buildMockState({
            ...buildStateFromAppRoutingState(
              buildAppRoutingState({
                activeRoute: buildRoute({
                  routeKind: RouteKind.EXPERIMENT,
                  params: {experimentId: '234'},
                }),
              })
            ),
            ...buildStateFromRunsState(
              buildRunsState(
                {
                  runIds: {'234': ['234/run1', '234/run2']},
                  runIdToExpId: {'234/run1': '234', '234/run2': '234'},
                  runMetadata: {
                    '234/run1': buildRun({id: '234/run1', name: 'run1'}),
                    '234/run2': buildRun({id: '234/run2', name: 'run2'}),
                  },
                  regexFilter,
                },
                {
                  selectionState: new Map([
                    ['234/run1', true],
                    ['234/run2', false],
                  ]),
                }
              )
            ),
            ...buildStateFromExperimentsState(
              buildExperimentState({
                experimentMap: {
                  '234': buildExperiment({id: '234', name: 'Experiment 234'}),
                },
              })
            ),
          });

        // Typing "r", "ru", "run" never excludes the selected run, so
        // downstream selectors must keep their memoized results.
        const initial = getCurrentRouteRunSelection(buildState('r'));
        expect(getCurrentRouteRunSelection(buildState('ru'))).toBe(initial);
        expect(getCurrentRouteRunSelection(buildState('run'))).toBe(initial);

        const excluded = getCurrentRouteRunSelection(buildState('run2'));
        expect(excluded).not.toBe(initial);
        expect(excluded).toEqual(
          new Map([
            ['234/run1', false],
            ['234/run2', false],
          ])
        );
      });

      it('filters run name and alias in compare mode', () => {
        const state = buildMockState({
          ...buildStateFromAppRoutingState(
            buildAppRoutingState({
              activeRoute: buildRoute({
                routeKind: RouteKind.COMPARE_EXPERIMENT,
                params: {experimentIds: 'apple:123,banana:234'},
              }),
            })
          ),
          ...buildStateFromRunsState(
            buildRunsState(
              {
                runIds: {
                  '123': ['123/run1', '123/run2', '123/run3'],
                  '234': ['234/run1', '234/run2', '234/run3'],
                },
                runIdToExpId: {
                  '123/run1': '123',
                  '123/run2': '123',
                  '123/run3': '123',
                  '234/run1': '234',
                  '234/run2': '234',
                  '234/run3': '234',
                },
                runMetadata: {
                  '123/run1': buildRun({id: '123/run1', name: 'run1'}),
                  '123/run2': buildRun({id: '123/run2', name: 'run2'}),
                  '123/run3': buildRun({id: '123/run3', name: 'run3'}),
                  '234/run1': buildRun({id: '234/run1', name: 'run1'}),
                  '234/run2': buildRun({id: '234/run2', name: 'run2'}),
                  '234/run3': buildRun({id: '234/run3', name: 'run3'}),
                },
                regexFilter: '^(apple/r..3|r.n[1])',
              },
              {
                selectionState: new Map([
                  ['123/run1', false],
                  ['123/run2', true],
                  ['123/run3', true],
                  ['234/run1', true],
                  ['234/run2', true],
                  ['234/run3', false],
                ]),
              }
            )
          ),
          ...buildStateFromExperimentsState(
            buildExperimentState({
              experimentMap: {
                '123': buildExperiment({id: '123', name: 'Experiment 123'}),
                '234': buildExperiment({id: '234', name: 'Experiment 234'}),
              },
            })
          ),
        });

        expect(getCurrentRouteRunSelection(state)).toEqual(
          new Map([
            // Inherits false from `selectionState`.
            ['123/run1', false],
            // legacy name = "apple/run2" and does not match `r.n[1]` and
            // `apple/r..3`.
            ['123/run2', false],
            // legacy name = "appple/run3" matches "apple/r..3".
            ['123/run3', true],
            // legacy name = "banana/run1". Inherits true + matches `r.n[1]`.
            ['234/run1', true],
            // legacy name = "banana/run2". Does not match `r.n[1]` and
            // `apple/r..3`.
            ['234/run2', false],
            // Inherits false from `selectionState`.
            ['234/run3', false],
          ])
        );
      });

      it('does not violently throw when an experiment metadata is null', () => {
        const state = buildMockState({
          ...buildStateFromAppRoutingState(
            buildAppRoutingState({
              activeRoute: buildRoute({
                routeKind: RouteKind.COMPARE_EXPERIMENT,
                params: {experimentIds: 'apple:123,banana:234'},
              }),
            })
          ),
          ...buildStateFromRunsState(
            buildRunsState(
              {
                runIds: {
                  '123': ['123/run1', '123/run2'],
                  '234': ['234/run1', '234/run2'],
                },
                runIdToExpId: {
                  '123/run1': '123',
                  '123/run2': '123',
                  '234/run1': '234',
                  '234/run2': '234',
                },
                runMetadata: {
                  '123/run1': buildRun({id: '123/run1', name: 'run1'}),
                  '123/run2': buildRun({id: '123/run2', name: 'run2'}),
                  '234/run1': buildRun({id: '234/run1', name: 'run1'}),
                  '234/run2': buildRun({id: '234/run2', name: 'run2'}),
                },
                regexFilter: 'run1',
              },
              {
                selectionState: new Map([
                  ['123/run1', true],
                  ['123/run2', true],
                  ['234/run1', true],
                  ['234/run2', true],
                ]),
              }
            )
          ),
          ...buildStateFromExperimentsState(
            buildExperimentState({
              experimentMap: {
                '123': buildExperiment({id: '123', name: 'Experiment 123'}),
                // 234 experiment metadata does not exist.
              },
            })
          ),
        });

        expect(getCurrentRouteRunSelection(state)).toEqual(
          new Map([
            ['123/run1', true],
            ['123/run2', false],
            ['234/run1', true],
            ['234/run2', false],
          ])
        );
      });
    });
  });

  describe('#getRunColorMap', () => {
    function buildState(
      defaultRunColorIdForGroupBy: Map<string, number> = new Map(),
      runColorOverrideForGroupBy: Map<string, string> = new Map(),
      colorPalette: ColorPalette = buildColorPalette(),
      useDarkMode: boolean = false,
      selected: string[] = []
    ): State {
      return buildMockState({
        ...buildStateFromRunsState(
          buildRunsState(
            {
              defaultRunColorIdForGroupBy,
              runColorOverrideForGroupBy,
            },
            {selectionState: new Map(selected.map((id) => [id, true]))}
          )
        ),
        ...appStateFromSettingsState(
          buildSettingsState({
            settings: buildSettings({colorPalette}),
          })
        ),
        ...buildStateFromFeatureFlagState(
          buildFeatureFlagState({
            defaultFlags: buildFeatureFlag({
              defaultEnableDarkMode: useDarkMode,
            }),
          })
        ),
      });
    }

    it('returns color from color id from the default PALETTE', () => {
      const state = buildState(
        new Map([
          ['234/run1', 0],
          ['234/run2', 0],
          ['234/run3', 1],
        ]),
        new Map(),
        buildColorPalette({
          colors: [
            {name: 'color1', lightHex: '#000', darkHex: '#aaa'},
            {name: 'color2', lightHex: '#111', darkHex: '#bbb'},
            {name: 'color3', lightHex: '#222', darkHex: '#ccc'},
          ],
        }),
        false
      );

      expect(getRunColorMap(state)).toEqual({
        '234/run1': '#000',
        '234/run2': '#000',
        '234/run3': '#111',
      });
    });

    it('sets color to inactive one when id is -1', () => {
      const state = buildState(
        new Map([
          ['234/run1', -1],
          ['234/run2', 0],
        ]),
        new Map(),
        buildColorPalette({
          colors: [
            {name: 'color1', lightHex: '#000', darkHex: '#aaa'},
            {name: 'color2', lightHex: '#111', darkHex: '#bbb'},
          ],
          inactive: {name: 'color3', lightHex: '#222', darkHex: '#ccc'},
        }),
        false
      );

      expect(getRunColorMap(state)).toEqual({
        '234/run1': '#222',
        '234/run2': '#000',
      });
    });

    it('returns runColorOverride one if it is present', () => {
      const state = buildState(
        new Map([
          ['234/run1', -1],
          ['234/run2', 0],
        ]),
        new Map([['234/run1', '#aaa']]),
        buildColorPalette({
          colors: [
            {name: 'color1', lightHex: '#000', darkHex: '#aaa'},
            {name: 'color2', lightHex: '#111', darkHex: '#bbb'},
          ],
        }),
        false
      );

      expect(getRunColorMap(state)).toEqual({
        '234/run1': '#aaa',
        '234/run2': '#000',
      });
    });

    it('reserves overrides and separates selected groups before recycling slots', () => {
      const state = buildState(
        new Map([
          ['first', 0],
          ['second', 3],
          ['peer', 3],
          ['custom', 2],
        ]),
        new Map([['custom', '#AAA']]),
        buildColorPalette({
          colors: [
            {name: 'A', lightHex: '#aaa', darkHex: '#000'},
            {name: 'B', lightHex: '#bbb', darkHex: '#111'},
            {name: 'C', lightHex: '#ccc', darkHex: '#222'},
          ],
        }),
        false,
        ['first', 'second', 'custom']
      );
      expect(getRunColorMap(state)).toEqual({
        first: '#bbb',
        second: '#ccc',
        peer: '#ccc',
        custom: '#AAA',
      });
    });

    it('keeps natural slots stable when an earlier colliding run disappears', () => {
      const palette = DEFAULT_PALETTE;
      const ids = new Map([
        ['first', 0],
        ['wrapped', palette.colors.length],
        ['one', 1],
        ['two', 2],
      ]);
      const before = getRunColorMap(
        buildState(ids, new Map(), palette, false, [...ids.keys()])
      );
      expect(before.wrapped).toBe(palette.colors[3].lightHex);
      expect(before.one).toBe(palette.colors[1].lightHex);
      expect(before.two).toBe(palette.colors[2].lightHex);
      const after = getRunColorMap(
        buildState(ids, new Map(), palette, false, ['wrapped', 'one', 'two'])
      );
      expect(after.one).toBe(before.one);
      expect(after.two).toBe(before.two);
      expect(after.wrapped).toBe(palette.colors[0].lightHex);
    });

    it('cycles color palette even if ids are high', () => {
      const state = buildState(
        new Map([
          ['234/run1', 5],
          ['234/run2', 10],
          ['234/run3', 11],
        ]),
        new Map(),
        buildColorPalette({
          colors: [
            {name: 'color1', lightHex: '#000', darkHex: '#aaa'},
            {name: 'color2', lightHex: '#111', darkHex: '#bbb'},
            {name: 'color3', lightHex: '#222', darkHex: '#ccc'},
            {name: 'color4', lightHex: '#333', darkHex: '#ddd'},
            {name: 'color5', lightHex: '#444', darkHex: '#eee'},
            {name: 'color6', lightHex: '#555', darkHex: '#fff'},
          ],
        }),
        false
      );

      expect(getRunColorMap(state)).toEqual({
        '234/run1': '#555',
        '234/run2': '#444',
        '234/run3': '#555',
      });
    });

    it('returns darkHex when dark mode is enabled', () => {
      const state = buildState(
        new Map([
          ['234/run1', 0],
          ['234/run2', 0],
          ['234/run3', 1],
        ]),
        new Map(),
        buildColorPalette({
          colors: [
            {name: 'color1', lightHex: '#000', darkHex: '#aaa'},
            {name: 'color2', lightHex: '#111', darkHex: '#bbb'},
            {name: 'color3', lightHex: '#222', darkHex: '#ccc'},
          ],
        }),
        true
      );

      expect(getRunColorMap(state)).toEqual({
        '234/run1': '#aaa',
        '234/run2': '#aaa',
        '234/run3': '#bbb',
      });
    });
  });
});
