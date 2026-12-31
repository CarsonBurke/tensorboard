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
import {PluginType} from './data_source';
import {
  areStepRangesEqual,
  compareTagNames,
  formatStepBound,
  groupCardIdWithMetdata,
  isStepRangeActive,
  isStepRangeOrdered,
  parseStepBound,
} from './utils';
import {CardIdWithMetadata} from './views/metrics_view_types';

function buildCardIdWithMetadata(
  override: Partial<CardIdWithMetadata>
): CardIdWithMetadata {
  return {
    cardId: 'foo',
    plugin: PluginType.SCALARS,
    tag: 'tag',
    runId: null,
    ...override,
  };
}

describe('metrics utils', () => {
  describe('groupCardIdWithMetdata', () => {
    it('groups card ids with metadata by tag prefix', () => {
      const cards = [
        buildCardIdWithMetadata({cardId: 'foo', tag: 'a/b/c'}),
        buildCardIdWithMetadata({cardId: 'bar', tag: 'a/b/c/d'}),
        buildCardIdWithMetadata({cardId: 'baz', tag: 'b'}),
        buildCardIdWithMetadata({cardId: 'qaz', tag: 'c/c/d'}),
      ];

      const groups = groupCardIdWithMetdata(cards);

      expect(groups).toEqual([
        {
          groupName: 'a',
          items: [
            buildCardIdWithMetadata({cardId: 'foo', tag: 'a/b/c'}),
            buildCardIdWithMetadata({cardId: 'bar', tag: 'a/b/c/d'}),
          ],
        },
        {
          groupName: 'b',
          items: [buildCardIdWithMetadata({cardId: 'baz', tag: 'b'})],
        },
        {
          groupName: 'c',
          items: [buildCardIdWithMetadata({cardId: 'qaz', tag: 'c/c/d'})],
        },
      ]);
    });

    it('sorts the groups by tag name', () => {
      const cards = [
        buildCardIdWithMetadata({cardId: 'baz', tag: 'b'}),
        buildCardIdWithMetadata({cardId: 'bar', tag: 'a/b/c/d'}),
        buildCardIdWithMetadata({cardId: 'foo', tag: 'a/b/c'}),
        buildCardIdWithMetadata({cardId: 'qaz', tag: 'c/c/d'}),
      ];

      const groups = groupCardIdWithMetdata(cards);

      expect(groups).toEqual([
        {
          groupName: 'a',
          items: [
            buildCardIdWithMetadata({cardId: 'foo', tag: 'a/b/c'}),
            buildCardIdWithMetadata({cardId: 'bar', tag: 'a/b/c/d'}),
          ],
        },
        {
          groupName: 'b',
          items: [buildCardIdWithMetadata({cardId: 'baz', tag: 'b'})],
        },
        {
          groupName: 'c',
          items: [buildCardIdWithMetadata({cardId: 'qaz', tag: 'c/c/d'})],
        },
      ]);
    });

    it('handles weird tag names', () => {
      // Traditional TensorBoard handles it like below which is less than ideal.
      // TODO(stephanwlee, psybuzz): find the better UX for this.
      const cards = [
        buildCardIdWithMetadata({cardId: 'baz', tag: '/'}),
        buildCardIdWithMetadata({cardId: 'foo', tag: '/a/'}),
      ];

      const groups = groupCardIdWithMetdata(cards);

      expect(groups).toEqual([
        {
          groupName: '',
          items: [
            buildCardIdWithMetadata({cardId: 'baz', tag: '/'}),
            buildCardIdWithMetadata({cardId: 'foo', tag: '/a/'}),
          ],
        },
      ]);
    });
  });

  describe('#compareTagNames', () => {
    function sortTagNames(tags: string[]): string[] {
      return tags.sort(compareTagNames);
    }

    it('sorts asciibetical when no number or separators are present', () => {
      expect(sortTagNames(['a', 'b'])).toEqual(['a', 'b']);
      expect(sortTagNames(['a', 'B'])).toEqual(['B', 'a']);
    });

    it('sorts integer portions', () => {
      expect(sortTagNames(['03', '1'])).toEqual(['1', '03']);
      expect(sortTagNames(['a03', 'a1'])).toEqual(['a1', 'a03']);
      expect(sortTagNames(['a03', 'b1'])).toEqual(['a03', 'b1']);
      expect(sortTagNames(['x0a03', 'x0a1'])).toEqual(['x0a1', 'x0a03']);
      expect(sortTagNames(['a/b/03', 'a/b/1'])).toEqual(['a/b/1', 'a/b/03']);
    });

    it('sorts fixed point numbers', () => {
      expect(sortTagNames(['a0.1', 'a0.01'])).toEqual(['a0.01', 'a0.1']);
    });

    it('sorts engineering notation', () => {
      expect(sortTagNames(['a1e9', 'a9e8'])).toEqual(['a9e8', 'a1e9']);
      expect(sortTagNames(['a1e+9', 'a9e+8'])).toEqual(['a9e+8', 'a1e+9']);
      expect(sortTagNames(['a1e+5', 'a9e-6'])).toEqual(['a9e-6', 'a1e+5']);
      expect(sortTagNames(['a1.0e9', 'a9.0e8'])).toEqual(['a9.0e8', 'a1.0e9']);
      expect(sortTagNames(['a1.0e+9', 'a9.0e+8'])).toEqual([
        'a9.0e+8',
        'a1.0e+9',
      ]);
    });

    it('sorts fragments componentized by slash', () => {
      expect(sortTagNames(['a+/a', 'a/a', 'ab/c', 'ab/a'])).toEqual([
        'a/a',
        'a+/a',
        'ab/a',
        'ab/c',
      ]);
    });

    it('sorts fragments componentized by number boundaries', () => {
      expect(sortTagNames(['a+0a', 'a0a', 'ab0a'])).toEqual([
        'a0a',
        'a+0a',
        'ab0a',
      ]);
    });

    it('sorts to make empty string comes the first', () => {
      expect(sortTagNames(['a', '//', '/', ''])).toEqual(['', '/', '//', 'a']);
    });

    it('matches the data server collation fixture', () => {
      // Shared with TAG_ORDER_FIXTURE in tensorboard/data/server/storage.rs.
      const expected = [
        '',
        '/',
        '0..2',
        '0..03',
        'B',
        'a',
        'a/a',
        'a01',
        'a1',
        'a1.5',
        'a1.e5',
        'a+/a',
        'b',
        'g9',
        'g1E+1',
        'layer/w',
        'layer1',
        'lr1e-4',
        'lr1e-3',
        'model/conv/kernel',
        'model/conv1/kernel',
        'res1encoder',
        'res2',
        'res1e5',
        'x\u{10000}',
        'x\u{e000}',
      ];
      expect(sortTagNames([...expected].reverse())).toEqual(expected);
    });

    it('is a total order where slashes meet digits', () => {
      const tags = ['a/1', 'a1', 'a/', 'a1/', 'a/a', 'a1e', 'a1e5', 'a'];
      for (const x of tags) {
        for (const y of tags) {
          expect(Math.sign(compareTagNames(x, y))).toBe(
            -Math.sign(compareTagNames(y, x))
          );
          for (const z of tags) {
            if (compareTagNames(x, y) < 0 && compareTagNames(y, z) < 0) {
              expect(compareTagNames(x, z)).toBeLessThan(0);
            }
          }
        }
      }
    });

    it('parses decimal correctly', () => {
      expect(sortTagNames(['0.2', '0.03'])).toEqual(['0.03', '0.2']);
      expect(sortTagNames(['0..2', '0..03'])).toEqual(['0..2', '0..03']);
      expect(sortTagNames(['.2', '.03'])).toEqual(['.2', '.03']);
    });
  });

  describe('step range utils', () => {
    it('parses empty and "all" as null', () => {
      expect(parseStepBound('')).toBeNull();
      expect(parseStepBound('   ')).toBeNull();
      expect(parseStepBound('all')).toBeNull();
      expect(parseStepBound('ALL')).toBeNull();
    });

    it('parses integers, commas, scientific notation, and SI suffixes', () => {
      expect(parseStepBound('0')).toEqual({type: 'value', value: 0});
      expect(parseStepBound('1,500')).toEqual({type: 'value', value: 1500});
      expect(parseStepBound('1e5')).toEqual({type: 'value', value: 100000});
      expect(parseStepBound('10k')).toEqual({type: 'value', value: 10000});
      expect(parseStepBound('1.5M')).toEqual({type: 'value', value: 1500000});
      expect(parseStepBound('2b')).toEqual({type: 'value', value: 2e9});
    });

    it('parses percentages in [0, 100]', () => {
      expect(parseStepBound('0%')).toEqual({type: 'percent', value: 0});
      expect(parseStepBound('10%')).toEqual({type: 'percent', value: 10});
      expect(parseStepBound('12.5%')).toEqual({type: 'percent', value: 12.5});
      expect(parseStepBound('100%')).toEqual({type: 'percent', value: 100});
    });

    it('parses negative values as tail windows (last N steps)', () => {
      expect(parseStepBound('-50k')).toEqual({type: 'tail', value: 50000});
      expect(parseStepBound('-1.5m')).toEqual({type: 'tail', value: 1500000});
      expect(parseStepBound('-0')).toEqual({type: 'value', value: 0});
      expect(formatStepBound({type: 'tail', value: 50000})).toBe('-50k');
      expect(
        parseStepBound(formatStepBound({type: 'tail', value: 50000}))
      ).toEqual({type: 'tail', value: 50000});
      expect(
        isStepRangeOrdered({
          min: {type: 'tail', value: 50000},
          max: {type: 'tail', value: 10000},
        })
      ).toBeTrue();
      expect(
        isStepRangeOrdered({
          min: {type: 'tail', value: 10000},
          max: {type: 'tail', value: 50000},
        })
      ).toBeFalse();
    });

    it('rejects invalid inputs', () => {
      expect(parseStepBound('abc')).toBe('invalid');
      expect(parseStepBound('k')).toBe('invalid');
      expect(parseStepBound('%')).toBe('invalid');
      expect(parseStepBound('-5%')).toBe('invalid');
      expect(parseStepBound('101%')).toBe('invalid');
      expect(parseStepBound('Infinity')).toBe('invalid');
    });

    it('formats bounds concisely and round-trips through parseStepBound', () => {
      expect(formatStepBound(null)).toBe('');
      expect(formatStepBound({type: 'percent', value: 10})).toBe('10%');
      expect(formatStepBound({type: 'value', value: 10000})).toBe('10k');
      expect(formatStepBound({type: 'value', value: 1500000})).toBe('1.5m');
      expect(formatStepBound({type: 'value', value: 2000000000})).toBe('2b');
      expect(formatStepBound({type: 'value', value: 1234})).toBe('1234');

      const samples = [
        null,
        {type: 'percent' as const, value: 10},
        {type: 'value' as const, value: 0},
        {type: 'value' as const, value: 1234},
        {type: 'value' as const, value: 10000},
        {type: 'value' as const, value: 1500000},
      ];
      for (const bound of samples) {
        expect(parseStepBound(formatStepBound(bound))).toEqual(bound);
      }
    });

    it('checks activity, ordering, and equality', () => {
      expect(isStepRangeActive({min: null, max: null})).toBeFalse();
      expect(
        isStepRangeActive({min: {type: 'value', value: 100}, max: null})
      ).toBeTrue();
      expect(
        isStepRangeOrdered({
          min: {type: 'value', value: 100},
          max: {type: 'value', value: 200},
        })
      ).toBeTrue();
      expect(
        isStepRangeOrdered({
          min: {type: 'value', value: 200},
          max: {type: 'value', value: 200},
        })
      ).toBeFalse();
      expect(
        isStepRangeOrdered({
          min: {type: 'percent', value: 50},
          max: {type: 'percent', value: 20},
        })
      ).toBeFalse();
      expect(
        isStepRangeOrdered({
          min: {type: 'percent', value: 10},
          max: {type: 'value', value: 5000},
        })
      ).toBeTrue();
      expect(
        areStepRangesEqual(
          {min: {type: 'value', value: 10}, max: null},
          {min: {type: 'value', value: 10}, max: null}
        )
      ).toBeTrue();
    });
  });
});
