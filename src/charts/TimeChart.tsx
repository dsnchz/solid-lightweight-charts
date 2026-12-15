import type { JSX } from "@solidjs/web";
import { createChart, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  Loading,
  omit,
  onSettled,
  type ParentProps,
  useContext,
} from "solid-js";

import { SERIES_DEFINITION_MAP } from "../constants";
import { createSeries } from "../helpers/createSeries";
import { createTooltip } from "../helpers/createTooltip";
import {
  applyRef,
  createSubscriptionEffect,
  mergeDefaults,
  throwToBoundary,
} from "../helpers/utils";
import type {
  BuiltInSeriesType,
  ChartCommonProps,
  ChartContextType,
  ChartWithPaneState,
  CustomSeriesProps,
  PaneContextType,
  PanePrimitive,
  PaneProps,
  SeriesProps,
  TooltipRootProps,
} from "../types";

// A `null` default, not none: a default-less context throws Solid's own error before
// `useTimeChart` can throw the library's.
const TimeChartContext = createContext<ChartContextType<IChartApi, Time> | null>(null);

const useTimeChart = () => {
  const ctx = useContext(TimeChartContext);

  if (!ctx) {
    throw new Error("[solid-lightweight-charts] No parent TimeChart component found!");
  }

  return ctx;
};

type TimeChartOptions = NonNullable<Parameters<typeof createChart>[1]>;

/**
 * Props accepted by the `TimeChart` component.
 *
 * In addition to the standard Lightweight Charts options, it supports:
 *
 * - `ref`: optional ref to the chart's container element (a variable, a callback, or an array of them)
 * - `onCreateChart`: callback when the chart instance is created
 * - `onResize`: callback after a manual resize (if `autoSize` is false)
 */
type TimeChartProps = ChartCommonProps<IChartApi, Time> & TimeChartOptions;

/**
 * A SolidJS wrapper component for creating a time-based chart using
 * TradingView's `createChart` function from Lightweight Charts.
 *
 * This component sets up the chart lifecycle, provides chart context to child components,
 * and supports auto-sizing or fixed-size rendering.
 *
 * @example
 * ```tsx
 * <TimeChart>
 *   <TimeChart.Series type="Line" data={...} />
 *   <TimeChart.Pane>
 *     <TimeChart.Series type="Histogram" data={...} />
 *   </TimeChart.Pane>
 * </TimeChart>
 * ```
 *
 * @param props - Chart configuration and lifecycle callbacks.
 */
export const TimeChart = (props: ParentProps<TimeChartProps>): JSX.Element => {
  let chartContainer!: HTMLDivElement;

  const _props = mergeDefaults(
    {
      autoSize: true,
      width: 0,
      height: 0,
      forceRepaintOnResize: false,
      primitives: [] as PanePrimitive<Time>[],
      style: {} as JSX.CSSProperties,
    },
    props,
  );

  // Everything that is not the component's own prop is a Lightweight Charts option.
  const chartOptions = omit(
    _props,
    "id",
    "class",
    "ref",
    "style",
    "primitives",
    "onPrimitivesAttached",
    "onPrimitivesDetached",
    "onCreateChart",
    "onClick",
    "onDblClick",
    "onCrosshairMove",
    "onResize",
    "children",
    "width",
    "height",
    "forceRepaintOnResize",
  );

  // The chart's own effects read the instance itself: `undefined` until the chart is created.
  const [instance, setInstance] = createSignal<ChartWithPaneState<IChartApi>>();
  // Children read it through `chart`, which waits for the chart (Solid 2's async model) instead of
  // returning `undefined`. Client-only: on the server it stays pending.
  const chart = createMemo<ChartWithPaneState<IChartApi>>(
    () => instance() ?? new Promise<never>(() => {}),
    {
      ssrSource: "client",
    },
  );

  onSettled(() => {
    applyRef(_props.ref, chartContainer);

    const created = createChart(chartContainer, {
      ...chartOptions,
    }) as ChartWithPaneState<IChartApi>;

    created.__nextPaneIndex = 1; // 0 is the default pane
    created.__getNextPaneIndex = () => created.__nextPaneIndex++;

    setInstance(created);
    _props.onCreateChart?.(created);

    return () => created.remove();
  });

  createEffect(
    () => {
      const current = instance();
      if (!current || chartOptions.autoSize) return;
      return {
        chart: current,
        width: _props.width,
        height: _props.height,
        forceRepaint: _props.forceRepaintOnResize,
      };
    },
    {
      effect: (next) => {
        if (!next) return;
        next.chart.resize(next.width, next.height, next.forceRepaint);
        _props.onResize?.(next.width, next.height);
      },
      error: throwToBoundary,
    },
  );

  createSubscriptionEffect(instance, ["subscribeClick", "unsubscribeClick"], () => _props.onClick);
  createSubscriptionEffect(
    instance,
    ["subscribeDblClick", "unsubscribeDblClick"],
    () => _props.onDblClick,
  );
  createSubscriptionEffect(
    instance,
    ["subscribeCrosshairMove", "unsubscribeCrosshairMove"],
    () => _props.onCrosshairMove,
  );

  createEffect(
    // Spreading reads (and so tracks) every chart option prop.
    () => ({ chart: instance(), options: { ...chartOptions } }),
    {
      effect: ({ chart, options }) => {
        chart?.applyOptions(options);
      },
      error: throwToBoundary,
    },
  );

  const primitives = () => _props.primitives;

  const onChartPrimitivesAttached = (primitives: PanePrimitive<Time>[]) => {
    _props.onPrimitivesAttached?.(primitives);
  };
  const onChartPrimitivesDetached = (primitives: PanePrimitive<Time>[]) => {
    _props.onPrimitivesDetached?.(primitives);
  };

  const classes = () =>
    _props.class ? `solid-lwc-container ${_props.class}` : "solid-lwc-container";

  const containerStyle = () => ({
    position: "relative" as const,
    ..._props.style,
  });

  return (
    <>
      <div id={_props.id} class={classes()} style={containerStyle()} ref={chartContainer} />
      <TimeChartContext
        value={{ chart, primitives, onChartPrimitivesAttached, onChartPrimitivesDetached }}
      >
        {/* Children that read the chart wait for it here. Without this boundary their wait would
          reach a <Loading> above the chart, whose fallback would replace the chart's container,
          and the chart could never be created. */}
        <Loading>{_props.children}</Loading>
      </TimeChartContext>
    </>
  );
};

const PaneContext = createContext<PaneContextType<Time>>({
  paneIdx: () => 0,
  panePrimitives: () => [],
  onPanePrimitivesAttached: () => {},
  onPanePrimitivesDetached: () => {},
});

const Pane = (props: PaneProps<Time>) => {
  const { chart } = useTimeChart();

  const _props = mergeDefaults(
    {
      primitives: [] as PanePrimitive<Time>[],
    },
    props,
  );

  const paneIdx = createMemo(
    () => _props.index ?? (chart() as ChartWithPaneState<IChartApi>).__getNextPaneIndex(),
  );
  const panePrimitives = () => _props.primitives;

  const onPanePrimitivesAttached = (primitives: PanePrimitive<Time>[]) => {
    _props.onAttachPrimitives?.(primitives);
  };

  const onPanePrimitivesDetached = (primitives: PanePrimitive<Time>[]) => {
    _props.onDetachPrimitives?.(primitives);
  };

  return (
    <PaneContext
      value={{ paneIdx, panePrimitives, onPanePrimitivesAttached, onPanePrimitivesDetached }}
    >
      {props.children}
    </PaneContext>
  );
};

/**
 * Represents an individual pane within a `TimeChart`.
 *
 * If no `index` is provided, the pane index will be automatically assigned and incremented.
 * Each pane hosts its own Y-axis scale, and can be used to render series like volume or indicators
 * separately from the primary chart area.
 *
 * Pane index `0` is reserved for the default pane.
 *
 * @example
 * ```tsx
 * <TimeChart.Pane>
 *   <TimeChart.Series type="Histogram" data={volumeData} />
 * </TimeChart.Pane>
 * ```
 *
 * @param props.index - Optional pane index to explicitly control placement.
 */
TimeChart.Pane = Pane;

const Series = <T extends BuiltInSeriesType>(props: SeriesProps<T>) => {
  createSeries(
    props,
    useTimeChart(),
    useContext(PaneContext),
    (chart, options, paneIdx) =>
      chart.addSeries(SERIES_DEFINITION_MAP[props.type], options, paneIdx) as ISeriesApi<T>,
  );

  return null;
};

/**
 * Renders a series (Line, Area, Candlestick, etc.) within a `TimeChart`.
 *
 * This component must be a child of `<TimeChart>` or `<TimeChart.Pane>`, and will automatically
 * attach itself to the correct pane based on context.
 *
 * @typeParam T - The built-in series type (e.g., `"Line"`, `"Area"`, `"Candlestick"`, etc.)
 *
 * @param props.type - The type of series to render.
 * @param props.data - The time-series data to be displayed.
 * @param props.onCreateSeries - Optional callback that receives the underlying `ISeriesApi<T>`.
 * @param props.onSetData - Optional callback fired after `setData()` is called.
 *
 * @see https://tradingview.github.io/lightweight-charts/docs/api/interfaces/ISeriesApi
 * @see https://tradingview.github.io/lightweight-charts/docs/series-types
 */
TimeChart.Series = Series;

const CustomSeries = (props: CustomSeriesProps<Time>) => {
  createSeries(props, useTimeChart(), useContext(PaneContext), (chart, options, paneIdx) =>
    chart.addCustomSeries(props.paneView, options, paneIdx),
  );

  return null;
};

/**
 * A custom series component for the `TimeChart`, used to render data points
 * over time-based X-axis values (e.g., dates and values).
 *
 * @param props.paneView - The required pane view for the custom series -- defines the basic functionality and structure required for creating a custom series view.
 * @param props.data - Time-series data to render (e.g., dates and values).
 * @param props.primitives - Optional [primitives](https://tradingview.github.io/lightweight-charts/docs/plugins/series-primitives) to attach to the series.
 * @param props.onCreateSeries - Callback fired with the internal `ISeriesApi` instance.
 * @param props.onRemoveSeries - Callback fired with the internal `ISeriesApi` instance.
 * @param props.onSetData - Optional callback fired after `setData()` is called.
 *
 * @see https://tradingview.github.io/lightweight-charts/docs/plugins/custom_series
 */
TimeChart.CustomSeries = CustomSeries;

const Tooltip = (props: TooltipRootProps<Time>) => {
  const { chart } = useTimeChart();
  createTooltip(chart, props);
  return null;
};

/**
 * Custom tooltip component for the `TimeChart`.
 *
 * Renders a JSX-based tooltip that displays when hovering over chart data.
 * The tooltip automatically follows the cursor and hides when moving outside the chart bounds.
 *
 * @param props.children - Function that receives tooltip data and returns JSX to render
 * @param props.component - Alternative to children: a component that receives tooltip data as props
 * @param props.offset - Position offset from cursor (default: { x: 8, y: 8 })
 * @param props.fixed - Use fixed positioning for modals/dialogs (default: false)
 * @param props.onShow - Callback when tooltip becomes visible
 * @param props.onHide - Callback when tooltip becomes hidden
 *
 * @example
 * ```tsx
 * <TimeChart>
 *   <TimeChart.Series type="Line" data={data} />
 *   <TimeChart.Tooltip>
 *     {({ time, seriesData }) => (
 *       <div class="tooltip">
 *         <div>Time: {time}</div>
 *         <div>Value: {Array.from(seriesData.values())[0]?.value}</div>
 *       </div>
 *     )}
 *   </TimeChart.Tooltip>
 * </TimeChart>
 * ```
 */
TimeChart.Tooltip = Tooltip;
