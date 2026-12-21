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
import {Injectable} from '@angular/core';
import {BehaviorSubject} from 'rxjs';

export interface SeedSettings {
  enabled: boolean;
  /** Empty groups matching seed tokens, * groups every run, otherwise a parameter key. */
  pattern: string;
  center: 'mean' | 'median';
  band: 'iqr' | 'stddev' | 'none';
  individuals: 'hide' | 'faint' | 'show';
}

export const DEFAULT_SEED_SETTINGS: SeedSettings = {
  enabled: false,
  pattern: '',
  center: 'mean',
  band: 'iqr',
  individuals: 'faint',
};

export function validGroupingKey(key: string) {
  return key === '' || key === '*' || /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key);
}

@Injectable({providedIn: 'root'})
export class SeedSettingsService {
  private readonly settings = new BehaviorSubject(DEFAULT_SEED_SETTINGS);
  readonly settings$ = this.settings.asObservable();

  get value() {
    return this.settings.value;
  }

  update(change: Partial<SeedSettings>) {
    this.restore({...this.value, ...change});
  }

  restore(value: unknown) {
    const settings = parseSeedSettings(value);
    if (settings) this.settings.next(settings);
  }
}

export function parseSeedSettings(value: unknown): SeedSettings | null {
  if (!value || typeof value !== 'object') return null;
  const {enabled, pattern, center, band, individuals} =
    value as Partial<SeedSettings>;
  if (
    typeof enabled !== 'boolean' ||
    typeof pattern !== 'string' ||
    !validGroupingKey(pattern) ||
    (center !== 'mean' && center !== 'median') ||
    (band !== 'none' && band !== 'iqr' && band !== 'stddev') ||
    (individuals !== 'hide' &&
      individuals !== 'faint' &&
      individuals !== 'show')
  )
    return null;
  return {enabled, pattern, center, band, individuals};
}
