import type { JSX } from "@solidjs/web";
import {
  createYieldCurveChart,
  type ISeriesApi,
  type IYieldCurveChartApi,
  type SeriesDefinition,
  type YieldCurveSeriesType,
} from "lightweight-charts";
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
// `useYieldCurveChart` can throw the library's.
const YieldCurveChartContext = createContext<ChartContextType<IYieldCurveChartApi, number> | null>(
  null,
);

export const useYieldCurveChart = () => {
  const ctx = useContext(YieldCurveChartContext);

  if (!ctx) {
    throw new Error("[solid-lightweight-charts] No parent YieldCurveChart component found!");
  }

  return ctx;
};

type YieldCurveChartOptions = NonNullable<Parameters<typeof createYieldCurveChart>[1]>;

/**
 * Props for the `YieldCurveChart` component, extending Lightweight Charts'
 * `createYieldCurveChart` configuration with chart lifecycle hooks.
 *
 * @property ref - Optional ref to the chart container (a variable, a callback, or an array of them).
 * @property onCreateChart - Callback invoked after the chart instance is created.
 * @property onResize - Callback triggered when the chart is manually resized (if `autoSize: false`).
 */
type YieldCurveChartProps = ChartCommonProps<IYieldCurveChartApi, number> & YieldCurveChartOptions;

/**
 * A SolidJS wrapper component for rendering yield curve charts using
 * TradingView's `createYieldCurveChart` API.
 *
 * Yield curve charts are specifically designed for plotting interest rate curves
 * over time-to-maturity durations. The X-axis is treated as a duration (not a date),
 * and grid/crosshair rendering behavior differs from time- and price-based charts.
 *
 * - Horizontal scale is linear and represents time durations (e.g., months)
 * - Whitespace gaps are not considered for crosshairs and grid lines
 * - Supports vertical panes and multiple overlayed series
 *
 * @example
 * ```tsx
 * <YieldCurveChart>
 *   <YieldCurveChart.Series type="Line" data={...} />
 *   <YieldCurveChart.Pane>
 *     <YieldCurveChart.Series type="Area" data={...} />
 *   </YieldCurveChart.Pane>
 * </YieldCurveChart>
 * ```
 *
 * @param props - Configuration and lifecycle hooks for the chart instance.
 */
export const YieldCurveChart = (props: ParentProps<YieldCurveChartProps>): JSX.Element => {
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
  const [instance, setInstance] = createSignal<ChartWithPaneState<IYieldCurveChartApi>>();
  // Children read it through `chart`, which waits for the chart (Solid 2's async model) instead of
  // returning `undefined`. Client-only: on the server it stays pending.
  const chart = createMemo<ChartWithPaneState<IYieldCurveChartApi>>(
    () => instance() ?? new Promise<never>(() => {}),
    {
      ssrSource: "client",
    },
  );

  onSettled(() => {
    applyRef(_props.ref, chartContainer);

    const created = createYieldCurveChart(chartContainer, {
      ...chartOptions,
    }) as ChartWithPaneState<IYieldCurveChartApi>;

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
      <YieldCurveChartContext
        value={{ chart, primitives, onChartPrimitivesAttached, onChartPrimitivesDetached }}
      >
        {/* Children that read the chart wait for it here. Without this boundary their wait would
          reach a <Loading> above the chart, whose fallback would replace the chart's container,
          and the chart could never be created. */}
        <Loading>{_props.children}</Loading>
      </YieldCurveChartContext>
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
  const { chart } = useYieldCurveChart();

  const _props = mergeDefaults(
    {
      primitives: [] as PanePrimitive<number>[],
    },
    props,
  );

  const paneIdx = createMemo(
    () => _props.index ?? (chart() as ChartWithPaneState<IYieldCurveChartApi>).__getNextPaneIndex(),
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
 * A vertical pane for the `YieldCurveChart`, used to stack series with separate Y-axes.
 *
 * Pane index `0` is reserved for the default pane. If `index` is omitted,
 * a unique index will be assigned automatically and incremented within the current chart instance.
 *
 * @example
 * ```tsx
 * <YieldCurveChart.Pane>
 *   <YieldCurveChart.Series type="Histogram" data={...} />
 * </YieldCurveChart.Pane>
 * ```
 *
 * @param props.index - Optional explicit pane index.
 */
YieldCurveChart.Pane = Pane;

const Series = <T extends YieldCurveSeriesType>(props: SeriesProps<T, number>) => {
  createSeries(
    props,
    useYieldCurveChart(),
    useContext(PaneContext),
    (chart, options, paneIdx) =>
      chart.addSeries(
        SERIES_DEFINITION_MAP[props.type] as SeriesDefinition<YieldCurveSeriesType>,
        options,
        paneIdx,
      ) as ISeriesApi<T, number>,
  );

  return null;
};

/**
 * A series component for the `YieldCurveChart`, used to render data points
 * over duration-based X-axis values (e.g., months to maturity).
 *
 * This component attaches the series to the current pane context (default or custom).
 * All series use a numeric X-axis rather than date-based timestamps.
 *
 * @typeParam T - The supported series type for yield curve charts.
 *
 * @param props.type - Series type (e.g., `"Line"`, `"Area"`).
 * @param props.data - Numeric X-axis data to render (e.g., durations and values).
 * @param props.primitives - Optional [primitives](https://tradingview.github.io/lightweight-charts/docs/plugins/series-primitives) to attach to the series.
 * @param props.onCreateSeries - Callback fired with the internal `ISeriesApi` instance.
 * @param props.onRemoveSeries - Callback fired with the internal `ISeriesApi` instance.
 * @param props.onSetData - Optional callback fired after `setData()` is called.
 *
 * @see https://tradingview.github.io/lightweight-charts/docs/api/interfaces/IYieldCurveChartApi
 */
YieldCurveChart.Series = Series;

const CustomSeries = (props: CustomSeriesProps<number>) => {
  createSeries(props, useYieldCurveChart(), useContext(PaneContext), (chart, options, paneIdx) =>
    chart.addCustomSeries(props.paneView, options, paneIdx),
  );

  return null;
};

/**
 * A custom series component for the `YieldCurveChart`, used to render data points
 * over duration-based X-axis values (e.g., months to maturity).
 *
 * @param props.paneView - The required pane view for the custom series -- defines the basic functionality and structure required for creating a custom series view..
 * @param props.data - Numeric X-axis data to render (e.g., durations and values).
 * @param props.primitives - Optional [primitives](https://tradingview.github.io/lightweight-charts/docs/plugins/series-primitives) to attach to the series.
 * @param props.onCreateSeries - Callback fired with the internal `ISeriesApi` instance.
 * @param props.onRemoveSeries - Callback fired with the internal `ISeriesApi` instance.
 * @param props.onSetData - Optional callback fired after `setData()` is called.
 *
 * @see https://tradingview.github.io/lightweight-charts/docs/plugins/custom_series
 */
YieldCurveChart.CustomSeries = CustomSeries;

const Tooltip = (props: TooltipRootProps<number>) => {
  const { chart } = useYieldCurveChart();
  createTooltip(chart, props);
  return null;
};

/**
 * Custom tooltip component for the `YieldCurveChart`.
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
 * <YieldCurveChart>
 *   <YieldCurveChart.Series type="Line" data={data} />
 *   <YieldCurveChart.Tooltip>
 *     {({ time, seriesData }) => (
 *       <div class="tooltip">
 *         <div>Maturity: {time} months</div>
 *         <div>Yield: {Array.from(seriesData.values())[0]?.value}%</div>
 *       </div>
 *     )}
 *   </YieldCurveChart.Tooltip>
 * </YieldCurveChart>
 * ```
 */
YieldCurveChart.Tooltip = Tooltip;
