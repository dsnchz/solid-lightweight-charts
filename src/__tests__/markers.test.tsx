import { render, waitFor } from "@solidjs/testing-library";
import type { ISeriesMarkersPluginApi, SeriesMarker, Time } from "lightweight-charts";
import * as lwc from "lightweight-charts";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";

import { TimeChart } from "../charts/TimeChart";

// The real implementation, observed: how many markers plugins the library creates, and with what.
vi.mock("lightweight-charts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lightweight-charts")>();
  return { ...actual, createSeriesMarkers: vi.fn(actual.createSeriesMarkers) };
});

const createSeriesMarkers = vi.mocked(lwc.createSeriesMarkers);
const pluginAt = (call: number) =>
  createSeriesMarkers.mock.results[call]!.value as ISeriesMarkersPluginApi<Time>;

afterEach(() => createSeriesMarkers.mockClear());

const day = (time: string, value: number) => ({ time, value });
const marker = (time: string, text: string): SeriesMarker<Time> => ({
  time,
  text,
  position: "aboveBar",
  shape: "circle",
  color: "red",
});

describe("series markers", () => {
  test("updates one markers plugin per series as data and markers change", async () => {
    const [data, setData] = createSignal([day("2024-01-01", 1)]);
    const [label, setLabel] = createSignal("A");

    render(() => (
      <TimeChart>
        <TimeChart.Series
          type="Line"
          data={data()}
          markers={(points) => points.map((point) => marker(point.time as string, label()))}
        />
      </TimeChart>
    ));

    await waitFor(() => expect(createSeriesMarkers).toHaveBeenCalled());

    setData([day("2024-01-01", 1), day("2024-01-02", 2)]);
    flush();
    setLabel("B");
    flush();

    expect(createSeriesMarkers).toHaveBeenCalledTimes(1);
    expect(pluginAt(0).markers()).toEqual([marker("2024-01-01", "B"), marker("2024-01-02", "B")]);

    setData([]);
    flush();
    expect(pluginAt(0).markers()).toEqual([]);
  });

  test("passes markersOptions to the markers plugin, and updates them", async () => {
    const [zOrder, setZOrder] = createSignal<"top" | "normal">("top");

    render(() => (
      <TimeChart>
        <TimeChart.Series
          type="Line"
          data={[day("2024-01-01", 1)]}
          markers={() => [marker("2024-01-01", "A")]}
          markersOptions={{ zOrder: zOrder(), autoScale: false }}
        />
      </TimeChart>
    ));

    await waitFor(() => expect(createSeriesMarkers).toHaveBeenCalledTimes(1));
    expect(createSeriesMarkers.mock.calls[0]![2]).toEqual({ zOrder: "top", autoScale: false });

    const applyOptions = vi.spyOn(pluginAt(0), "applyOptions");
    setZOrder("normal");
    flush();

    expect(applyOptions).toHaveBeenLastCalledWith({ zOrder: "normal", autoScale: false });
    expect(createSeriesMarkers).toHaveBeenCalledTimes(1);
  });

  test("markersOptions is not passed to the series as an option", async () => {
    let options: Record<string, unknown> | undefined;

    render(() => (
      <TimeChart>
        <TimeChart.Series
          type="Line"
          data={[day("2024-01-01", 1)]}
          markersOptions={{ zOrder: "top" }}
          onCreateSeries={(series) => (options = series.options() as Record<string, unknown>)}
        />
      </TimeChart>
    ));

    await waitFor(() => expect(options).toBeDefined());
    expect(options).not.toHaveProperty("markersOptions");
  });
});
