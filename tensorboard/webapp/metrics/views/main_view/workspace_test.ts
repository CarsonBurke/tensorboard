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
import {GroupByKey} from '../../../runs/types';
import {PluginType, XAxisType} from '../../types';
import {DEFAULT_SEED_SETTINGS} from '../card_renderer/seed_settings';
import {
  parseWorkspace,
  readWorkspaces,
  Workspace,
  workspaceKey,
} from './workspace';

describe('Time Series workspaces', () => {
  const view: Workspace = {
    version: 1,
    name: 'Validation',
    runIds: ['exp/seed3', 'exp/seed1'],
    runFilter: 'seed',
    tagFilter: '',
    pins: [{plugin: PluginType.SCALARS, tag: 'eval/loss'}],
    pinPattern: 'eval/',
    groupBy: {key: GroupByKey.REGEX, regexString: '(seed)'},
    seeds: {...DEFAULT_SEED_SETTINGS, enabled: true},
    axis: XAxisType.STEP,
    smoothing: 0.6,
    columns: 3,
    width: null,
    plugins: [PluginType.SCALARS],
    settingsOpen: false,
    syncZoom: true,
    extent: [123, 456],
    baseline: 'exp/seed1',
    comparisonOpen: true,
  };

  it('round trips explicit stacking order, empty fixed selection and a live query separately', () => {
    const list = [view, {...view, runIds: []}, {...view, runIds: null}];
    const storage = jasmine.createSpyObj<Storage>('storage', ['getItem']);
    storage.getItem.and.returnValue(JSON.stringify(list));
    expect(readWorkspaces(storage, 'key')).toEqual(list);
  });

  it('keeps workspaces private to the logdir and experiment set', () => {
    const key = workspaceKey('logs', ['a', 'b']);
    expect(workspaceKey('logs', ['b', 'a'])).toBe(key);
    expect(workspaceKey('logs', ['a,b'])).not.toBe(key);
    expect(workspaceKey('other', ['a', 'b'])).not.toBe(key);
  });

  it('rejects malformed files before applying any of their settings', () => {
    expect(parseWorkspace(null)).toBeNull();
    for (const override of [
      {version: 2},
      {name: '  '},
      {runIds: ['1', '1']},
      {runIds: [2]},
      {axis: 'time'},
      {smoothing: 1},
      {extent: [2, 1]},
      {extent: [1, Infinity]},
      {columns: 5},
      {pinPattern: '('},
      {tagFilter: '['},
      {runFilter: '*'},
      {plugins: ['other']},
      {pins: [{plugin: 'images', tag: 'frame', sample: -1}]},
      {groupBy: {key: GroupByKey.REGEX, regexString: '('}},
      {seeds: {...view.seeds, band: 'invalid'}},
    ]) {
      expect(parseWorkspace({...view, ...override})).toBeNull();
    }
  });
});
