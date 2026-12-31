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
/**
 * Runs before the page first paints. The app only learns the theme after its
 * bundle has loaded, and until then the browser would show a white page.
 */
import {
  applyRootColorScheme,
  applyTheme,
  getEarlyTheme,
  whenBodyExists,
} from './early_theme';

const theme = getEarlyTheme({
  search: window.location.search,
  readStorage: (key) => window.localStorage.getItem(key),
  prefersDark: window.matchMedia('(prefers-color-scheme: dark)').matches,
});
applyRootColorScheme(document.documentElement, theme);
whenBodyExists(document, (body) => applyTheme(body, theme));
