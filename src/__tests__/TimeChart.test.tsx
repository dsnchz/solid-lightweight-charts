import { render, waitFor } from "@solidjs/testing-library";
import type { JSX } from "@solidjs/web";
import type {
  IChartApi,
  ISeriesApi,
  MouseEventHandler,
  MouseEventParams,
  SeriesMarker,
  Time,
} from "lightweight-charts";
import { createSeriesMarkers, LineSeries } from "lightweight-charts";
import { createMemo, createSignal, Errored, flush, Loading, Show } from "solid-js";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { TimeChart } from "../charts/TimeChart";

describe("CHART: TimeChart", () => {
  test("creates the lightweight-charts container", () => {
    const onCreateChartMock = vi.fn();

    const { container } = render(() => <TimeChart onCreateChart={onCreateChartMock} />);
    expect(container.querySelector(".tv-lightweight-charts")).toBeInTheDocument();

    expect(onCreateChartMock).toHaveBeenCalled();
  });

  test("throws when series is rendered outside of chart", async () => {
    const { findByText } = render(() => (
      <Errored fallback={(error) => <p>{(error() as Error).message}</p>}>
        <TimeChart.Series type="Line" data={[]} />
      </Errored>
    ));

    expect(
      await findByText("[solid-lightweight-charts] No parent TimeChart component found!"),
    ).toBeInTheDocument();
  });

  test("passes the chart container to a variable ref and to every ref in an array", () => {
    let variableRef: HTMLDivElement | undefined;
    const arrayRefs: HTMLDivElement[] = [];

    render(() => (
      <>
        <TimeChart id="variable-ref" ref={variableRef} />
        <TimeChart
          id="array-ref"
          ref={[(el: HTMLDivElement) => arrayRefs.push(el), [(el) => arrayRefs.push(el)]]}
        />
      </>
    ));

    expect(variableRef?.id).toBe("variable-ref");
    expect(arrayRefs.map((el) => el.id)).toEqual(["array-ref", "array-ref"]);
  });

  test("applies custom class and style", () => {
    const { container } = render(() => (
      <TimeChart class="custom-class" style={{ width: "500px" }} />
    ));

    const chartElement = container.firstChild as HTMLElement;
    expect(chartElement).toHaveClass("custom-class");
    expect(chartElement.style.width).toBe("500px");
  });

  test("applies chart options", async () => {
    let _timeChart: IChartApi;

    render(() => (
      <TimeChart
        timeScale={{
          timeVisible: true,
          secondsVisible: false,
        }}
        rightPriceScale={{
          visible: true,
          scaleMargins: { top: 0.1, bottom: 0.1 },
        }}
        onCreateChart={(chart) => {
          _timeChart = chart;
        }}
      />
    ));

    const chartOptions = _timeChart!.options();

    expect(chartOptions.timeScale.timeVisible).toBe(true);
    expect(chartOptions.timeScale.secondsVisible).toBe(false);
    expect(chartOptions.rightPriceScale.visible).toBe(true);
    expect(chartOptions.rightPriceScale.scaleMargins.top).toBe(0.1);
    expect(chartOptions.rightPriceScale.scaleMargins.bottom).toBe(0.1);
  });

  test("does not resize when autoSize is true", () => {
    let _timeChart: IChartApi;

    const [dimensions, setDimensions] = createSignal({
      width: 800,
      height: 400,
    });

    render(() => (
      <TimeChart
        autoSize={true}
        width={dimensions().width}
        height={dimensions().height}
        onCreateChart={(chart) => {
          _timeChart = chart;
          vi.spyOn(_timeChart, "resize");
        }}
      />
    ));

    expect(_timeChart!).toBeDefined();

    setDimensions({ width: 1000, height: 500 });
    // Solid 2 applies writes on the next flush; drain it to assert synchronously.
    flush();

    expect(_timeChart!.resize).not.toHaveBeenCalled();
  });

  test("handles resize when autoSize is false", () => {
    let _timeChart: IChartApi;
    const onResizeMock = vi.fn();

    const [dimensions, setDimensions] = createSignal({
      width: 800,
      height: 400,
    });

    render(() => (
      <TimeChart
        autoSize={false}
        width={dimensions().width}
        height={dimensions().height}
        onResize={onResizeMock}
        onCreateChart={(chart) => {
          _timeChart = chart;
          vi.spyOn(_timeChart, "resize");
        }}
      />
    ));

    expect(_timeChart!).toBeDefined();

    setDimensions({ width: 1000, height: 500 });
    // Solid 2 applies writes on the next flush; drain it to assert synchronously.
    flush();

    expect(_timeChart!.resize).toHaveBeenCalledWith(1000, 500, false);
    expect(onResizeMock).toHaveBeenCalledWith(1000, 500);
  });

  test("renders a series", async () => {
    const testData = [
      { time: "2023-01-01", value: 100 },
      { time: "2023-01-02", value: 105 },
    ];

    const onCreateSeriesMock = vi.fn();

    render(() => (
      <TimeChart>
        <TimeChart.Series
          type="Line"
          data={testData}
          onCreateSeries={onCreateSeriesMock}
          color="#ff0000"
        />
      </TimeChart>
    ));

    // Wait for the callback to be called
    await waitFor(() => {
      expect(onCreateSeriesMock).toHaveBeenCalled();
    });
  });

  test("updates series data when props change", async () => {
    const [data, setData] = createSignal([
      { time: "2023-01-01", value: 100 },
      { time: "2023-01-02", value: 105 },
    ]);
    let series: ISeriesApi<"Line"> | undefined;

    render(() => (
      <TimeChart>
        <TimeChart.Series type="Line" data={data()} onCreateSeries={(s) => (series = s)} />
      </TimeChart>
    ));

    // The update must reach a series that already exists, not the one created with it.
    await waitFor(() => expect(series?.data()).toHaveLength(2));

    setData([
      { time: "2023-01-01", value: 100 },
      { time: "2023-01-02", value: 105 },
      { time: "2023-01-03", value: 110 },
    ]);

    await waitFor(() =>
      expect(series!.data()).toEqual([
        { time: "2023-01-01", value: 100 },
        { time: "2023-01-02", value: 105 },
        { time: "2023-01-03", value: 110 },
      ]),
    );
  });

  test("applies async series data once it resolves", async () => {
    let resolveData!: (data: { time: string; value: number }[]) => void;
    let series: ISeriesApi<"Line"> | undefined;

    render(() => {
      const data = createMemo(
        () => new Promise<{ time: string; value: number }[]>((resolve) => (resolveData = resolve)),
      );

      return (
        <TimeChart>
          <TimeChart.Series type="Line" data={data()} onCreateSeries={(s) => (series = s)} />
        </TimeChart>
      );
    });

    // The series exists while its data is still pending, and holds none yet.
    await waitFor(() => expect(series).toBeDefined());
    expect(series!.data()).toEqual([]);

    resolveData([
      { time: "2023-01-01", value: 100 },
      { time: "2023-01-02", value: 105 },
    ]);

    await waitFor(() =>
      expect(series!.data()).toEqual([
        { time: "2023-01-01", value: 100 },
        { time: "2023-01-02", value: 105 },
      ]),
    );
  });

  test("keeps the current series data while refetched data is pending", async () => {
    type Point = { time: string; value: number };
    const resolvers: ((data: Point[]) => void)[] = [];
    let series: ISeriesApi<"Line"> | undefined;
    let setSymbol!: (symbol: string) => void;

    render(() => {
      const [symbol, set] = createSignal("A");
      setSymbol = set;
      const data = createMemo(() => {
        symbol();
        return new Promise<Point[]>((resolve) => resolvers.push(resolve));
      });

      return (
        <TimeChart>
          <TimeChart.Series type="Line" data={data()} onCreateSeries={(s) => (series = s)} />
        </TimeChart>
      );
    });

    await waitFor(() => expect(resolvers).toHaveLength(1));
    resolvers[0]!([{ time: "2023-01-01", value: 100 }]);
    await waitFor(() => expect(series?.data()).toEqual([{ time: "2023-01-01", value: 100 }]));

    setSymbol("B");
    await waitFor(() => expect(resolvers).toHaveLength(2));
    // The refetch is pending: the series still shows the first result, not an empty chart.
    expect(series!.data()).toEqual([{ time: "2023-01-01", value: 100 }]);

    resolvers[1]!([{ time: "2023-01-02", value: 200 }]);
    await waitFor(() => expect(series!.data()).toEqual([{ time: "2023-01-02", value: 200 }]));
  });

  test("routes a rejected async data prop to the nearest <Errored>", async () => {
    const { findByText } = render(() => {
      const data = createMemo(() =>
        Promise.reject<{ time: string; value: number }[]>(new Error("data failed")),
      );

      return (
        <Errored fallback={(error) => <p>caught: {(error() as Error).message}</p>}>
          <TimeChart>
            <TimeChart.Series type="Line" data={data()} />
          </TimeChart>
        </Errored>
      );
    });

    expect(await findByText("caught: data failed")).toBeInTheDocument();
  });

  test("an explicit undefined prop falls back to its default", async () => {
    // Conditional props (`markers={show() ? fn : undefined}`) must behave as if omitted.
    let chart: IChartApi | undefined;
    let series: ISeriesApi<"Line"> | undefined;

    render(() => (
      <TimeChart autoSize={undefined} onCreateChart={(c) => (chart = c)}>
        <TimeChart.Series
          type="Line"
          data={[{ time: "2023-01-01", value: 100 }]}
          primitives={undefined}
          markers={undefined}
          onCreateSeries={(s) => (series = s)}
        />
      </TimeChart>
    ));

    await waitFor(() => expect(series?.data()).toEqual([{ time: "2023-01-01", value: 100 }]));
    expect(chart!.options().autoSize).toBe(true);
  });

  test("shows the tooltip at the crosshair and hides it outside the chart", async () => {
    let crosshairMove: MouseEventHandler<Time> | undefined;
    const onShow = vi.fn();
    const onHide = vi.fn();

    const { findByText, queryByText } = render(() => (
      <TimeChart
        onCreateChart={(chart) => {
          // jsdom has no layout: give the chart element a size for the bounds check.
          Object.defineProperties(chart.chartElement(), {
            clientWidth: { value: 400 },
            clientHeight: { value: 300 },
          });
          const subscribe = chart.subscribeCrosshairMove.bind(chart);
          vi.spyOn(chart, "subscribeCrosshairMove").mockImplementation((handler) => {
            crosshairMove = handler;
            subscribe(handler);
          });
        }}
      >
        <TimeChart.Series type="Line" data={[{ time: "2023-01-01", value: 100 }]} />
        <TimeChart.Tooltip onShow={onShow} onHide={onHide}>
          {({ time, point }) => (
            <span>
              tooltip {String(time)} at {point.x},{point.y}
            </span>
          )}
        </TimeChart.Tooltip>
      </TimeChart>
    ));

    await waitFor(() => expect(crosshairMove).toBeDefined());

    crosshairMove!({
      time: "2023-01-01",
      point: { x: 10, y: 20 },
      seriesData: new Map(),
    } as unknown as MouseEventParams<Time>);

    const tooltip = await findByText("tooltip 2023-01-01 at 10,20");
    // Default offset is 8px right and below the crosshair.
    expect(tooltip.parentElement!.style.left).toBe("18px");
    expect(tooltip.parentElement!.style.top).toBe("28px");
    expect(onShow).toHaveBeenCalledTimes(1);

    crosshairMove!({ seriesData: new Map() } as unknown as MouseEventParams<Time>);

    await waitFor(() => expect(queryByText(/^tooltip /)).toBeNull());
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  describe("Tooltip", () => {
    /**
     * Renders a chart with `tooltip`, and returns a function that moves the crosshair the way the
     * chart reports it (to the tooltip's own subscription).
     */
    const withCrosshair = async (
      tooltip: () => JSX.Element,
      onChart: (chart: IChartApi) => void = () => {},
    ) => {
      let crosshairMove: MouseEventHandler<Time> | undefined;
      const result = render(() => (
        <TimeChart
          onCreateChart={(chart) => {
            // jsdom has no layout: give the chart element a size for the bounds check.
            Object.defineProperties(chart.chartElement(), {
              clientWidth: { value: 400 },
              clientHeight: { value: 300 },
            });
            const subscribe = chart.subscribeCrosshairMove.bind(chart);
            vi.spyOn(chart, "subscribeCrosshairMove").mockImplementation((handler) => {
              crosshairMove = handler;
              subscribe(handler);
            });
            onChart(chart);
          }}
        >
          <TimeChart.Series type="Line" data={[{ time: "2023-01-01", value: 100 }]} />
          {tooltip()}
        </TimeChart>
      ));
      await waitFor(() => expect(crosshairMove).toBeDefined());

      const moveTo = (x: number, y: number) =>
        crosshairMove!({
          time: "2023-01-01",
          point: { x, y },
          seriesData: new Map(),
        } as unknown as MouseEventParams<Time>);
      return { ...result, moveTo };
    };

    test("mounts and shows without Solid dev warnings", async () => {
      const warn = vi.spyOn(console, "warn");
      onTestFinished(() => warn.mockRestore());

      const { findByText, moveTo } = await withCrosshair(() => (
        <TimeChart.Tooltip>{() => <span>tip</span>}</TimeChart.Tooltip>
      ));
      moveTo(10, 20);
      await findByText("tip");

      expect(warn).not.toHaveBeenCalled();
    });

    test("shows without Solid dev warnings while a series' data is being set", async () => {
      // With the mouse over a chart, Lightweight Charts reports the crosshair from inside
      // `setData` too, which runs in the series' effect.
      const warn = vi.spyOn(console, "warn");
      onTestFinished(() => warn.mockRestore());

      const [data, setData] = createSignal([{ time: "2023-01-01", value: 100 }]);
      const crosshair: { move?: (x: number, y: number) => void } = {};
      const { findByText, moveTo } = await withCrosshair(() => (
        <>
          <TimeChart.Series type="Line" data={data()} onSetData={() => crosshair.move?.(10, 20)} />
          <TimeChart.Tooltip>{() => <span>tip</span>}</TimeChart.Tooltip>
        </>
      ));
      crosshair.move = moveTo;
      setData([{ time: "2023-01-01", value: 101 }]);
      await findByText("tip");

      expect(warn).not.toHaveBeenCalled();
    });

    test("an offset for one axis keeps the default for the other", async () => {
      const { findByText, moveTo } = await withCrosshair(() => (
        <TimeChart.Tooltip offset={{ x: 20 }}>{() => <span>tip</span>}</TimeChart.Tooltip>
      ));

      moveTo(10, 20);
      const root = (await findByText("tip")).parentElement!;
      expect(root.style.left).toBe("30px");
      expect(root.style.top).toBe("28px");
    });

    test("updates the tooltip root's class and offset when they change", async () => {
      const [cls, setCls] = createSignal<string | undefined>("dark");
      const [offset, setOffset] = createSignal<{ x?: number; y?: number }>({ y: 4 });
      const { findByText, moveTo } = await withCrosshair(() => (
        <TimeChart.Tooltip class={cls()} offset={offset()}>
          {() => <span>tip</span>}
        </TimeChart.Tooltip>
      ));

      moveTo(10, 20);
      const root = (await findByText("tip")).parentElement!;
      expect(root.className).toBe("dark");
      expect(root.style.left).toBe("18px");
      expect(root.style.top).toBe("24px");

      setCls(undefined);
      setOffset({ x: 0, y: 0 });
      flush();
      expect(root.hasAttribute("class")).toBe(false);
      expect(root.style.left).toBe("10px");
      expect(root.style.top).toBe("20px");
    });

    test("fixed positions the tooltip in viewport coordinates", async () => {
      const { findByText, moveTo } = await withCrosshair(
        () => <TimeChart.Tooltip fixed>{() => <span>tip</span>}</TimeChart.Tooltip>,
        (chart) => {
          vi.spyOn(chart.chartElement(), "getBoundingClientRect").mockReturnValue(
            new DOMRect(100, 50, 400, 300),
          );
        },
      );

      moveTo(10, 20);
      const root = (await findByText("tip")).parentElement!;
      expect(root.style.position).toBe("fixed");
      expect(root.style.left).toBe("118px");
      expect(root.style.top).toBe("78px");
    });

    test("renders a component given as `component`", async () => {
      const { findByText, moveTo } = await withCrosshair(() => (
        <TimeChart.Tooltip component={(props) => <span>at {props.point.x}</span>} />
      ));

      moveTo(10, 20);
      expect(await findByText("at 10")).toBeInTheDocument();
    });
  });

  test("renders multiple series", async () => {
    const { container } = render(() => (
      <TimeChart>
        <TimeChart.Series type="Line" data={[{ time: "2023-01-01", value: 100 }]} />
        <TimeChart.Series type="Area" data={[{ time: "2023-01-01", value: 90 }]} />
      </TimeChart>
    ));

    // Verify the chart container is present
    expect(container.querySelector(".tv-lightweight-charts")).toBeInTheDocument();

    // Verify the table structure for chart rendering
    const table = container.querySelector("table");
    expect(table).toBeInTheDocument();

    // Should have canvas elements for rendering the series
    const canvases = container.querySelectorAll("canvas");
    expect(canvases.length).toBeGreaterThan(0);
  });

  test("renders a pane with series", async () => {
    const { container } = render(() => (
      <TimeChart>
        <TimeChart.Series type="Line" data={[{ time: "2023-01-01", value: 100 }]} />
        <TimeChart.Pane>
          <TimeChart.Series type="Histogram" data={[{ time: "2023-01-01", value: 1000 }]} />
        </TimeChart.Pane>
      </TimeChart>
    ));

    await waitFor(() => {
      // Verify the chart container is present
      expect(container.querySelector(".tv-lightweight-charts")).toBeInTheDocument();

      // Verify the table structure
      const table = container.querySelector("table");
      expect(table).toBeInTheDocument();

      // Should have multiple rows for different panes
      const tableRows = table!.querySelectorAll("tr");
      expect(tableRows.length).toBeGreaterThan(1);

      // Should have a pane separator (1px height row) between panes
      const paneSeparator = Array.from(tableRows).find((row) => row.style.height === "1px");
      expect(paneSeparator).toBeInTheDocument();

      // Should have canvas elements for both panes
      const canvases = container.querySelectorAll("canvas");
      expect(canvases.length).toBeGreaterThan(1);
    });
  });

  test("onSetData gets the chart, without a Solid dev warning", async () => {
    const warn = vi.spyOn(console, "warn");
    onTestFinished(() => warn.mockRestore());

    let created: IChartApi | undefined;
    const charts: unknown[] = [];
    render(() => (
      <TimeChart onCreateChart={(chart) => (created = chart)}>
        <TimeChart.Series
          type="Line"
          data={[{ time: "2023-01-01", value: 100 }]}
          onSetData={({ chart }) => charts.push(chart)}
        />
      </TimeChart>
    ));
    await waitFor(() => expect(charts).toHaveLength(1));

    expect(charts[0]).toBe(created);
    expect(warn).not.toHaveBeenCalled();
  });

  test("calls onSetData when series data is set", async () => {
    const onSetDataMock = vi.fn();
    const testData = [
      { time: "2023-01-01", value: 100 },
      { time: "2023-01-02", value: 105 },
    ];

    render(() => (
      <TimeChart>
        <TimeChart.Series type="Line" data={testData} onSetData={onSetDataMock} />
      </TimeChart>
    ));

    // Wait for series data to be set
    await waitFor(() => {
      expect(onSetDataMock).toHaveBeenCalled();
    });
  });

  test("renders series with primitives", async () => {
    const testData = [{ time: "2023-01-01", value: 100 }];
    const mockPrimitive = {
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
    };

    const { container } = render(() => (
      <TimeChart>
        <TimeChart.Series type="Line" data={testData} primitives={[mockPrimitive]} />
      </TimeChart>
    ));

    await waitFor(() => {
      // Verify the chart container is present
      expect(container.querySelector(".tv-lightweight-charts")).toBeInTheDocument();

      // Verify the table structure
      const table = container.querySelector("table");
      expect(table).toBeInTheDocument();

      // Verify primitives were called
      expect(mockPrimitive.updateAllViews).toHaveBeenCalled();
    });
  });

  test("renders custom series", async () => {
    const testData = [{ time: "2023-01-01", value: 100 }];
    const mockPaneView = {
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
      renderer: vi.fn(),
      update: vi.fn(),
      priceValueBuilder: vi.fn(() => [100]),
      isWhitespace: vi.fn(() => false),
      defaultOptions: vi.fn(() => ({ color: "#000000" })),
    } as unknown as Parameters<typeof TimeChart.CustomSeries>[0]["paneView"];

    const onCreateSeriesMock = vi.fn();

    render(() => (
      <TimeChart>
        <TimeChart.CustomSeries
          paneView={mockPaneView}
          data={testData}
          onCreateSeries={onCreateSeriesMock}
        />
      </TimeChart>
    ));

    // Wait for the callback to be called
    await waitFor(() => {
      expect(onCreateSeriesMock).toHaveBeenCalled();
    });
  });

  test("custom series with primitives", async () => {
    const testData = [{ time: "2023-01-01", value: 100 }];
    const mockPaneView = {
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
      renderer: vi.fn(),
      update: vi.fn(),
      priceValueBuilder: vi.fn(() => [100]),
      isWhitespace: vi.fn(() => false),
      defaultOptions: vi.fn(() => ({ color: "#000000" })),
    } as unknown as Parameters<typeof TimeChart.CustomSeries>[0]["paneView"];
    const mockPrimitive = {
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
    };

    const { container } = render(() => (
      <TimeChart>
        <TimeChart.CustomSeries
          paneView={mockPaneView}
          data={testData}
          primitives={[mockPrimitive]}
        />
      </TimeChart>
    ));

    await waitFor(() => {
      // Verify the chart container is present
      expect(container.querySelector(".tv-lightweight-charts")).toBeInTheDocument();

      // Verify the table structure
      const table = container.querySelector("table");
      expect(table).toBeInTheDocument();

      // Verify custom series was created and primitives were called
      expect(mockPrimitive.updateAllViews).toHaveBeenCalled();
    });
  });

  test("cleans up on unmount", async () => {
    const { container, unmount } = render(() => <TimeChart />);

    // Verify chart was created
    expect(container.querySelector(".tv-lightweight-charts")).toBeInTheDocument();

    unmount();

    // Verify chart container is removed after unmount
    expect(container.querySelector(".tv-lightweight-charts")).not.toBeInTheDocument();
  });

  test("works with createSeriesMarkers API", async () => {
    const onSetDataMock = vi.fn(({ series, data }) => {
      const markers: SeriesMarker<Time>[] = [
        {
          time: data[0].time,
          position: "aboveBar",
          color: "#f68410",
          shape: "circle",
          text: "Buy",
        } as SeriesMarker<Time>,
      ];
      createSeriesMarkers(series, markers);
    });

    render(() => (
      <TimeChart>
        <TimeChart.Series
          type="Line"
          data={[{ time: "2023-01-01", value: 100 }]}
          onSetData={onSetDataMock}
        />
      </TimeChart>
    ));

    // Verify onSetData was called
    await waitFor(() => {
      expect(onSetDataMock).toHaveBeenCalled();
    });
  });

  describe("Pane", () => {
    const line = [{ time: "2023-01-01", value: 100 }];
    const volume = [{ time: "2023-01-01", value: 1000 }];
    const paneState = (chart: IChartApi) =>
      chart.panes().map((pane) => ({ series: pane.getSeries().length, visible: pane.visible() }));

    test("applies stretchFactor and visible to its pane, and updates them", async () => {
      let chart!: IChartApi;
      const [stretchFactor, setStretchFactor] = createSignal(2);
      const [visible, setVisible] = createSignal(true);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <TimeChart.Pane stretchFactor={stretchFactor()} visible={visible()}>
            <TimeChart.Series type="Histogram" data={volume} />
          </TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(chart.panes()[1]?.getStretchFactor()).toBe(2));
      const mainStretchFactor = chart.panes()[0]!.getStretchFactor();

      setStretchFactor(0.5);
      setVisible(false);
      flush();

      const [main, pane] = chart.panes();
      expect(pane!.getStretchFactor()).toBe(0.5);
      expect(pane!.visible()).toBe(false);
      // The default pane is left alone.
      expect(main!.getStretchFactor()).toBe(mainStretchFactor);
      expect(main!.visible()).toBe(true);

      setVisible(true);
      flush();
      expect(pane!.visible()).toBe(true);
    });

    test("an empty pane takes no space, and keeps its place for its next series", async () => {
      let chart!: IChartApi;
      const [showVolume, setShowVolume] = createSignal(true);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <TimeChart.Pane stretchFactor={3}>
            <Show when={showVolume()}>
              <TimeChart.Series type="Histogram" data={volume} />
            </Show>
          </TimeChart.Pane>
          <TimeChart.Pane>
            <TimeChart.Series type="Line" data={line} />
          </TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() =>
        expect(paneState(chart)).toEqual([
          { series: 1, visible: true },
          { series: 1, visible: true },
          { series: 1, visible: true },
        ]),
      );

      setShowVolume(false);
      flush();
      expect(paneState(chart)).toEqual([
        { series: 1, visible: true },
        { series: 0, visible: false },
        { series: 1, visible: true },
      ]);

      // Back in the second pane, not added as a new pane at the bottom.
      setShowVolume(true);
      flush();
      await waitFor(() => expect(paneState(chart)[1]).toEqual({ series: 1, visible: true }));
      expect(chart.panes()).toHaveLength(3);
      expect(chart.panes()[1]!.getStretchFactor()).toBe(3);
    });

    test("preserveEmptyPane shows the pane while it is empty", async () => {
      let chart!: IChartApi;
      const [preserve, setPreserve] = createSignal(true);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <TimeChart.Pane preserveEmptyPane={preserve()} stretchFactor={2} />
        </TimeChart>
      ));

      await waitFor(() => expect(paneState(chart)[1]).toEqual({ series: 0, visible: true }));
      expect(chart.panes()[1]!.getStretchFactor()).toBe(2);

      setPreserve(false);
      flush();
      expect(paneState(chart)[1]).toEqual({ series: 0, visible: false });

      setPreserve(true);
      flush();
      expect(paneState(chart)[1]).toEqual({ series: 0, visible: true });
    });

    test("removes its pane on unmount, with or without series in it", async () => {
      let chart!: IChartApi;
      const [showEmpty, setShowEmpty] = createSignal(true);
      const [showVolume, setShowVolume] = createSignal(true);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <Show when={showEmpty()}>
            <TimeChart.Pane preserveEmptyPane />
          </Show>
          <Show when={showVolume()}>
            <TimeChart.Pane>
              <TimeChart.Series type="Histogram" data={volume} />
            </TimeChart.Pane>
          </Show>
        </TimeChart>
      ));

      await waitFor(() => expect(chart.panes()).toHaveLength(3));

      setShowEmpty(false);
      flush();
      expect(paneState(chart)).toEqual([
        { series: 1, visible: true },
        { series: 1, visible: true },
      ]);

      setShowVolume(false);
      flush();
      expect(paneState(chart)).toEqual([{ series: 1, visible: true }]);
    });

    test("on unmount, leaves its pane to series added outside the Pane until they go", async () => {
      let chart!: IChartApi;
      const [mounted, setMounted] = createSignal(true);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <Show when={mounted()}>
            <TimeChart.Pane>
              <TimeChart.Series type="Histogram" data={volume} />
            </TimeChart.Pane>
          </Show>
        </TimeChart>
      ));

      await waitFor(() => expect(chart.panes()).toHaveLength(2));
      const outsider = chart.addSeries(LineSeries, {}, 1);

      setMounted(false);
      flush();
      expect(paneState(chart)).toEqual([
        { series: 1, visible: true },
        { series: 1, visible: true },
      ]);

      chart.removeSeries(outsider);
      expect(paneState(chart)).toEqual([{ series: 1, visible: true }]);
    });

    test("stacks panes in Pane order, whatever order their series are created in", async () => {
      let chart!: IChartApi;
      const created: Record<string, ISeriesApi<"Line">> = {};

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <TimeChart.Pane>
            {/* Created after the next Pane's series. */}
            <Show when={true}>
              <TimeChart.Series
                type="Line"
                data={line}
                onCreateSeries={(s) => (created.first = s)}
              />
            </Show>
          </TimeChart.Pane>
          <TimeChart.Pane>
            <TimeChart.Series
              type="Line"
              data={line}
              onCreateSeries={(s) => (created.second = s)}
            />
          </TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(Object.keys(created)).toHaveLength(2));
      expect(created.first!.getPane().paneIndex()).toBe(1);
      expect(created.second!.getPane().paneIndex()).toBe(2);
      expect(chart.panes()).toHaveLength(3);
    });

    /** Renders a Line series that records which pane it lands in under `name`. */
    const tracked = (created: Record<string, ISeriesApi<"Line">>, name: string) => (
      <TimeChart.Series type="Line" data={line} onCreateSeries={(s) => (created[name] = s)} />
    );
    const paneOf = (created: Record<string, ISeriesApi<"Line">>) =>
      Object.fromEntries(
        Object.entries(created).map(([name, series]) => [name, series.getPane().paneIndex()]),
      );

    test("a Pane inside <Show> takes its place in JSX order", async () => {
      const created: Record<string, ISeriesApi<"Line">> = {};

      render(() => (
        <TimeChart>
          {tracked(created, "main")}
          <Show when={true}>
            <TimeChart.Pane>{tracked(created, "first")}</TimeChart.Pane>
          </Show>
          <TimeChart.Pane>{tracked(created, "second")}</TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(Object.keys(created)).toHaveLength(3));
      expect(paneOf(created)).toEqual({ main: 0, first: 1, second: 2 });
    });

    test("a Pane that mounts later is inserted at its place in JSX order", async () => {
      let chart!: IChartApi;
      const created: Record<string, ISeriesApi<"Line">> = {};
      const [showFirst, setShowFirst] = createSignal(false);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          {tracked(created, "main")}
          <Show when={showFirst()}>
            <TimeChart.Pane>{tracked(created, "first")}</TimeChart.Pane>
          </Show>
          <TimeChart.Pane>{tracked(created, "second")}</TimeChart.Pane>
          <TimeChart.Pane>{tracked(created, "third")}</TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(Object.keys(created)).toHaveLength(3));
      setShowFirst(true);
      flush();

      await waitFor(() => expect(Object.keys(created)).toHaveLength(4));
      expect(paneOf(created)).toEqual({ main: 0, first: 1, second: 2, third: 3 });
      expect(chart.panes()).toHaveLength(4);
    });

    test("a Pane under a pending <Loading> of the app's keeps its place", async () => {
      const created: Record<string, ISeriesApi<"Line">> = {};
      const slowLine = createMemo(
        () => new Promise<typeof line>((resolve) => setTimeout(() => resolve(line), 50)),
      );

      render(() => (
        <TimeChart>
          {tracked(created, "main")}
          <Loading>
            <TimeChart.Pane>
              <TimeChart.Series
                type="Line"
                data={slowLine()}
                onCreateSeries={(s) => (created.first = s)}
              />
            </TimeChart.Pane>
          </Loading>
          <TimeChart.Pane>{tracked(created, "second")}</TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(Object.keys(created)).toHaveLength(3));
      await waitFor(() => expect(created.first!.data()).toEqual(line));
      expect(paneOf(created)).toEqual({ main: 0, first: 1, second: 2 });
    });

    test("unmounting before the chart is created leaves nothing behind", () => {
      const { unmount } = render(() => (
        <TimeChart>
          <TimeChart.Pane preserveEmptyPane>
            <TimeChart.Series type="Line" data={line} />
          </TimeChart.Pane>
        </TimeChart>
      ));

      expect(() => unmount()).not.toThrow();
    });

    test("Panes with an index are ordered by it among themselves", async () => {
      const created: Record<string, ISeriesApi<"Line">> = {};

      render(() => (
        <TimeChart>
          {tracked(created, "main")}
          <TimeChart.Pane>{tracked(created, "a")}</TimeChart.Pane>
          <TimeChart.Pane index={3}>{tracked(created, "three")}</TimeChart.Pane>
          <TimeChart.Pane>{tracked(created, "b")}</TimeChart.Pane>
          <TimeChart.Pane index={2}>{tracked(created, "two")}</TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(Object.keys(created)).toHaveLength(5));
      // The indexed Panes swap slots; the others keep theirs.
      expect(paneOf(created)).toEqual({ main: 0, a: 1, two: 2, b: 3, three: 4 });
    });

    test("Panes with the same index share one pane, kept until the last unmounts", async () => {
      let chart!: IChartApi;
      const created: Record<string, ISeriesApi<"Line">> = {};
      const [showLater, setShowLater] = createSignal(true);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          {tracked(created, "main")}
          <TimeChart.Pane index={1} stretchFactor={2}>
            {tracked(created, "early")}
          </TimeChart.Pane>
          <Show when={showLater()}>
            <TimeChart.Pane index={1}>{tracked(created, "later")}</TimeChart.Pane>
          </Show>
        </TimeChart>
      ));

      await waitFor(() => expect(Object.keys(created)).toHaveLength(3));
      expect(paneOf(created)).toEqual({ main: 0, early: 1, later: 1 });
      expect(paneState(chart)).toEqual([
        { series: 1, visible: true },
        { series: 2, visible: true },
      ]);

      setShowLater(false);
      flush();
      expect(paneState(chart)).toEqual([
        { series: 1, visible: true },
        { series: 1, visible: true },
      ]);
      expect(chart.panes()[1]!.getStretchFactor()).toBe(2);
    });

    test("a shared pane is hidden by any of its Panes", async () => {
      let chart!: IChartApi;
      const [hidden, setHidden] = createSignal(false);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <TimeChart.Pane index={1}>
            <TimeChart.Series type="Line" data={line} />
          </TimeChart.Pane>
          <TimeChart.Pane index={1} visible={!hidden()}>
            <TimeChart.Series type="Line" data={line} />
          </TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(paneState(chart)[1]).toEqual({ series: 2, visible: true }));

      setHidden(true);
      flush();
      expect(paneState(chart)[1]).toEqual({ series: 2, visible: false });
    });

    test("a shared pane follows its remaining Panes when the first one unmounts", async () => {
      const created: Record<string, ISeriesApi<"Line">> = {};
      const [showTop, setShowTop] = createSignal(true);

      render(() => (
        <TimeChart>
          {tracked(created, "main")}
          <Show when={showTop()}>
            <TimeChart.Pane index={1}>{tracked(created, "top")}</TimeChart.Pane>
          </Show>
          <TimeChart.Pane>{tracked(created, "middle")}</TimeChart.Pane>
          <TimeChart.Pane index={1}>{tracked(created, "bottom")}</TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(Object.keys(created)).toHaveLength(4));
      expect(paneOf(created)).toEqual({ main: 0, top: 1, bottom: 1, middle: 2 });

      setShowTop(false);
      flush();
      delete created.top;
      expect(paneOf(created)).toEqual({ main: 0, middle: 1, bottom: 2 });
    });

    test("index={0} renders into the default pane", async () => {
      let chart!: IChartApi;
      const created: Record<string, ISeriesApi<"Line">> = {};
      const watermark = { updateAllViews: vi.fn(), paneViews: vi.fn(() => []), attached: vi.fn() };
      const [show, setShow] = createSignal(true);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          {tracked(created, "main")}
          <TimeChart.Pane>{tracked(created, "below")}</TimeChart.Pane>
          <Show when={show()}>
            <TimeChart.Pane index={0} visible={false} primitives={[watermark]}>
              {tracked(created, "overlay")}
            </TimeChart.Pane>
          </Show>
        </TimeChart>
      ));

      await waitFor(() => expect(Object.keys(created)).toHaveLength(3));
      expect(paneOf(created)).toEqual({ main: 0, overlay: 0, below: 1 });
      expect(watermark.attached).toHaveBeenCalledTimes(1);
      expect(chart.panes()[0]!.visible()).toBe(false);

      // The default pane is shown again once no Pane hides it.
      setShow(false);
      flush();
      expect(chart.panes()[0]!.visible()).toBe(true);
    });
  });

  describe("chart events", () => {
    const line = [{ time: "2023-01-01", value: 100 }];

    /** Real pointer input on the chart's default pane, as Lightweight Charts listens for it. */
    const pointerOn = (chart: IChartApi) => {
      const canvas = chart.panes()[0]!.getHTMLElement()!.querySelectorAll("canvas")[1]!;
      const fire = (type: string) =>
        canvas.dispatchEvent(
          new MouseEvent(type, { bubbles: true, clientX: 50, clientY: 40, button: 0 }),
        );
      return {
        /** A second click within 500ms is a double click (with fake timers, see `pause`). */
        click: () => {
          fire("mousedown");
          fire("mouseup");
        },
        /** Lets Lightweight Charts' double-click window pass. */
        pause: () => vi.advanceTimersByTime(600),
        move: () => {
          fire("mouseenter");
          fire("mousemove");
        },
      };
    };

    const renderChart = (props: Omit<Parameters<typeof TimeChart>[0], "onCreateChart">) => {
      let chart: IChartApi | undefined;
      render(() => (
        <TimeChart
          autoSize={false}
          width={400}
          height={300}
          {...props}
          onCreateChart={(c) => (chart = c)}
        >
          <TimeChart.Series type="Line" data={line} />
        </TimeChart>
      ));
      return async () => {
        await waitFor(() => expect(chart?.panes()[0]!.getSeries()).toHaveLength(1));
        return pointerOn(chart!);
      };
    };

    test("onClick, onDblClick and onCrosshairMove receive the chart's pointer events", async () => {
      const onClick = vi.fn();
      const onDblClick = vi.fn();
      const onCrosshairMove = vi.fn();
      const pointer = await renderChart({ onClick, onDblClick, onCrosshairMove })();

      pointer.click();
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(onDblClick).not.toHaveBeenCalled();

      pointer.click();
      expect(onDblClick).toHaveBeenCalledTimes(1);

      pointer.move();
      expect(onCrosshairMove).toHaveBeenCalled();
    });

    test("changing a handler prop replaces the subscribed handler", async () => {
      const first = vi.fn();
      const second = vi.fn();
      // Wrapped: a function passed to createSignal would make it a derived signal.
      const [handler, setHandler] = createSignal<{ fn?: MouseEventHandler<Time> }>({ fn: first });
      let chart: IChartApi | undefined;
      render(() => (
        <TimeChart
          autoSize={false}
          width={400}
          height={300}
          onClick={handler().fn}
          onCreateChart={(c) => (chart = c)}
        >
          <TimeChart.Series type="Line" data={line} />
        </TimeChart>
      ));
      await waitFor(() => expect(chart?.panes()[0]!.getSeries()).toHaveLength(1));
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      onTestFinished(() => void vi.useRealTimers());
      const pointer = pointerOn(chart!);

      pointer.click();
      pointer.pause();
      setHandler({ fn: second });
      flush();
      pointer.click();
      pointer.pause();

      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);

      setHandler({});
      flush();
      pointer.click();
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
    });

    test("every handler in an array is called", async () => {
      const first = vi.fn();
      const second = vi.fn();
      const pointer = await renderChart({ onClick: [first, second] })();

      pointer.click();
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
    });
  });

  describe("pane primitives", () => {
    const line = [{ time: "2023-01-01", value: 100 }];
    const primitive = () => ({
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
      attached: vi.fn(),
      detached: vi.fn(),
    });

    test("a Pane attaches its primitives once, however many series it has", async () => {
      const watermark = primitive();
      const onAttachPrimitives = vi.fn();
      const onDetachPrimitives = vi.fn();
      const [showSecond, setShowSecond] = createSignal(true);

      render(() => (
        <TimeChart>
          <TimeChart.Series type="Line" data={line} />
          <TimeChart.Pane
            primitives={[watermark]}
            onAttachPrimitives={onAttachPrimitives}
            onDetachPrimitives={onDetachPrimitives}
          >
            <TimeChart.Series type="Line" data={line} />
            <Show when={showSecond()}>
              <TimeChart.Series type="Line" data={line} />
            </Show>
          </TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(watermark.attached).toHaveBeenCalled());

      // Removing one of the pane's series leaves the pane's primitives alone.
      setShowSecond(false);
      flush();

      expect(watermark.attached).toHaveBeenCalledTimes(1);
      expect(onAttachPrimitives).toHaveBeenCalledTimes(1);
      expect(watermark.detached).not.toHaveBeenCalled();
      expect(onDetachPrimitives).not.toHaveBeenCalled();
    });

    test("primitives attach to panes without series", async () => {
      const chartWatermark = primitive();
      const paneWatermark = primitive();

      render(() => (
        <TimeChart primitives={[chartWatermark]}>
          <TimeChart.Pane preserveEmptyPane primitives={[paneWatermark]} />
        </TimeChart>
      ));

      await waitFor(() => {
        expect(chartWatermark.attached).toHaveBeenCalledTimes(1);
        expect(paneWatermark.attached).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe("Pane (index)", () => {
    const line = [{ time: "2023-01-01", value: 100 }];
    const volume = [{ time: "2023-01-01", value: 1000 }];
    const paneState = (chart: IChartApi) =>
      chart.panes().map((pane) => ({ series: pane.getSeries().length, visible: pane.visible() }));

    test("keeps all of its series in one pane when its index is past the last pane", async () => {
      let chart!: IChartApi;
      const onCreateSeries = vi.fn();

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <TimeChart.Pane index={5}>
            <TimeChart.Series type="Histogram" data={volume} onCreateSeries={onCreateSeries} />
            <TimeChart.Series type="Line" data={line} onCreateSeries={onCreateSeries} />
          </TimeChart.Pane>
        </TimeChart>
      ));

      await waitFor(() => expect(onCreateSeries).toHaveBeenCalledTimes(2));
      expect(paneState(chart)).toEqual([
        { series: 1, visible: true },
        { series: 2, visible: true },
      ]);
      // Callbacks report the pane the series actually landed in.
      expect(onCreateSeries.mock.calls.map(([, paneIndex]) => paneIndex)).toEqual([1, 1]);
    });

    test("adds new series to its own pane after an earlier pane is removed", async () => {
      let chart!: IChartApi;
      const [showFirst, setShowFirst] = createSignal(true);
      const [showSecond, setShowSecond] = createSignal(false);
      const [showLate, setShowLate] = createSignal(false);

      render(() => (
        <TimeChart onCreateChart={(c) => (chart = c)}>
          <TimeChart.Series type="Line" data={line} />
          <Show when={showFirst()}>
            <TimeChart.Pane>
              <TimeChart.Series type="Line" data={line} />
            </TimeChart.Pane>
          </Show>
          <Show when={showSecond()}>
            <TimeChart.Pane>
              <TimeChart.Series type="Histogram" data={volume} />
              <Show when={showLate()}>
                <TimeChart.Series type="Line" data={line} />
              </Show>
            </TimeChart.Pane>
          </Show>
        </TimeChart>
      ));

      await waitFor(() => expect(chart.panes()).toHaveLength(2));
      setShowSecond(true);
      flush();
      await waitFor(() => expect(chart.panes()).toHaveLength(3));

      // The second Pane's pane moves up to index 1.
      setShowFirst(false);
      flush();
      expect(paneState(chart)).toEqual([
        { series: 1, visible: true },
        { series: 1, visible: true },
      ]);

      setShowLate(true);
      flush();
      await waitFor(() => expect(paneState(chart)[1]).toEqual({ series: 2, visible: true }));
      expect(chart.panes()).toHaveLength(2);
    });
  });

  test("updates the container's id, class and style when they change", () => {
    const [id, setId] = createSignal<string | undefined>("first");
    const [cls, setCls] = createSignal<string | undefined>("wide");
    const [width, setWidth] = createSignal("300px");

    const { container } = render(() => (
      <TimeChart id={id()} class={cls()} style={{ width: width() }} />
    ));
    const root = () => container.querySelector<HTMLDivElement>(".solid-lwc-container")!;
    expect(root().id).toBe("first");
    expect(root().className).toBe("solid-lwc-container wide");

    setId("second");
    setCls(undefined);
    setWidth("500px");
    flush();

    expect(root().id).toBe("second");
    expect(root().className).toBe("solid-lwc-container");
    expect(root().style.width).toBe("500px");
    expect(root().style.position).toBe("relative");

    setId(undefined);
    flush();
    expect(root().hasAttribute("id")).toBe(false);
  });

  test("renders a pane with explicit index", async () => {
    const { container } = render(() => (
      <TimeChart>
        <TimeChart.Series type="Line" data={[{ time: "2023-01-01", value: 100 }]} />
        <TimeChart.Pane index={2}>
          <TimeChart.Series type="Histogram" data={[{ time: "2023-01-01", value: 1000 }]} />
        </TimeChart.Pane>
      </TimeChart>
    ));

    await waitFor(() => {
      // Verify the chart container is present
      expect(container.querySelector(".tv-lightweight-charts")).toBeInTheDocument();

      // Verify the table structure
      const table = container.querySelector("table");
      expect(table).toBeInTheDocument();

      // Should have multiple rows for different panes (main + explicit index 2)
      const tableRows = table!.querySelectorAll("tr");
      expect(tableRows.length).toBeGreaterThan(1);

      // Should have pane separators
      const paneSeparators = Array.from(tableRows).filter((row) => row.style.height === "1px");
      expect(paneSeparators.length).toBeGreaterThan(0);
    });
  });

  test("processes chart and pane primitives", async () => {
    // Chart-level primitives
    const chartPrimitive1 = {
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
      attached: vi.fn(),
      detached: vi.fn(),
    };

    const chartPrimitive2 = {
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
      attached: vi.fn(),
      detached: vi.fn(),
    };

    // Pane-level primitives
    const panePrimitive1 = {
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
      attached: vi.fn(),
      detached: vi.fn(),
    };

    const panePrimitive2 = {
      updateAllViews: vi.fn(),
      paneViews: vi.fn(() => []),
      attached: vi.fn(),
      detached: vi.fn(),
    };

    const [chartPrimitives, setChartPrimitives] = createSignal([chartPrimitive1]);
    const [panePrimitives, setPanePrimitives] = createSignal([panePrimitive1]);

    const onChartPrimitivesAttachedMock = vi.fn();
    const onChartPrimitivesDetachedMock = vi.fn();
    const onPanePrimitivesAttachedMock = vi.fn();
    const onPanePrimitivesDetachedMock = vi.fn();

    const { unmount } = render(() => (
      <TimeChart
        primitives={chartPrimitives()}
        onPrimitivesAttached={onChartPrimitivesAttachedMock}
        onPrimitivesDetached={onChartPrimitivesDetachedMock}
      >
        <TimeChart.Series type="Line" data={[{ time: "2023-01-01", value: 100 }]} />
        <TimeChart.Pane
          primitives={panePrimitives()}
          onAttachPrimitives={onPanePrimitivesAttachedMock}
          onDetachPrimitives={onPanePrimitivesDetachedMock}
        >
          <TimeChart.Series type="Histogram" data={[{ time: "2023-01-01", value: 1000 }]} />
        </TimeChart.Pane>
      </TimeChart>
    ));

    // Wait for initial primitives to be attached
    await waitFor(() => {
      expect(onChartPrimitivesAttachedMock).toHaveBeenCalledWith([chartPrimitive1]);
      expect(onPanePrimitivesAttachedMock).toHaveBeenCalledWith([panePrimitive1]);
    });

    // Verify primitives were called
    await waitFor(() => {
      expect(chartPrimitive1.updateAllViews).toHaveBeenCalled();
      expect(panePrimitive1.updateAllViews).toHaveBeenCalled();
    });

    // Update chart-level primitives reactively
    setChartPrimitives([chartPrimitive1, chartPrimitive2]);

    await waitFor(() => {
      expect(onChartPrimitivesAttachedMock).toHaveBeenCalledWith([
        chartPrimitive1,
        chartPrimitive2,
      ]);
    });

    // Update pane-level primitives reactively
    setPanePrimitives([panePrimitive1, panePrimitive2]);

    await waitFor(() => {
      expect(onPanePrimitivesAttachedMock).toHaveBeenCalledWith([panePrimitive1, panePrimitive2]);
    });

    // Unmount to test detach lifecycle
    unmount();

    await waitFor(() => {
      expect(onChartPrimitivesDetachedMock).toHaveBeenCalledWith([
        chartPrimitive1,
        chartPrimitive2,
      ]);
      expect(onPanePrimitivesDetachedMock).toHaveBeenCalledWith([panePrimitive1, panePrimitive2]);
    });
  });
});
