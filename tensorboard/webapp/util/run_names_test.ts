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
import {getDistinguishingNames, splitTimestamp} from './run_names';

describe('run names', () => {
  describe('splitTimestamp', () => {
    it('splits off a trailing Unix time in any common unit', () => {
      const expected = {name: 'Hopper-v4__ppo__1', timeInMs: 1700000000000};
      expect(splitTimestamp('Hopper-v4__ppo__1__1700000000')).toEqual(expected);
      expect(splitTimestamp('Hopper-v4__ppo__1-1700000000123')).toEqual(
        expected
      );
      expect(splitTimestamp('Hopper-v4__ppo__1_1700000000123456789')).toEqual(
        expected
      );
    });

    it('leaves other names alone', () => {
      for (const name of [
        'ppo',
        'ppo_seed_1',
        'ppo_20240115',
        'steps1700000000',
        'ppo_9700000000',
        'ppo_seed_1234567890',
        'ppo_seed_1987654321',
        '1700000000',
        '__1700000000',
        '',
      ]) {
        expect(splitTimestamp(name)).toEqual({name, timeInMs: null});
      }
    });
  });

  describe('getDistinguishingNames', () => {
    const shorten = (...names: string[]) => [
      ...getDistinguishingNames(names).values(),
    ];

    it('omits what all names share', () => {
      expect(
        shorten(
          'HalfCheetah-v4__ppo__1__1700000000',
          'HalfCheetah-v4__sac__2__1700009999'
        )
      ).toEqual(['…ppo__1', '…sac__2']);
      expect(
        shorten('sweeps/a/big_model/train', 'sweeps/b/big_model/train')
      ).toEqual(['sweeps/a…', 'sweeps/b…']);
    });

    it('never cuts a word or separates a value from its name', () => {
      expect(
        shorten('experiment__learning_rate', 'experiment__learning_rule')
      ).toEqual(['…rate', '…rule']);
      expect(
        shorten('experiment__algo__seed_1', 'experiment__algo__seed_12')
      ).toEqual(['…seed_1', '…seed_12']);
    });

    it('keeps short names, and a single one, as they are', () => {
      expect(shorten('run_a', 'run_b')).toEqual(['run_a', 'run_b']);
      expect(shorten('experiment__ppo')).toEqual(['experiment__ppo']);
      expect(shorten()).toEqual([]);
    });

    it('keeps the time of runs that only differ in it', () => {
      expect(
        shorten(
          'ppo__1__1700000000',
          'ppo__1__1700009999',
          'sac__1__1700000001'
        )
      ).toEqual(['ppo__1__1700000000', 'ppo__1__1700009999', 'sac__1']);
    });

    it('maps different names to different names', () => {
      const names = [
        'experiment__ppo',
        'experiment__ppo__large',
        'experiment__ppo__large__1700000000',
        'experiment__',
        'experiment___ppo',
        'large',
        'x_1700000000_1700000009',
        'x_1700000000',
        'x_1700000001',
      ];
      for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j <= names.length; j++) {
          const result = shorten(...names.slice(i, j));
          expect(new Set(result).size).toBe(j - i);
          expect(result).not.toContain('');
          expect(result).not.toContain('…');
        }
      }
    });
  });
});
