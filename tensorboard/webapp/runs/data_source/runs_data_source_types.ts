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
import {Injectable} from '@angular/core';
import {Observable} from 'rxjs';
import * as backendTypes from './runs_backend_types';

import {DomainType} from '../../widgets/data_table/types';
export {DomainType} from '../../widgets/data_table/types';

export {
  BackendHparamsValueType as HparamsValueType,
  DatasetType,
  DiscreteHparamValue,
  DiscreteHparamValues,
} from './runs_backend_types';

export interface HparamValue {
  name: string;
  value: backendTypes.DiscreteHparamValue | number;
}

export interface MetricValue {
  tag: string;
  trainingStep: number;
  value: number;
}

export interface RunToHparamsAndMetrics {
  [runName: string]: {
    hparams: HparamValue[];
    metrics: MetricValue[];
  };
}

interface IntervalDomain {
  type: DomainType.INTERVAL;
  minValue: number;
  maxValue: number;
}

interface DiscreteDomain {
  type: DomainType.DISCRETE;
  values: backendTypes.DiscreteHparamValues;
}

export type Domain = IntervalDomain | DiscreteDomain;
export interface HparamSpec
  extends Omit<backendTypes.HparamSpec, 'domainInterval' | 'domainDiscrete'> {
  domain: Domain;
}

export interface Run {
  id: string;
  name: string;
  startTime: number | undefined;
  /** Latest values of the scalar tags that the request asked for, by tag. */
  latestValues?: Record<string, number>;
}

export interface RunPageRequest {
  query: string;
  queryPrefix?: string;
  offset: number;
  limit: number;
  sortBy: 'name' | 'start_time' | 'session_rank' | 'metric';
  /** Scalar tags whose latest values to include for every run. */
  metricTags?: string[];
  /** Scalar tag whose latest value to sort by, for `sortBy: 'metric'`. */
  sortMetricTag?: string;
  descending: boolean;
  names?: string[];
  sessionRanks?: Array<{prefix: string; rank: number}>;
  defaultRank?: number;
}

export interface RunPage {
  runs: Run[];
  total: number;
}

@Injectable({providedIn: 'root'})
export abstract class RunsDataSource {
  abstract fetchRuns(experimentId: string): Observable<Run[]>;
  fetchRunsPage?: (
    experimentId: string,
    request: RunPageRequest
  ) => Observable<RunPage>;
}
