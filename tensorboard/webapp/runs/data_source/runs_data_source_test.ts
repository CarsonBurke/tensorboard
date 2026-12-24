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
import {fakeAsync, flush, TestBed} from '@angular/core/testing';
import {
  HttpTestingController,
  TBHttpClientTestingModule,
} from '../../webapp_data_source/tb_http_client_testing';
import {TBRunsDataSource} from './runs_data_source';
import {RunsDataSource} from './runs_data_source_types';

describe('TBRunsDataSource test', () => {
  let httpMock: HttpTestingController;
  let dataSource: RunsDataSource;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TBHttpClientTestingModule],
      providers: [{provide: RunsDataSource, useClass: TBRunsDataSource}],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    dataSource = TestBed.inject(RunsDataSource);
  });

  it('keeps large exact run selections in the POST body, not the request URL', () => {
    const names = Array.from(
      {length: 500},
      (_, index) => `train/${index}/${'long run name & '.repeat(12)}`
    );
    const result = jasmine.createSpy();
    dataSource.fetchRunsPage!('exp1', {
      query: '',
      offset: 50,
      limit: 25,
      sortBy: 'name',
      descending: false,
      names,
    }).subscribe(result);
    const request = httpMock.expectOne('/experiment/exp1/data/runs');
    expect(request.request.method).toBe('POST');
    expect(request.request.body.name).toEqual(names);
    const page = names.slice(50, 75);
    request.flush({
      runs: page.map((name) => ({name, start_time: 42})),
      total: 500,
    });
    expect(result).toHaveBeenCalledWith({
      runs: page.map((name) => ({id: `exp1/${name}`, name, startTime: 42})),
      total: 500,
    });
  });

  it('fetches the latest values of scalars with either method', () => {
    const page = {
      query: '',
      offset: 0,
      limit: 25,
      sortBy: 'metric' as const,
      metricTags: ['loss/total', 'acc'],
      sortMetricTag: 'acc',
      descending: false,
    };
    const response = {
      runs: [
        {name: 'a', start_time: 1, metrics: {acc: 0.5, 'loss/total': 2}},
        {name: 'b', start_time: 1, metrics: {acc: 'Infinity'}},
        {name: 'c', start_time: 1, metrics: {}},
      ],
      total: 3,
    };
    const result = jasmine.createSpy();
    dataSource.fetchRunsPage!('exp1', page).subscribe(result);
    const get = httpMock.expectOne(({url}) =>
      url.startsWith('/experiment/exp1/data/runs')
    );
    expect(get.request.method).toBe('GET');
    const {searchParams} = new URL(get.request.urlWithParams, 'http://tb');
    expect(searchParams.getAll('metric')).toEqual(['loss/total', 'acc']);
    expect(searchParams.get('sort_metric')).toBe('acc');
    get.flush(response);
    dataSource.fetchRunsPage!('exp1', {...page, names: ['a']}).subscribe();
    const post = httpMock.expectOne('/experiment/exp1/data/runs');
    expect(post.request.body).toEqual(
      jasmine.objectContaining({
        metric: ['loss/total', 'acc'],
        sort_metric: 'acc',
      })
    );
    post.flush(response);

    expect(result).toHaveBeenCalledOnceWith({
      runs: [
        {
          id: 'exp1/a',
          name: 'a',
          startTime: 1,
          latestValues: {acc: 0.5, 'loss/total': 2},
        },
        {
          id: 'exp1/b',
          name: 'b',
          startTime: 1,
          latestValues: {acc: Infinity},
        },
        {id: 'exp1/c', name: 'c', startTime: 1, latestValues: {}},
      ],
      total: 3,
    });
  });

  describe('fetchRuns', () => {
    it('fetches from "/experiment/${experimentId}/data/runs"', fakeAsync(() => {
      const results = jasmine.createSpy();
      dataSource.fetchRuns('exp1').subscribe(results);

      httpMock
        .expectOne('/experiment/exp1/data/runs?include_start_time=true')
        .flush([
          {name: 'foo', start_time: 10},
          {name: 'bar', start_time: 20},
          {name: 'baz', start_time: null},
        ]);
      // Flush the promise in the microtask.
      flush();

      expect(results).toHaveBeenCalledWith([
        {id: 'exp1/foo', name: 'foo', startTime: 10},
        {id: 'exp1/bar', name: 'bar', startTime: 20},
        {id: 'exp1/baz', name: 'baz', startTime: undefined},
      ]);
    }));

    it('supports legacy string run responses', fakeAsync(() => {
      const results = jasmine.createSpy();
      dataSource.fetchRuns('exp1').subscribe(results);

      httpMock
        .expectOne('/experiment/exp1/data/runs?include_start_time=true')
        .flush(['foo', 'bar']);
      // Flush the promise in the microtask.
      flush();

      expect(results).toHaveBeenCalledWith([
        {id: 'exp1/foo', name: 'foo', startTime: undefined},
        {id: 'exp1/bar', name: 'bar', startTime: undefined},
      ]);
    }));
  });
});
