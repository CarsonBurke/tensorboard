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

import {OverlayModule} from '@angular/cdk/overlay';
import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  NO_ERRORS_SCHEMA,
  Output,
  ViewChild,
} from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {ChartSyncService} from './chart_sync_service';
import {ChartImpl} from './lib/chart';
import {
  Chart,
  DataSeries,
  DataSeriesMetadataMap,
  Extent,
  RendererType,
  ScaleType,
} from './lib/public_types';
import {buildMetadata, buildSeries} from './lib/testing';
import {LineChartComponent} from './line_chart_component';
import {ResizeDetectorModule} from '../resize_detector_module';

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false,
  selector: 'line-chart-grid-view',
  template: ``,
})
class FakeGridComponent {
  @Input()
  viewExtent!: Extent;

  @Input()
  domDim!: {width: number; height: number};
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false,
  selector: 'testable-comp',
  template: `
    <line-chart
      #chart
      [disableUpdate]="disableUpdate"
      [lineOnly]="lineOnly"
      [preferredRendererType]="preferredRendererType"
      [seriesData]="seriesData"
      [seriesMetadataMap]="seriesMetadataMap"
      [yScaleType]="yScaleType"
      [fixedViewBox]="fixedViewBox"
      [useDarkMode]="useDarkMode"
      [userViewBox]="userViewBox"
      [enableChartSync]="enableChartSync"
      (viewBoxChanged)="viewBoxChanged.emit($event)"
    ></line-chart>
  `,
  styles: [
    `
      line-chart {
        height: 100px;
        position: fixed;
        width: 200px;
      }
    `,
  ],
})
class TestableComponent {
  @ViewChild(LineChartComponent)
  chart!: LineChartComponent;

  @Input()
  seriesData!: DataSeries[];

  @Input()
  seriesMetadataMap!: DataSeriesMetadataMap;

  @Input()
  yScaleType!: ScaleType;

  @Input()
  fixedViewBox?: Extent;

  @Input()
  disableUpdate?: boolean;

  @Input()
  useDarkMode: boolean = false;

  @Input()
  lineOnly: boolean = false;

  @Input()
  userViewBox: Extent | null = null;

  @Input()
  enableChartSync: boolean = false;

  @Output()
  viewBoxChanged = new EventEmitter();

  // WebGL one is harder to test.
  preferredRendererType = RendererType.SVG;

  triggerViewBoxChange(viewBox: Extent) {
    this.chart.onViewBoxChanged({dataExtent: viewBox});
    // Workaround to re-render the line chart.
    this.userViewBox = viewBox;
  }
}

describe('line_chart_v2/line_chart test', () => {
  let resizeSpy: jasmine.Spy;
  let disposeSpy: jasmine.Spy;
  let setXScaleTypeSpy: jasmine.Spy;
  let setYScaleTypeSpy: jasmine.Spy;
  let updateMetadataSpy: jasmine.Spy;
  let updateDataSpy: jasmine.Spy;
  let updateViewBoxSpy: jasmine.Spy;
  let updateUserViewBoxSpy: jasmine.Spy;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [TestableComponent, LineChartComponent, FakeGridComponent],
      imports: [CommonModule, OverlayModule],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    resizeSpy = spyOn(ChartImpl.prototype, 'resize');
    disposeSpy = spyOn(ChartImpl.prototype, 'dispose');
    setXScaleTypeSpy = spyOn(ChartImpl.prototype, 'setXScaleType');
    setYScaleTypeSpy = spyOn(ChartImpl.prototype, 'setYScaleType');
    updateMetadataSpy = spyOn(ChartImpl.prototype, 'setMetadata');
    updateDataSpy = spyOn(ChartImpl.prototype, 'setData');
    updateViewBoxSpy = spyOn(ChartImpl.prototype, 'setViewBox');
  });

  function createComponent(input: {
    seriesData: DataSeries[];
    seriesMetadataMap: DataSeriesMetadataMap;
    yScaleType: ScaleType;
    fixedViewBox?: Extent;
    disableUpdate?: boolean;
  }): ComponentFixture<TestableComponent> {
    const fixture = TestBed.createComponent(TestableComponent);
    fixture.componentInstance.seriesData = input.seriesData;
    fixture.componentInstance.seriesMetadataMap = input.seriesMetadataMap;
    fixture.componentInstance.yScaleType = input.yScaleType;

    if (input.fixedViewBox) {
      fixture.componentInstance.fixedViewBox = input.fixedViewBox;
    }

    if (input.disableUpdate !== undefined) {
      fixture.componentInstance.disableUpdate = input.disableUpdate;
    }

    return fixture;
  }

  it('sets axis, data, metadata, viewBox, and resize when created', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
    });
    fixture.detectChanges();

    expect(disposeSpy).toHaveBeenCalledTimes(0);
    // line chart DOM dimensions are measured as the component is created.
    expect(resizeSpy).toHaveBeenCalledTimes(1);

    expect(setXScaleTypeSpy).toHaveBeenCalledTimes(1);
    expect(setXScaleTypeSpy).toHaveBeenCalledWith(ScaleType.LINEAR);

    expect(setYScaleTypeSpy).toHaveBeenCalledTimes(1);
    expect(setYScaleTypeSpy).toHaveBeenCalledWith(ScaleType.LINEAR);

    expect(updateMetadataSpy).toHaveBeenCalledTimes(1);
    expect(updateMetadataSpy).toHaveBeenCalledWith({
      foo: buildMetadata({id: 'foo', visible: true}),
    });

    expect(updateDataSpy).toHaveBeenCalledTimes(1);
    expect(updateDataSpy).toHaveBeenCalledWith([
      buildSeries({
        id: 'foo',
        points: [
          {x: 0, y: 0},
          {x: 1, y: -1},
          {x: 2, y: 1},
        ],
      }),
    ]);

    expect(updateViewBoxSpy).toHaveBeenCalledTimes(1);
    expect(updateViewBoxSpy).toHaveBeenCalledWith({
      x: [-0.2, 2.2],
      y: [-1.2, 1.2],
    });
  });

  it('uses the fixedViewBox when configured', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
      fixedViewBox: {
        x: [-100, 100],
        y: [0, 1],
      },
    });
    fixture.detectChanges();

    expect(updateViewBoxSpy).toHaveBeenCalledTimes(1);
    expect(updateViewBoxSpy).toHaveBeenCalledWith({
      x: [-100, 100],
      y: [0, 1],
    });
  });

  it('keeps the fixedViewBox even when data changes', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
      fixedViewBox: {
        x: [-100, 100],
        y: [0, 1],
      },
    });
    fixture.detectChanges();

    fixture.componentInstance.seriesData = [
      buildSeries({
        id: 'foo',
        points: [
          {x: 0, y: 0},
          {x: 2, y: 1},
          {x: 3, y: 100},
        ],
      }),
    ];
    fixture.detectChanges();

    expect(fixture.componentInstance.chart.viewBox).toEqual({
      x: [-100, 100],
      y: [0, 1],
    });
  });

  it('allows viewBox to be overridden with fixedViewBox set', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
      fixedViewBox: {
        x: [-100, 100],
        y: [0, 1],
      },
    });
    fixture.detectChanges();

    fixture.componentInstance.triggerViewBoxChange({
      x: [-5, 5],
      y: [0, 10],
    });
    fixture.detectChanges();

    expect(fixture.componentInstance.chart.viewBox).toEqual({
      x: [-5, 5],
      y: [0, 10],
    });
  });

  it('updates only scaleType when updating scaleType', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
    });
    fixture.detectChanges();

    fixture.componentInstance.yScaleType = ScaleType.LOG10;
    fixture.detectChanges();

    expect(setXScaleTypeSpy).toHaveBeenCalledTimes(2);
    expect(setYScaleTypeSpy).toHaveBeenCalledTimes(2);
    // `niceDomain` logic can change depending on the scale change.
    expect(updateViewBoxSpy).toHaveBeenCalledTimes(2);

    expect(disposeSpy).toHaveBeenCalledTimes(0);
    expect(resizeSpy).toHaveBeenCalledTimes(1);
    expect(updateMetadataSpy).toHaveBeenCalledTimes(1);
    expect(updateDataSpy).toHaveBeenCalledTimes(1);
  });

  it('resets viewBox to default when scaleType changes', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
    });
    fixture.detectChanges();
    expect(updateViewBoxSpy).toHaveBeenCalledTimes(1);
    expect(updateViewBoxSpy.calls.argsFor(0)).toEqual([
      {x: [-0.2, 2.2], y: [-1.2, 1.2]},
    ]);

    fixture.componentInstance.triggerViewBoxChange({
      x: [-5, 5],
      y: [0, 10],
    });
    fixture.detectChanges();
    expect(updateViewBoxSpy).toHaveBeenCalledTimes(2);

    fixture.componentInstance.yScaleType = ScaleType.TIME;
    fixture.detectChanges();

    expect(updateViewBoxSpy).toHaveBeenCalledTimes(3);
    expect(updateViewBoxSpy.calls.argsFor(2)).toEqual([
      {x: [-0.2, 2.2], y: [-1, 1]},
    ]);

    // and viewBox updates when the data changes to fit the data.
    fixture.componentInstance.seriesData = [
      buildSeries({
        id: 'foo',
        points: [
          {x: 0, y: 0},
          {x: 1, y: -2},
          {x: 2, y: 1},
          {x: 3, y: 0},
          {x: 4, y: 2},
        ],
      }),
    ];
    fixture.detectChanges();
    expect(updateViewBoxSpy).toHaveBeenCalledTimes(4);
    expect(updateViewBoxSpy.calls.argsFor(3)).toEqual([
      {x: [-0.5, 4.5], y: [-2, 2]},
    ]);
  });

  it('emits viewBoxChanged event when viewbox is changed or reset', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
    });
    spyOn(fixture.componentInstance.viewBoxChanged, 'emit');
    fixture.detectChanges();
    expect(updateViewBoxSpy).toHaveBeenCalledOnceWith({
      x: [-0.2, 2.2],
      y: [-1.2, 1.2],
    });

    fixture.componentInstance.triggerViewBoxChange({
      x: [-5, 5],
      y: [0, 10],
    });

    expect(fixture.componentInstance.viewBoxChanged.emit).toHaveBeenCalledTimes(
      1
    );
    fixture.componentInstance.chart.viewBoxReset();
    expect(fixture.componentInstance.viewBoxChanged.emit).toHaveBeenCalledTimes(
      2
    );
  });

  it('emits viewBoxChanged event with null when viewbox is reset', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
    });
    fixture.detectChanges();
    const viewBoxChangedSpy = spyOn(
      fixture.componentInstance.viewBoxChanged,
      'emit'
    );

    fixture.componentInstance.chart.viewBoxReset();

    expect(viewBoxChangedSpy).toHaveBeenCalledWith(null);
  });

  it('sets correct domDim and viewBox on initial render', () => {
    const fixture = createComponent({
      seriesData: [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ],
      seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
      yScaleType: ScaleType.LINEAR,
    });
    fixture.detectChanges();

    const grid = fixture.debugElement.query(By.directive(FakeGridComponent));
    // In testable-comp, we hard coded dimension of 200x150. Since we use about
    // 50px and 30px for y-axis and x-axis, respectively, we have 150x70 here.
    expect(grid.componentInstance.domDim).toEqual({
      width: 150,
      height: 70,
    });
    expect(grid.componentInstance.viewExtent).toEqual({
      x: [-0.2, 2.2],
      y: [-1.2, 1.2],
    });
  });

  describe('data change', () => {
    it('updates data and viewBox when data changes', () => {
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();

      fixture.componentInstance.seriesData = [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
            {x: 3, y: 0},
            {x: 4, y: 2},
          ],
        }),
      ];
      fixture.detectChanges();

      expect(disposeSpy).toHaveBeenCalledTimes(0);
      expect(setXScaleTypeSpy).toHaveBeenCalledTimes(1);
      expect(setYScaleTypeSpy).toHaveBeenCalledTimes(1);
      expect(resizeSpy).toHaveBeenCalledTimes(1);
      expect(updateMetadataSpy).toHaveBeenCalledTimes(1);

      expect(updateDataSpy).toHaveBeenCalledTimes(2);
      // when data changes, we want to recompute the domain and fit it.
      expect(updateViewBoxSpy).toHaveBeenCalledTimes(2);
    });

    it('updates viewBox when metadata map updates', () => {
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();
      expect(updateViewBoxSpy).toHaveBeenCalledTimes(1);

      fixture.componentInstance.seriesMetadataMap = {};
      fixture.detectChanges();

      expect(updateViewBoxSpy).toHaveBeenCalledTimes(2);
    });

    it('does not change the viewBox when it was modified manually', () => {
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });

      fixture.detectChanges();

      fixture.componentInstance.triggerViewBoxChange({
        x: [-5, 5],
        y: [0, 10],
      });
      fixture.detectChanges();

      expect(updateViewBoxSpy).toHaveBeenCalledTimes(2);

      fixture.componentInstance.seriesData = [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
            {x: 3, y: 0},
            {x: 4, y: 2},
          ],
        }),
      ];
      fixture.detectChanges();

      expect(updateViewBoxSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('sets [0, 1] viewBox when seriesData is empty', () => {
    const fixture = createComponent({
      seriesData: [],
      seriesMetadataMap: {},
      yScaleType: ScaleType.LINEAR,
    });
    fixture.detectChanges();

    expect(updateViewBoxSpy).toHaveBeenCalledTimes(1);
    expect(updateViewBoxSpy).toHaveBeenCalledWith({
      x: [-0.1, 1.1],
      y: [-0.1, 1.1],
    });
  });

  describe('disableUpdate=true', () => {
    it('disables any update', () => {
      const fixture = createComponent({
        disableUpdate: true,
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();
      expect(updateViewBoxSpy).toHaveBeenCalledTimes(0);

      fixture.componentInstance.seriesMetadataMap = {};
      fixture.detectChanges();

      expect(updateViewBoxSpy).toHaveBeenCalledTimes(0);
    });

    it('sets update when disableUpdate changes to false', () => {
      const fixture = createComponent({
        disableUpdate: true,
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();
      expect(updateViewBoxSpy).toHaveBeenCalledTimes(0);
      expect(updateMetadataSpy).toHaveBeenCalledTimes(0);
      expect(updateDataSpy).toHaveBeenCalledTimes(0);

      fixture.componentInstance.disableUpdate = false;
      fixture.detectChanges();

      expect(updateViewBoxSpy).toHaveBeenCalledTimes(1);
      expect(updateMetadataSpy).toHaveBeenCalledTimes(1);
      expect(updateDataSpy).toHaveBeenCalledTimes(1);
    });

    it('queues up viewBox changes and updates default viewBox when update is enabled', () => {
      const fixture = createComponent({
        disableUpdate: false,
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();
      expect(updateViewBoxSpy).toHaveBeenCalledTimes(1);
      expect(updateViewBoxSpy.calls.argsFor(0)).toEqual([
        {
          x: [-0.2, 2.2],
          y: [-1.2, 1.2],
        },
      ]);

      fixture.componentInstance.disableUpdate = true;
      fixture.detectChanges();

      fixture.componentInstance.seriesData = [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
            {x: 3, y: 1},
          ],
        }),
      ];
      fixture.detectChanges();

      fixture.componentInstance.seriesMetadataMap = {
        foo: buildMetadata({id: 'foo', visible: false}),
      };
      fixture.detectChanges();

      fixture.componentInstance.disableUpdate = false;
      fixture.detectChanges();

      expect(updateViewBoxSpy).toHaveBeenCalledTimes(2);
      // No runs are current visible so we set the default view extent.
      expect(updateViewBoxSpy.calls.argsFor(1)).toEqual([
        {
          x: [-0.1, 1.1],
          y: [-0.1, 1.1],
        },
      ]);
    });
  });

  describe('dark mode support', () => {
    it('sets class dark-mode', () => {
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.useDarkMode = false;
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.dark-mode'))).toBeFalsy();

      fixture.componentInstance.useDarkMode = true;
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.dark-mode'))).toBeTruthy();
    });
  });

  describe('onContextLost renderer callback', () => {
    function expectChartUpdateSpiesToHaveBeenCalledTimes(times: number) {
      expect(setXScaleTypeSpy).toHaveBeenCalledTimes(times);
      expect(setYScaleTypeSpy).toHaveBeenCalledTimes(times);
      expect(updateMetadataSpy).toHaveBeenCalledTimes(times);
      expect(updateDataSpy).toHaveBeenCalledTimes(times);
      expect(updateViewBoxSpy).toHaveBeenCalledTimes(times);
    }

    function didChartRendererRecover(
      fixture: ComponentFixture<TestableComponent>,
      chartBefore: Chart | null
    ): boolean {
      const chartAfter = fixture.componentInstance.chart.getLineChartForTest();
      return chartBefore !== chartAfter && !!chartAfter;
    }

    it('does not recover the renderer by default', () => {
      const fixture = createComponent({
        seriesData: [buildSeries({id: 'foo'})],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();
      const chartBefore = fixture.componentInstance.chart.getLineChartForTest();

      expectChartUpdateSpiesToHaveBeenCalledTimes(1); // Initial render.

      fixture.componentInstance.chart.triggerContextLostForTest();
      fixture.detectChanges();

      expect(didChartRendererRecover(fixture, chartBefore)).toBe(false);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expectChartUpdateSpiesToHaveBeenCalledTimes(1);
    });

    it('does not recover the renderer when disabling updates', () => {
      const fixture = createComponent({
        seriesData: [buildSeries({id: 'foo'})],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.disableUpdate = false;
      fixture.detectChanges();
      const chartBefore = fixture.componentInstance.chart.getLineChartForTest();

      expectChartUpdateSpiesToHaveBeenCalledTimes(1); // Initial render.

      fixture.componentInstance.chart.triggerContextLostForTest();
      fixture.detectChanges();

      fixture.componentInstance.disableUpdate = true;
      fixture.detectChanges();

      expect(didChartRendererRecover(fixture, chartBefore)).toBe(false);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expectChartUpdateSpiesToHaveBeenCalledTimes(1);
    });

    it('recovers the renderer when enabling updates', () => {
      const fixture = createComponent({
        seriesData: [buildSeries({id: 'foo'})],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.disableUpdate = true;
      fixture.detectChanges();
      const chartBefore = fixture.componentInstance.chart.getLineChartForTest();

      expectChartUpdateSpiesToHaveBeenCalledTimes(0); // No initial render.

      fixture.componentInstance.chart.triggerContextLostForTest();
      fixture.detectChanges();

      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expectChartUpdateSpiesToHaveBeenCalledTimes(0);

      // Updates now enabled.
      fixture.componentInstance.disableUpdate = false;
      fixture.detectChanges();

      expect(didChartRendererRecover(fixture, chartBefore)).toBe(true);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expectChartUpdateSpiesToHaveBeenCalledTimes(1);
    });

    it('recovers the renderer when updating the chart', () => {
      const fixture = createComponent({
        seriesData: [buildSeries({id: 'foo'})],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();
      const chartBefore = fixture.componentInstance.chart.getLineChartForTest();

      expectChartUpdateSpiesToHaveBeenCalledTimes(1); // Initial render.

      fixture.componentInstance.chart.triggerContextLostForTest();
      fixture.detectChanges();

      expect(didChartRendererRecover(fixture, chartBefore)).toBe(false);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expectChartUpdateSpiesToHaveBeenCalledTimes(1);

      fixture.componentInstance.yScaleType = ScaleType.LOG10;
      fixture.detectChanges();

      expect(didChartRendererRecover(fixture, chartBefore)).toBe(true);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expectChartUpdateSpiesToHaveBeenCalledTimes(2);
    });

    it('does not recover more than once if not necessary', () => {
      const fixture = createComponent({
        seriesData: [buildSeries({id: 'foo'})],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.disableUpdate = true;
      fixture.detectChanges();
      const chartBefore = fixture.componentInstance.chart.getLineChartForTest();

      expectChartUpdateSpiesToHaveBeenCalledTimes(0); // No initial render.

      fixture.componentInstance.chart.triggerContextLostForTest();
      fixture.componentInstance.chart.triggerContextLostForTest();
      fixture.componentInstance.chart.triggerContextLostForTest();
      fixture.detectChanges();

      // Updates enabled the first time.
      fixture.componentInstance.disableUpdate = false;
      fixture.detectChanges();

      expect(didChartRendererRecover(fixture, chartBefore)).toBe(true);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expectChartUpdateSpiesToHaveBeenCalledTimes(1);

      // Updates re-enabled more times.
      fixture.componentInstance.disableUpdate = true;
      fixture.detectChanges();
      fixture.componentInstance.disableUpdate = false;
      fixture.detectChanges();
      fixture.componentInstance.disableUpdate = true;
      fixture.detectChanges();
      fixture.componentInstance.disableUpdate = false;
      fixture.detectChanges();

      expect(didChartRendererRecover(fixture, chartBefore)).toBe(true);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expectChartUpdateSpiesToHaveBeenCalledTimes(1);
    });
  });

  describe('lineOnly', () => {
    it('shows complete lineChartComponent when lineOnly=false', () => {
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.lineOnly = false;
      fixture.detectChanges();

      expect(
        fixture.debugElement.query(By.css('line-chart-grid-view'))
      ).toBeTruthy();
      expect(
        fixture.debugElement.query(By.css('line-chart-interactive-view'))
      ).toBeTruthy();
      expect(
        fixture.debugElement.query(By.css('.y-axis line-chart-axis'))
      ).toBeTruthy();
      expect(
        fixture.debugElement.query(By.css('.x-axis line-chart-axis'))
      ).toBeTruthy();
    });

    it('shows only line chart when lineOnly=true', () => {
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [
              {x: 0, y: 0},
              {x: 1, y: -1},
              {x: 2, y: 1},
            ],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.lineOnly = true;
      fixture.detectChanges();

      expect(
        fixture.debugElement.query(By.css('line-chart-grid-view'))
      ).toBeNull();
      expect(
        fixture.debugElement.query(By.css('line-chart-interactive-view'))
      ).toBeNull();
      expect(
        fixture.debugElement.query(By.css('.y-axis line-chart-axis'))
      ).toBeNull();
      expect(
        fixture.debugElement.query(By.css('.x-axis line-chart-axis'))
      ).toBeNull();
    });
  });

  describe('userViewBox', () => {
    it('updates viewBox', () => {
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.userViewBox = {
        x: [0, 1],
        y: [0, 0.5],
      };
      fixture.detectChanges();

      expect(fixture.componentInstance.chart.viewBox).toEqual({
        x: [0, 1],
        y: [0, 0.5],
      });
    });

    it('emits getIsViewBoxOverridden', () => {
      const onViewBoxOverridden = jasmine.createSpy();
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();

      fixture.componentInstance.chart
        .getIsViewBoxOverridden()
        .subscribe(onViewBoxOverridden);
      expect(onViewBoxOverridden).toHaveBeenCalledOnceWith(false);

      fixture.componentInstance.userViewBox = {
        x: [0, 1],
        y: [0, 0.5],
      };
      fixture.detectChanges();
      expect(onViewBoxOverridden.calls.allArgs()).toEqual([[false], [true]]);
    });

    it('does not change viewBox when data loaded afterward', () => {
      const fixture = createComponent({
        seriesData: [],
        seriesMetadataMap: {},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();

      fixture.componentInstance.userViewBox = {
        x: [0, 1],
        y: [0, 0.5],
      };
      fixture.detectChanges();

      fixture.componentInstance.seriesData = [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ];
      fixture.detectChanges();

      expect(fixture.componentInstance.chart.viewBox).toEqual({
        x: [0, 1],
        y: [0, 0.5],
      });
    });

    it('updates viewBox with data extent when userView is null', () => {
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'foo',
            points: [],
          }),
        ],
        seriesMetadataMap: {foo: buildMetadata({id: 'foo', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();

      fixture.componentInstance.userViewBox = null;
      fixture.detectChanges();

      fixture.componentInstance.seriesData = [
        buildSeries({
          id: 'foo',
          points: [
            {x: 0, y: 0},
            {x: 1, y: -1},
            {x: 2, y: 1},
          ],
        }),
      ];
      fixture.detectChanges();

      expect(fixture.componentInstance.chart.viewBox).toEqual({
        x: [-0.2, 2.2],
        y: [-1.2, 1.2],
      });
    });
  });

  describe('chart sync', () => {
    beforeEach(() => {
      window.localStorage.removeItem('tb_sync_zoom_enabled');
    });

    afterEach(() => {
      window.localStorage.removeItem('tb_sync_zoom_enabled');
    });

    it('refits a late-mounted card with stale zoom as data arrives', () => {
      const sync = TestBed.inject(ChartSyncService);
      sync.restoreWindow([2, 6]);
      const fixture = createComponent({
        seriesData: [],
        seriesMetadataMap: {run1: buildMetadata({id: 'run1', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      const host = fixture.componentInstance;
      host.userViewBox = {x: [50, 90], y: [0, 1000]};
      host.enableChartSync = true;
      const emitted: Array<Extent | null> = [];
      host.viewBoxChanged.subscribe((e) => emitted.push(e));
      fixture.detectChanges();
      expect(emitted[0]!.x).toEqual([2, 6]);
      host.seriesData = [
        buildSeries({
          id: 'run1',
          points: [
            {x: 1, y: 1000},
            {x: 3, y: 10},
            {x: 5, y: 20},
          ],
        }),
      ];
      fixture.detectChanges();
      expect(emitted[1]!.x).toEqual([2, 6]);
      expect(emitted[1]!.y[1]).toBeLessThan(100);
      host.userViewBox = emitted[1];
      fixture.detectChanges();
      expect(host.chart.viewBox.x).toEqual([2, 6]);
      sync.triggerResetAllZooms();
      expect(emitted).toEqual([emitted[0], emitted[1], null]);
    });

    it('syncs peer X extent with auto-fitted Y on linear and log scales and handles empty windows', () => {
      const chartSync = TestBed.inject(ChartSyncService);
      chartSync.setSyncZoomEnabled(true);
      const fixture = createComponent({
        seriesData: [
          buildSeries({
            id: 'run1',
            points: [
              {x: 0, y: 1000},
              {x: 3, y: 10},
              {x: 5, y: 20},
              {x: 10, y: 5000},
            ],
          }),
        ],
        seriesMetadataMap: {
          run1: buildMetadata({id: 'run1', visible: true}),
        },
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.enableChartSync = true;
      const emitted: Array<Extent | null> = [];
      fixture.componentInstance.viewBoxChanged.subscribe((e) =>
        emitted.push(e)
      );
      fixture.detectChanges();

      const peer = Symbol('peer');
      chartSync.broadcastXExtent([2, 6], peer);
      expect(emitted.length).toBe(1);
      expect(emitted[0]!.x).toEqual([2, 6]);
      expect(emitted[0]!.y[0]).toBeLessThanOrEqual(10);
      expect(emitted[0]!.y[1]).toBeGreaterThanOrEqual(20);
      expect(emitted[0]!.y[1]).toBeLessThan(100);

      // Empty X window falls back to current viewBox.y.
      chartSync.broadcastXExtent([6, 8], peer);
      expect(emitted.length).toBe(2);
      expect(emitted[1]!.x).toEqual([6, 8]);
      expect(emitted[1]!.y).toEqual(fixture.componentInstance.chart.viewBox.y);

      // Invalid/degenerate X extents are ignored.
      chartSync.broadcastXExtent([5, 5], peer);
      chartSync.broadcastXExtent([NaN, 10], peer);
      expect(emitted.length).toBe(2);

      // Same-frame reset before userViewBox input round-trips still emits null.
      chartSync.broadcastXExtent(null, peer);
      expect(emitted.length).toBe(3);
      expect(emitted[2]).toBeNull();

      // Log Y scale ignores non-positive values when auto-fitting Y.
      fixture.componentInstance.yScaleType = ScaleType.LOG10;
      fixture.componentInstance.seriesData = [
        buildSeries({
          id: 'run1',
          points: [
            {x: 2, y: -5},
            {x: 3, y: 1},
            {x: 5, y: 100},
          ],
        }),
      ];
      fixture.detectChanges();
      chartSync.broadcastXExtent([1, 6], peer);
      expect(emitted.length).toBe(4);
      expect(emitted[3]!.y[0]).toBeGreaterThan(0);
      expect(emitted[3]!.y[1]).toBeGreaterThanOrEqual(100);
    });

    it('broadcasts X zoom only when X changes and ignores own broadcasts', () => {
      const chartSync = TestBed.inject(ChartSyncService);
      chartSync.setSyncZoomEnabled(true);
      const fixture = createComponent({
        seriesData: [buildSeries({id: 'run1'})],
        seriesMetadataMap: {run1: buildMetadata({id: 'run1', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.componentInstance.enableChartSync = true;
      fixture.detectChanges();

      const syncedEvents: Array<[number, number] | null> = [];
      const sub = chartSync.syncedXExtent$.subscribe((e) =>
        syncedEvents.push(e.x)
      );

      // Y-only axis change must not broadcast X extent.
      fixture.componentInstance.chart.onViewBoxChangedFromAxis([1, 2], 'y');
      expect(syncedEvents.length).toBe(0);

      // X axis change broadcasts X extent.
      fixture.componentInstance.chart.onViewBoxChangedFromAxis([2, 8], 'x');
      expect(syncedEvents).toEqual([[2, 8]]);

      // Reset broadcasts null.
      fixture.componentInstance.chart.viewBoxReset();
      expect(syncedEvents).toEqual([[2, 8], null]);
      sub.unsubscribe();
    });

    it('gates highlightedRunId forwarding on enableChartSync', () => {
      const chartSync = TestBed.inject(ChartSyncService);
      const fixture = createComponent({
        seriesData: [buildSeries({id: 'run1'})],
        seriesMetadataMap: {run1: buildMetadata({id: 'run1', visible: true})},
        yScaleType: ScaleType.LINEAR,
      });
      fixture.detectChanges();
      const chart = fixture.componentInstance.chart.getLineChartForTest()!;
      const highlightSpy = jasmine.createSpy('setHighlightedSeriesPredicate');
      chart.setHighlightedSeriesPredicate = highlightSpy;

      chartSync.setHighlightedRunId('run1');
      // enableChartSync is false -> null predicate.
      expect(highlightSpy).toHaveBeenCalledWith(null);

      highlightSpy.calls.reset();
      fixture.componentInstance.enableChartSync = true;
      fixture.detectChanges();
      expect(highlightSpy).toHaveBeenCalledTimes(1);
      const predicate = highlightSpy.calls.mostRecent().args[0] as (
        id: string
      ) => boolean;
      expect(predicate('run1')).toBeTrue();
      expect(predicate('run2')).toBeFalse();

      chartSync.setHighlightedRunId(null);
    });
  });
});

// Parent cards restore persisted heights after their child chart's view init,
// before ResizeObserver delivers its first notification.
describe('line chart initial layout', () => {
  it('uses a restored height on the first resize delivery', fakeAsync(() => {
    const callbacks = new Map<Element, () => void>();
    spyOn(window, 'ResizeObserver').and.callFake(function (
      callback: ResizeObserverCallback
    ) {
      const observer: ResizeObserver = {
        observe: (element) => {
          callbacks.set(element, () => callback([], observer));
        },
        unobserve: (element) => {
          callbacks.delete(element);
        },
        disconnect: () => {},
      };
      return observer;
    });
    TestBed.configureTestingModule({
      declarations: [TestableComponent, LineChartComponent, FakeGridComponent],
      imports: [CommonModule, OverlayModule, ResizeDetectorModule],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const resize = spyOn(ChartImpl.prototype, 'resize');
    const fixture = TestBed.createComponent(TestableComponent);
    fixture.componentInstance.seriesData = [];
    fixture.componentInstance.seriesMetadataMap = {};
    fixture.componentInstance.yScaleType = ScaleType.LINEAR;
    fixture.detectChanges();
    const chart = fixture.debugElement.query(By.directive(LineChartComponent));
    const series = chart.nativeElement.querySelector('.series-view');
    const grid = chart.query(By.directive(FakeGridComponent));
    expect(grid.componentInstance.domDim.height).toBe(70);

    chart.nativeElement.style.height = '600px';
    callbacks.get(series)!();
    tick(0);
    expect(grid.componentInstance.domDim.height).toBe(570);
    expect(resize).toHaveBeenCalledWith({width: 150, height: 570});

    chart.nativeElement.style.height = '300px';
    callbacks.get(series)!();
    tick(0);
    expect(grid.componentInstance.domDim.height).toBe(270);
    expect(resize).toHaveBeenCalledWith({width: 150, height: 270});
    fixture.destroy();
  }));
});
