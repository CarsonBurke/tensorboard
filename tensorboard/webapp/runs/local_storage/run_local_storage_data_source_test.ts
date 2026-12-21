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
import {SortingOrder} from '../../widgets/data_table/types';
import {Run} from '../types';
import {
  RunLocalStorageDataSource,
  TEST_ONLY,
} from './run_local_storage_data_source';

function createRun(id: string): Run {
  return {id, name: id, startTime: 0};
}

describe('RunLocalStorageDataSource', () => {
  let dataSource: RunLocalStorageDataSource;

  beforeEach(() => {
    dataSource = new RunLocalStorageDataSource();
    window.localStorage.removeItem(TEST_ONLY.RUN_LOCAL_STORAGE_KEY);
    window.localStorage.removeItem(TEST_ONLY.aliasKey('namespace'));
    window.localStorage.removeItem(TEST_ONLY.aliasKey('other'));
  });

  afterEach(() => {
    window.localStorage.removeItem(TEST_ONLY.RUN_LOCAL_STORAGE_KEY);
    window.localStorage.removeItem(TEST_ONLY.aliasKey('namespace'));
    window.localStorage.removeItem(TEST_ONLY.aliasKey('other'));
  });

  it('preserves local aliases across windows and supports resetting them', () => {
    const page = [createRun('visible')];
    const state = {
      selection: new Map<string, boolean>(),
      colorOverrides: new Map<string, string>(),
    };
    dataSource.setState('namespace', page, {
      ...state,
      aliases: new Map([['offpage', 'Baseline']]),
    });
    expect(
      new RunLocalStorageDataSource()
        .getState('namespace', page)
        .aliases?.get('offpage')
    ).toBe('Baseline');
    dataSource.setState('namespace', page, state);
    expect(
      new RunLocalStorageDataSource().getState('namespace', page).aliases
    ).toBeUndefined();
  });

  it('keeps aliases per logdir while selection belongs only to the latest one', () => {
    const page = [createRun('shared')];
    const state = {
      selection: new Map([['shared', true]]),
      colorOverrides: new Map<string, string>(),
    };
    dataSource.setState('namespace', page, {
      ...state,
      aliases: new Map([['shared', 'Original']]),
    });
    dataSource.setState('other', page, {
      ...state,
      aliases: new Map([['shared', 'Other']]),
    });
    const restored = new RunLocalStorageDataSource();
    expect(restored.getState('namespace', page).selection.size).toBe(0);
    expect(restored.getState('namespace', page).aliases?.get('shared')).toBe(
      'Original'
    );
    expect(restored.getState('other', page).aliases?.get('shared')).toBe(
      'Other'
    );
    restored.setState('other', page, state);
    expect(restored.getState('other', page).aliases).toBeUndefined();
    expect(restored.getState('namespace', page).aliases?.get('shared')).toBe(
      'Original'
    );
  });

  it('keeps session aliases on failed writes and retries on the next sync', () => {
    const page = [createRun('run')];
    const state = {
      selection: new Map<string, boolean>(),
      colorOverrides: new Map<string, string>(),
      aliases: new Map([['run', 'Baseline']]),
    };
    const write = spyOn(window.localStorage, 'setItem').and.throwError('quota');
    dataSource.setState('namespace', page, state);
    expect(dataSource.getState('namespace', page).aliases).toEqual(
      state.aliases
    );
    write.and.callThrough();
    dataSource.setState('namespace', page, state);
    expect(
      new RunLocalStorageDataSource().getState('namespace', page).aliases
    ).toEqual(state.aliases);
  });

  it('round trips numeric run ids in selection order', () => {
    const runs = ['1', '2', '3'].map(createRun);
    dataSource.setState('namespace', runs, {
      selection: new Map([
        ['2', true],
        ['3', true],
        ['1', true],
      ]),
      colorOverrides: new Map(),
    });
    expect([
      ...new RunLocalStorageDataSource()
        .getState('namespace', runs)
        .selection.keys(),
    ]).toEqual(['2', '3', '1']);
    dataSource.setState('namespace', runs, {
      selection: new Map([
        ['3', true],
        ['1', true],
        ['2', true],
      ]),
      colorOverrides: new Map(),
    });
    expect([
      ...new RunLocalStorageDataSource()
        .getState('namespace', runs)
        .selection.keys(),
    ]).toEqual(['3', '1', '2']);
  });

  it('ignores invalid ordering entries and retains legacy selection entries', () => {
    window.localStorage.setItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        namespaces: {
          namespace: {
            runIds: ['A', 'B', 'C'],
            selection: {A: true, B: false, C: true},
            selectionOrder: ['C', null, 'missing', 'C'],
            colorOverrides: {},
          },
        },
      })
    );
    expect([...dataSource.getState('namespace', []).selection]).toEqual([
      ['C', true],
      ['A', true],
      ['B', false],
    ]);
  });

  it('returns empty state for empty storage', () => {
    const state = dataSource.getState('namespace', [createRun('run1')]);

    expect(state.selection).toEqual(new Map());
    expect(state.colorOverrides).toEqual(new Map());
    expect(state.newestRunId).toBeUndefined();
  });

  it('returns empty state for malformed storage', () => {
    window.localStorage.setItem(TEST_ONLY.RUN_LOCAL_STORAGE_KEY, '{');

    const state = dataSource.getState('namespace', [createRun('run1')]);

    expect(state.selection).toEqual(new Map());
    expect(state.colorOverrides).toEqual(new Map());
  });

  it('retains saved selections and explicit colors outside the visible page', () => {
    window.localStorage.setItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        namespaces: {
          namespace: {
            updatedAtMs: 1,
            runIds: ['run1', 'deleted'],
            selection: {run1: true, deleted: false},
            colorOverrides: {run1: '#fff', deleted: '#000'},
            newestRunId: 'deleted',
          },
        },
      })
    );

    const state = dataSource.getState('namespace', [createRun('run1')]);

    expect(state.selection).toEqual(
      new Map([
        ['run1', true],
        ['deleted', false],
      ])
    );
    expect(state.colorOverrides).toEqual(
      new Map([
        ['run1', '#fff'],
        ['deleted', '#000'],
      ])
    );
    expect(state.newestRunId).toBe('deleted');
  });

  it('writes the active page and user-owned off-page selections and colors', () => {
    window.localStorage.setItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        namespaces: {
          oldNamespace: {
            updatedAtMs: 1,
            runIds: ['oldRun'],
            selection: {oldRun: true},
            colorOverrides: {oldRun: '#abc'},
          },
        },
      })
    );

    dataSource.setState('namespace', [createRun('run1')], {
      selection: new Map([
        ['run1', false],
        ['deleted', true],
      ]),
      colorOverrides: new Map([
        ['run1', '#fff'],
        ['deleted', '#000'],
      ]),
      newestRunId: 'run1',
    });

    const serialized = window.localStorage.getItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY
    );
    expect(JSON.parse(serialized!) as object).toEqual({
      version: 1,
      namespaces: {
        namespace: {
          updatedAtMs: jasmine.any(Number),
          runIds: ['run1', 'deleted'],
          selection: {run1: false, deleted: true},
          selectionOrder: ['run1', 'deleted'],
          colorOverrides: {run1: '#fff', deleted: '#000'},
          newestRunId: 'run1',
        },
      },
    });
  });

  it('persists runs with object prototype names', () => {
    dataSource.setState('namespace', [createRun('__proto__')], {
      selection: new Map([['__proto__', true]]),
      colorOverrides: new Map([['__proto__', '#fff']]),
    });

    const serialized = window.localStorage.getItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY
    );
    expect(serialized).toContain('"__proto__"');
    expect(dataSource.getState('namespace', [createRun('__proto__')])).toEqual({
      selection: new Map([['__proto__', true]]),
      colorOverrides: new Map([['__proto__', '#fff']]),
    });
  });

  it('does not rewrite when active namespace state is unchanged', () => {
    window.localStorage.setItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        namespaces: {
          namespace: {
            updatedAtMs: 1,
            runIds: ['run1'],
            selection: {run1: true},
            selectionOrder: ['run1'],
            colorOverrides: {run1: '#fff'},
            newestRunId: 'run1',
          },
        },
      })
    );
    const setItemSpy = spyOn(window.localStorage, 'setItem').and.callThrough();

    dataSource.setState('namespace', [createRun('run1')], {
      selection: new Map([['run1', true]]),
      colorOverrides: new Map([['run1', '#fff']]),
      newestRunId: 'run1',
    });

    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it('preserves user-owned state on an empty page until selection and colors are cleared', () => {
    const ownedState = {
      selection: new Map([['run1', true]]),
      colorOverrides: new Map([['run1', '#fff']]),
    };
    dataSource.setState('namespace', [], ownedState);
    expect(new RunLocalStorageDataSource().getState('namespace', [])).toEqual(
      ownedState
    );

    dataSource.setState('namespace', [], {
      selection: new Map(),
      colorOverrides: new Map(),
    });
    expect(new RunLocalStorageDataSource().getState('namespace', [])).toEqual({
      selection: new Map(),
      colorOverrides: new Map(),
    });
  });

  it('prefers the latest session state after a failed write', () => {
    window.localStorage.setItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        namespaces: {
          namespace: {
            updatedAtMs: 1,
            runIds: ['run1'],
            selection: {run1: true},
            colorOverrides: {},
          },
        },
      })
    );
    const setItemSpy = spyOn(window.localStorage, 'setItem').and.throwError(
      'quota exceeded'
    );

    dataSource.setState('namespace', [createRun('run1')], {
      selection: new Map([['run1', false]]),
      colorOverrides: new Map(),
    });

    expect(
      dataSource.getState('namespace', [createRun('run1')]).selection
    ).toEqual(new Map([['run1', false]]));

    setItemSpy.and.callThrough();
    dataSource.setState('namespace', [createRun('run1')], {
      selection: new Map([['run1', false]]),
      colorOverrides: new Map(),
    });

    expect(setItemSpy).toHaveBeenCalledTimes(2);
    expect(
      window.localStorage.getItem(TEST_ONLY.RUN_LOCAL_STORAGE_KEY)
    ).toContain('"run1":false');
  });

  it('does not read stale state after a failed removal', () => {
    window.localStorage.setItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        namespaces: {
          namespace: {
            updatedAtMs: 1,
            runIds: ['run1'],
            selection: {run1: true},
            colorOverrides: {},
          },
        },
      })
    );
    const removeItemSpy = spyOn(
      window.localStorage,
      'removeItem'
    ).and.throwError('unavailable');

    dataSource.setState('namespace', [], {
      selection: new Map(),
      colorOverrides: new Map(),
    });

    expect(
      dataSource.getState('namespace', [createRun('run1')]).selection
    ).toEqual(new Map());
    removeItemSpy.and.callThrough();
  });

  it('persists and restores the run sorting selection', () => {
    dataSource.setState('namespace', [createRun('run1')], {
      selection: new Map([['run1', true]]),
      colorOverrides: new Map(),
      sortingInfo: {name: '\0runStartTime', order: SortingOrder.DESCENDING},
    });

    const state = dataSource.getState('namespace', [createRun('run1')]);

    expect(state.sortingInfo).toEqual({
      name: '\0runStartTime',
      order: SortingOrder.DESCENDING,
    });
  });

  it('ignores malformed stored sorting selection', () => {
    window.localStorage.setItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        namespaces: {
          namespace: {
            updatedAtMs: 1,
            runIds: ['run1'],
            selection: {run1: true},
            colorOverrides: {},
            sortingInfo: {name: 'run', order: 5},
          },
        },
      })
    );

    const state = dataSource.getState('namespace', [createRun('run1')]);

    expect(state.sortingInfo).toBeUndefined();
  });

  it('ignores invalid hex colors', () => {
    window.localStorage.setItem(
      TEST_ONLY.RUN_LOCAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        namespaces: {
          namespace: {
            updatedAtMs: 1,
            runIds: ['short', 'bad5', 'bad7', 'long'],
            selection: {},
            colorOverrides: {
              short: '#abc',
              bad5: '#12345',
              bad7: '#1234567',
              long: '#12345678',
            },
          },
        },
      })
    );

    const state = dataSource.getState('namespace', [
      createRun('short'),
      createRun('bad5'),
      createRun('bad7'),
      createRun('long'),
    ]);

    expect(state.colorOverrides).toEqual(
      new Map([
        ['short', '#abc'],
        ['long', '#12345678'],
      ])
    );
  });
});
