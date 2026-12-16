/**
 * Type-level contract for the public API: series options, data shape and callback types are
 * inferred from `type`, and each chart keeps its own horizontal scale. Checked by `tsc`
 * (`bun run typecheck`), never executed. Each `@ts-expect-error` line must fail to compile: if
 * inference loosens, the directive itself becomes the error.
 */
import type { ISeriesApi, Time } from "lightweight-charts";

import { PriceChart, TimeChart, YieldCurveChart } from "../index";

let container!: HTMLDivElement;

export const SeriesInference = () => (
  <>
    <TimeChart ref={container} />
    <PriceChart ref={[(el) => el.clientWidth, (el: HTMLDivElement) => el.focus()]} />
    {/* @ts-expect-error the chart container is a div */}
    <YieldCurveChart ref={(el: HTMLCanvasElement) => el.getContext("2d")} />
    <TimeChart autoSize={false} width={300} layout={{ textColor: "red" }}>
      <TimeChart.Series
        type="Candlestick"
        upColor="green"
        data={[{ time: "2024-01-01", open: 1, high: 2, low: 0, close: 1 }]}
        onCreateSeries={(series) => {
          const exact: ISeriesApi<"Candlestick"> = series;
          void exact;
        }}
      />
      {/* @ts-expect-error a Line series has no `upColor` option */}
      <TimeChart.Series type="Line" upColor="green" data={[]} />
      {/* @ts-expect-error Line data needs `value`, not OHLC */}
      <TimeChart.Series type="Line" data={[{ time: "2024-01-01", open: 1 }]} />
      <TimeChart.Tooltip>
        {({ seriesData }) => {
          for (const point of seriesData.values()) {
            const x: Time = point.time;
            // @ts-expect-error a TimeChart point's time is a Time, not a plain number
            const n: number = point.time;
            void [x, n];
          }
          return null;
        }}
      </TimeChart.Tooltip>
      {/* The pattern the README and JSDoc show. */}
      <TimeChart.Tooltip offset={{ x: 12, y: 12 }} class="tooltip">
        {({ time, seriesData }) => {
          const [point] = seriesData.values();
          return (
            <div>
              {String(time)}: {point && "value" in point ? point.value : "-"}
            </div>
          );
        }}
      </TimeChart.Tooltip>
      <TimeChart.Pane index={1}>
        <TimeChart.Series type="Histogram" data={[{ time: "2024-01-01", value: 1 }]} />
      </TimeChart.Pane>
    </TimeChart>

    <PriceChart>
      <PriceChart.Series type="Line" data={[{ time: 1, value: 1 }]} />
      {/* @ts-expect-error PriceChart's horizontal scale is numeric */}
      <PriceChart.Series type="Line" data={[{ time: "2024-01-01", value: 1 }]} />
      <PriceChart.Tooltip>
        {({ time, seriesData }) => {
          const cursor: number = time;
          for (const point of seriesData.values()) {
            // Series values share the chart's horizontal scale, like the cursor's `time`.
            const x: number = point.time;
            void [cursor, x];
          }
          return null;
        }}
      </PriceChart.Tooltip>
    </PriceChart>

    <YieldCurveChart>
      <YieldCurveChart.Series type="Area" data={[{ time: 12, value: 3 }]} />
      {/* @ts-expect-error yield curves have no Candlestick series */}
      <YieldCurveChart.Series type="Candlestick" data={[]} />
      <YieldCurveChart.Tooltip>
        {({ seriesData }) => {
          for (const point of seriesData.values()) {
            const months: number = point.time;
            void months;
          }
          return null;
        }}
      </YieldCurveChart.Tooltip>
    </YieldCurveChart>
  </>
);
