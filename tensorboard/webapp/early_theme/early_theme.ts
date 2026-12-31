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
import {
  DarkThemeId,
  DEFAULT_DARK_THEME_ID,
  FEATURE_FLAG_STORAGE_KEY,
  FeatureFlags,
  isDarkThemeId,
} from '../feature_flag/types';
import {
  BackendSettings,
  GLOBAL_LOCAL_STORAGE_KEY,
  ThemeValue,
} from '../persistent_settings/_data_source/types';

export interface EarlyThemeSource {
  // `window.location.search`.
  search: string;
  // May throw, for example when the browser blocks site data.
  readStorage: (key: string) => string | null;
  prefersDark: boolean;
}

export interface EarlyTheme {
  darkMode: boolean;
  darkThemeId: DarkThemeId;
}

function readJson<T>(source: EarlyThemeSource, key: string): Partial<T> {
  try {
    const stored = JSON.parse(source.readStorage(key) ?? '{}') as T | null;
    return stored ?? {};
  } catch {
    return {};
  }
}

/**
 * Works out the theme the app will settle on, from the same places and in the
 * same order as the feature flag store: saved settings, then the query, then
 * saved feature flags, then the browser.
 */
export function getEarlyTheme(source: EarlyThemeSource): EarlyTheme {
  const settings = readJson<BackendSettings>(source, GLOBAL_LOCAL_STORAGE_KEY);
  const flags = readJson<FeatureFlags>(source, FEATURE_FLAG_STORAGE_KEY);
  const params = new URLSearchParams(source.search);

  let darkMode = flags.defaultEnableDarkMode ?? source.prefersDark;
  if (params.has('darkMode')) {
    darkMode = params.get('darkMode') !== 'false';
  }
  if (settings.theme !== ThemeValue.BROWSER_DEFAULT) {
    darkMode = flags.enableDarkModeOverride ?? darkMode;
  }
  if (settings.theme === ThemeValue.DARK) {
    darkMode = true;
  } else if (settings.theme === ThemeValue.LIGHT) {
    darkMode = false;
  }

  const darkThemeId =
    settings.darkTheme ?? params.get('darkTheme') ?? flags.darkThemeId;
  return {
    darkMode,
    darkThemeId: isDarkThemeId(darkThemeId)
      ? darkThemeId
      : DEFAULT_DARK_THEME_ID,
  };
}

/**
 * Declares the resolved color scheme on `<html>` before `<body>` exists.
 * Keeps the browser canvas dark in dark mode and lets a dark-mode parent
 * (like TensorWatch) keep an embedded iframe transparent instead of painting
 * an opaque white backdrop while TensorBoard loads.
 */
export function applyRootColorScheme(root: HTMLElement, theme: EarlyTheme) {
  root.style.colorScheme = theme.darkMode ? 'dark' : 'light';
}

/** Marks the page the way `DarkModeSupportContainer` does. */
export function applyTheme(body: HTMLElement, theme: EarlyTheme) {
  body.classList.toggle('dark-mode', theme.darkMode);
  body.dataset['tbDarkTheme'] = theme.darkThemeId;
}

/**
 * Calls back once the document has a body, which is before it can be painted:
 * mutation observers run at the end of the task that inserts the body.
 */
export function whenBodyExists(
  doc: Document,
  callback: (body: HTMLElement) => void
) {
  if (doc.body) {
    callback(doc.body);
    return;
  }
  const observer = new MutationObserver(() => {
    if (!doc.body) return;
    observer.disconnect();
    callback(doc.body);
  });
  observer.observe(doc.documentElement, {childList: true});
}
