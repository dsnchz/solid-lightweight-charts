import { renderToString } from "@solidjs/web";
import { describe, expect, test } from "vitest";

import { PriceChart, TimeChart, YieldCurveChart } from "../index";

describe("server rendering", () => {
  test("renders every component without touching the DOM", () => {
    const html = renderToString(() => (
      <>
        <TimeChart class="time">
          <TimeChart.Series type="Line" data={[{ time: "2024-01-01", value: 1 }]} />
          <TimeChart.Pane stretchFactor={2}>
            <TimeChart.Series type="Histogram" data={[{ time: "2024-01-01", value: 1 }]} />
          </TimeChart.Pane>
          <TimeChart.Tooltip>{({ time }) => <span>{String(time)}</span>}</TimeChart.Tooltip>
        </TimeChart>
        <PriceChart class="price">
          <PriceChart.Pane>
            <PriceChart.Series type="Line" data={[{ time: 1, value: 1 }]} />
          </PriceChart.Pane>
        </PriceChart>
        <YieldCurveChart class="yield">
          <YieldCurveChart.Pane>
            <YieldCurveChart.Series type="Line" data={[{ time: 1, value: 1 }]} />
          </YieldCurveChart.Pane>
        </YieldCurveChart>
      </>
    ));

    // The containers render; the charts themselves are created on the client.
    for (const name of ["time", "price", "yield"]) {
      expect(html).toContain(`class="solid-lwc-container ${name}"`);
    }
  });
});
