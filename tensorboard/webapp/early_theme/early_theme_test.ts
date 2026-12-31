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
import {partialFeatureFlagsLoaded} from '../feature_flag/actions/feature_flag_actions';
import {FeatureFlagMetadataMap} from '../feature_flag/store/feature_flag_metadata';
import {reducers} from '../feature_flag/store/feature_flag_reducers';
import {
  getDarkModeEnabled,
  getDarkThemeId,
} from '../feature_flag/store/feature_flag_selectors';
import {buildState} from '../feature_flag/store/testing';
import {FEATURE_FLAG_STORAGE_KEY, FeatureFlags} from '../feature_flag/types';
import {persistentSettingsLoaded} from '../persistent_settings';
import {
  OSSSettingsConverter,
  PersistentSettingsDataSourceImpl,
} from '../persistent_settings/_data_source/persistent_settings_data_source';
import {
  GLOBAL_LOCAL_STORAGE_KEY,
  ThemeValue,
} from '../persistent_settings/_data_source/types';
import {FeatureFlagOverrideDataSource} from '../webapp_data_source/tb_feature_flag_data_source';
import {
  applyRootColorScheme,
  applyTheme,
  EarlyTheme,
  getEarlyTheme,
  whenBodyExists,
} from './early_theme';

interface Visit {
  settings?: {} | string;
  flags?: Partial<FeatureFlags>;
  search?: string;
  prefersDark?: boolean;
}

describe('early theme', () => {
  function readStorage({settings, flags}: Visit, key: string): string | null {
    const stored = {
      [GLOBAL_LOCAL_STORAGE_KEY]: settings,
      [FEATURE_FLAG_STORAGE_KEY]: flags,
    }[key];
    if (stored === undefined) return null;
    return typeof stored === 'string' ? stored : JSON.stringify(stored);
  }

  function getTheme(visit: Visit): EarlyTheme {
    return getEarlyTheme({
      search: visit.search ?? '',
      prefersDark: visit.prefersDark ?? false,
      readStorage: (key) => readStorage(visit, key),
    });
  }

  it('follows the browser when nothing was chosen', () => {
    expect(getTheme({prefersDark: true}).darkMode).toBeTrue();
    expect(getTheme({prefersDark: false}).darkMode).toBeFalse();
  });

  it('prefers the saved theme over the query and the browser', () => {
    expect(
      getTheme({
        settings: {theme: ThemeValue.LIGHT, darkTheme: 'github'},
        search: '?darkMode=true&darkTheme=codex',
        prefersDark: true,
      })
    ).toEqual({darkMode: false, darkThemeId: 'github'});
  });

  it('falls back when what was saved is unusable', () => {
    for (const settings of ['not json', 'null', {darkTheme: 'gone'}]) {
      expect(getTheme({settings, prefersDark: true})).toEqual({
        darkMode: true,
        darkThemeId: 'default',
      });
    }
    expect(
      getEarlyTheme({
        search: '',
        prefersDark: true,
        readStorage: () => {
          throw new Error('storage is blocked');
        },
      })
    ).toEqual({darkMode: true, darkThemeId: 'default'});
  });

  describe('compared with the app', () => {
    let visit: Visit;

    beforeEach(() => {
      spyOn(window.localStorage, 'getItem').and.callFake((key) =>
        readStorage(visit, key)
      );
      spyOn(window, 'matchMedia').and.callFake(
        () => ({matches: visit.prefersDark} as MediaQueryList)
      );
    });

    /** The theme in the store once the app has read everything. */
    function getAppTheme(): EarlyTheme {
      const features = new FeatureFlagOverrideDataSource({
        getParams: () => new URLSearchParams(visit.search),
      }).getFeatures(true, FeatureFlagMetadataMap);
      let state = reducers(undefined, partialFeatureFlagsLoaded({features}));
      new PersistentSettingsDataSourceImpl(new OSSSettingsConverter())
        .getSettings()
        .subscribe((partialSettings) => {
          state = reducers(state, persistentSettingsLoaded({partialSettings}));
        });
      return {
        darkMode: getDarkModeEnabled(buildState(state)),
        darkThemeId: getDarkThemeId(buildState(state)),
      };
    }

    for (const theme of [undefined, ...Object.values(ThemeValue), 'gone']) {
      it(`agrees when the saved theme is ${theme}`, () => {
        for (const darkTheme of [undefined, 'github', 'gone'])
          for (const flags of [
            {},
            {defaultEnableDarkMode: true},
            {defaultEnableDarkMode: false, enableDarkModeOverride: null},
            {enableDarkModeOverride: true, darkThemeId: 'vscode' as const},
            {enableDarkModeOverride: false},
          ])
            for (const search of [
              '',
              '?darkMode=true&darkTheme=codex',
              '?darkMode=false',
              '?darkMode&darkTheme=gone',
            ])
              for (const prefersDark of [true, false]) {
                visit = {
                  settings: {theme, darkTheme},
                  flags,
                  search,
                  prefersDark,
                };
                expect(getTheme(visit))
                  .withContext(JSON.stringify(visit))
                  .toEqual(getAppTheme());
              }
      });
    }
  });

  it('sets color-scheme on the root element', () => {
    const root = document.createElement('html');
    applyRootColorScheme(root, {darkMode: true, darkThemeId: 'catppuccin'});
    expect(root.style.colorScheme).toBe('dark');

    applyRootColorScheme(root, {darkMode: false, darkThemeId: 'default'});
    expect(root.style.colorScheme).toBe('light');
  });

  it('marks the body', () => {
    const body = document.createElement('body');
    applyTheme(body, {darkMode: true, darkThemeId: 'catppuccin'});
    expect(body.classList).toContain('dark-mode');
    expect(body.dataset['tbDarkTheme']).toBe('catppuccin');

    applyTheme(body, {darkMode: false, darkThemeId: 'default'});
    expect(body.classList).not.toContain('dark-mode');
  });

  it('waits for the body', async () => {
    const doc = document.implementation.createHTMLDocument();
    const body = doc.body;
    body.remove();
    const callback = jasmine.createSpy();
    const called = new Promise<HTMLElement>((resolve) => {
      whenBodyExists(doc, callback.and.callFake(resolve));
    });
    expect(callback).not.toHaveBeenCalled();

    doc.documentElement.appendChild(body);
    expect(await called).toBe(body);
  });

  it('uses a body that is already there', () => {
    const callback = jasmine.createSpy();
    whenBodyExists(document, callback);
    expect(callback).toHaveBeenCalledOnceWith(document.body);
  });
});
