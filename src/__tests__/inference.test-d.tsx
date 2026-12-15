/**
 * Type-level contract for the public API: series options, data shape and callback types are
 * inferred from `type`, and each chart keeps its own horizontal scale. Checked by `tsc`
 * (`bun run typecheck`), never executed. Each `@ts-expect-error` line must fail to compile: if
 * inference loosens, the directive itself becomes the error.
 */
import type { ISeriesApi } from "lightweight-charts";

import { PriceChart, TimeChart, YieldCurveChart } from "../index";

export const SeriesInference = () => (
  <>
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
      <TimeChart.Pane index={1}>
        <TimeChart.Series type="Histogram" data={[{ time: "2024-01-01", value: 1 }]} />
      </TimeChart.Pane>
    </TimeChart>

    <PriceChart>
      <PriceChart.Series type="Line" data={[{ time: 1, value: 1 }]} />
      {/* @ts-expect-error PriceChart's horizontal scale is numeric */}
      <PriceChart.Series type="Line" data={[{ time: "2024-01-01", value: 1 }]} />
    </PriceChart>

    <YieldCurveChart>
      <YieldCurveChart.Series type="Area" data={[{ time: 12, value: 3 }]} />
      {/* @ts-expect-error yield curves have no Candlestick series */}
      <YieldCurveChart.Series type="Candlestick" data={[]} />
    </YieldCurveChart>
  </>
);
