import type { JSX } from "@solidjs/web";
import { createOptionsChart, type ISeriesApi } from "lightweight-charts";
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
  IOptionsChartApi,
  PaneContextType,
  PanePrimitive,
  PaneProps,
  SeriesProps,
  TooltipRootProps,
} from "../types";

// A `null` default, not none: a default-less context throws Solid's own error before
// `usePriceChart` can throw the library's.
const PriceChartContext = createContext<ChartContextType<IOptionsChartApi, number> | null>(null);

export const usePriceChart = () => {
  const ctx = useContext(PriceChartContext);

  if (!ctx) {
    throw new Error("[solid-lightweight-charts] No parent PriceChart component found!");
  }

  return ctx;
};

type OptionsChartOptions = NonNullable<Parameters<typeof createOptionsChart>[1]>;

/**
 * Props for `PriceChart`, extending standard Lightweight Charts options
 * used in the `createOptionsChart` API.
 *
 * Includes chart lifecycle callbacks and responsive sizing behavior.
 *
 * @property ref - Optional ref to the chart container (a variable, a callback, or an array of them)
 * @property onCreateChart - Callback invoked with the chart instance after creation
 * @property onResize - Callback triggered on manual resize (only if `autoSize: false`)
 */
type OptionsChartProps = ChartCommonProps<IOptionsChartApi, number> & OptionsChartOptions;

/**
 * A SolidJS wrapper component for rendering horizontally price-scaled charts using
 * TradingView's `createOptionsChart` API.
 *
 * This chart is ideal for visualizing non-time-based data like:
 * - Option chains (e.g., time-to-expiry as X-axis)
 * - Custom indicators with numeric axes
 * - Static or synthetic data where time is not the primary domain
 *
 * Supports panes, series, and both auto-sized and fixed dimensions.
 *
 * @example
 * ```tsx
 * <PriceChart>
 *   <PriceChart.Series type="Line" data={...} />
 *   <PriceChart.Pane>
 *     <PriceChart.Series type="Histogram" data={...} />
 *   </PriceChart.Pane>
 * </PriceChart>
 * ```
 *
 * @param props - Options chart configuration and lifecycle hooks.
 */
export const PriceChart = (props: ParentProps<OptionsChartProps>): JSX.Element => {
  let chartContainer!: HTMLDivElement;

  const _props = mergeDefaults(
    {
      autoSize: true,
      width: 0,
      height: 0,
      forceRepaintOnResize: false,
      primitives: [] as PanePrimitive<number>[],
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
  const [instance, setInstance] = createSignal<ChartWithPaneState<IOptionsChartApi>>();
  // Children read it through `chart`, which waits for the chart (Solid 2's async model) instead of
  // returning `undefined`. Client-only: on the server it stays pending.
  const chart = createMemo<ChartWithPaneState<IOptionsChartApi>>(
    () => instance() ?? new Promise<never>(() => {}),
    {
      ssrSource: "client",
    },
  );

  onSettled(() => {
    applyRef(_props.ref, chartContainer);

    const created = createOptionsChart(chartContainer, {
      ...chartOptions,
    }) as ChartWithPaneState<IOptionsChartApi>;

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

  const onChartPrimitivesAttached = (primitives: PanePrimitive<number>[]) => {
    _props.onPrimitivesAttached?.(primitives);
  };
  const onChartPrimitivesDetached = (primitives: PanePrimitive<number>[]) => {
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
      <PriceChartContext
        value={{ chart, primitives, onChartPrimitivesAttached, onChartPrimitivesDetached }}
      >
        {/* Children that read the chart wait for it here. Without this boundary their wait would
          reach a <Loading> above the chart, whose fallback would replace the chart's container,
          and the chart could never be created. */}
        <Loading>{_props.children}</Loading>
      </PriceChartContext>
    </>
  );
};

const PaneContext = createContext<PaneContextType<number>>({
  paneIdx: () => 0,
  panePrimitives: () => [],
  onPanePrimitivesAttached: () => {},
  onPanePrimitivesDetached: () => {},
});

const Pane = (props: PaneProps<number>) => {
  const { chart } = usePriceChart();

  const _props = mergeDefaults(
    {
      primitives: [] as PanePrimitive<number>[],
    },
    props,
  );

  const paneIdx = createMemo(
    () => _props.index ?? (chart() as ChartWithPaneState<IOptionsChartApi>).__getNextPaneIndex(),
  );
  const panePrimitives = () => _props.primitives;

  const onPanePrimitivesAttached = (primitives: PanePrimitive<number>[]) => {
    _props.onAttachPrimitives?.(primitives);
  };

  const onPanePrimitivesDetached = (primitives: PanePrimitive<number>[]) => {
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
 * Defines a vertical pane within a `PriceChart`.
 *
 * If `index` is not provided, it will automatically increment the pane index per chart instance,
 * starting from `1`. The default pane index is `0`.
 *
 * Each pane receives its own Y-axis and is stacked vertically within the chart layout.
 *
 * @example
 * ```tsx
 * <PriceChart.Pane>
 *   <PriceChart.Series type="Histogram" data={...} />
 * </PriceChart.Pane>
 * ```
 *
 * @param props.index - Optional pane index (auto-assigned if omitted)
 */
PriceChart.Pane = Pane;

const Series = <T extends BuiltInSeriesType>(props: SeriesProps<T, number>) => {
  createSeries(
    props,
    usePriceChart(),
    useContext(PaneContext),
    (chart, options, paneIdx) =>
      chart.addSeries(SERIES_DEFINITION_MAP[props.type], options, paneIdx) as ISeriesApi<T, number>,
  );

  return null;
};

/**
 * Renders a specific series (e.g., Line, Histogram, Area) into a `PriceChart` instance.
 * The series X-axis is price/numeric-based instead of time.
 *
 * This component reads the active pane index from context and attaches itself accordingly.
 *
 * @typeParam T - Series type (e.g., `"Line"`, `"Area"`, `"Candlestick"`, etc.)
 *
 * @param props.type - Type of series to add.
 * @param props.data - Numeric X-axis data to plot.
 * @param props.onCreateSeries - Optional callback when the underlying `ISeriesApi` is created.
 * @param props.onSetData - Optional callback triggered after setting the data.
 *
 * @see https://tradingview.github.io/lightweight-charts/docs/api/interfaces/IOptionsChartApi
 */
PriceChart.Series = Series;

const CustomSeries = (props: CustomSeriesProps<number>) => {
  createSeries(props, usePriceChart(), useContext(PaneContext), (chart, options, paneIdx) =>
    chart.addCustomSeries(props.paneView, options, paneIdx),
  );

  return null;
};

/**
 * A custom series component for the `PriceChart`, used to render data points
 * over price-based X-axis values (e.g., prices and values).
 *
 * @param props.paneView - The required pane view for the custom series -- defines the basic functionality and structure required for creating a custom series view.
 * @param props.data - Numeric X-axis data to render (e.g., prices and values).
 * @param props.primitives - Optional [primitives](https://tradingview.github.io/lightweight-charts/docs/plugins/series-primitives) to attach to the series.
 * @param props.onCreateSeries - Callback fired with the internal `ISeriesApi` instance.
 * @param props.onRemoveSeries - Callback fired with the internal `ISeriesApi` instance.
 * @param props.onSetData - Optional callback fired after `setData()` is called.
 *
 * @see https://tradingview.github.io/lightweight-charts/docs/plugins/custom_series
 */
PriceChart.CustomSeries = CustomSeries;

const Tooltip = (props: TooltipRootProps<number>) => {
  const { chart } = usePriceChart();
  createTooltip(chart, props);
  return null;
};

/**
 * Custom tooltip component for the `PriceChart`.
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
 * <PriceChart>
 *   <PriceChart.Series type="Line" data={data} />
 *   <PriceChart.Tooltip>
 *     {({ time, seriesData }) => (
 *       <div class="tooltip">
 *         <div>Price: {time}</div>
 *         <div>Value: {Array.from(seriesData.values())[0]?.value}</div>
 *       </div>
 *     )}
 *   </PriceChart.Tooltip>
 * </PriceChart>
 * ```
 */
PriceChart.Tooltip = Tooltip;
