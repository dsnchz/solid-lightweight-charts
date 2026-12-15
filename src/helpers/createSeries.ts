import {
  createSeriesMarkers,
  type IChartApiBase,
  type IPaneApi,
  type ISeriesApi,
  type SeriesMarker,
  type SeriesPartialOptionsMap,
  type SeriesType,
} from "lightweight-charts";
import { createEffect, createMemo, createSignal, omit, untrack } from "solid-js";

import type {
  ChartContextType,
  PaneContextType,
  SeriesCommonProps,
  SeriesPrimitive,
} from "../types";
import {
  attachPanePrimitives,
  detachPanePrimitives,
  mergeDefaults,
  throwToBoundary,
} from "./utils";

/** The chart API a series needs from its host: every chart type satisfies it. */
type SeriesHostChart<HorzScaleItem> = Omit<IChartApiBase<HorzScaleItem>, "addSeries">;

/**
 * Adds the series to the chart. Each series component supplies its own (`addSeries` with a
 * built-in definition, or `addCustomSeries` with a pane view); everything else is shared.
 */
type AddSeries<T extends SeriesType, HorzScaleItem, ChartType> = (
  chart: ChartType,
  options: SeriesPartialOptionsMap[T],
  paneIdx: number,
) => ISeriesApi<T, HorzScaleItem>;

/**
 * Props that configure the component rather than the series: everything else is forwarded to
 * Lightweight Charts as series options. `type` and `paneView` choose what `addSeries` creates.
 */
const NON_OPTION_PROPS = new Set<PropertyKey>([
  "type",
  "paneView",
  "data",
  "primitives",
  "markers",
  "onCreateSeries",
  "onRemoveSeries",
  "onSetData",
  "onSetMarkers",
  "onAttachPrimitives",
  "onDetachPrimitives",
]);

type LiveSeries<T extends SeriesType, HorzScaleItem> = {
  readonly api: ISeriesApi<T, HorzScaleItem>;
  readonly pane: IPaneApi<HorzScaleItem> | undefined;
};

/**
 * Manages a series' lifecycle on any Lightweight Charts instance (TimeChart, PriceChart,
 * YieldCurveChart), for built-in and custom series alike: creation and removal, data and
 * markers, series and pane primitives, and options.
 *
 * The series is added once the chart exists and removed when the component is disposed. Data,
 * markers, primitives and options are applied to the live series whenever their props change.
 * A computation error (such as a rejected async `data` prop) goes to the nearest `<Errored>`.
 *
 * @param props - The series component's props
 * @param chartContext - The parent chart's context
 * @param paneContext - The enclosing pane's context (the default pane outside a `Pane`)
 * @param addSeries - Adds the series to the chart
 */
export function createSeries<
  T extends SeriesType,
  HorzScaleItem,
  ChartType extends SeriesHostChart<HorzScaleItem>,
>(
  props: SeriesCommonProps<T, HorzScaleItem>,
  chartContext: ChartContextType<ChartType, HorzScaleItem>,
  paneContext: PaneContextType<HorzScaleItem>,
  addSeries: AddSeries<T, HorzScaleItem, ChartType>,
) {
  const { chart, primitives: chartPrimitives } = chartContext;
  const { paneIdx, panePrimitives } = paneContext;

  const _props = mergeDefaults(
    {
      primitives: [] as SeriesPrimitive<T, HorzScaleItem>[],
      markers: () => [] as SeriesMarker<HorzScaleItem>[],
    },
    props,
  );

  const options = omit(_props, (key) => NON_OPTION_PROPS.has(key)) as SeriesPartialOptionsMap[T];

  const [created, setCreated] = createSignal<LiveSeries<T, HorzScaleItem>>();
  // The live series as an async value: the effects below wait for it instead of handling
  // `undefined`, as children wait for the chart.
  const series = createMemo<LiveSeries<T, HorzScaleItem>>(
    () => created() ?? new Promise<never>(() => {}),
    { ssrSource: "client" },
  );

  // Created once, when the chart exists: a series is never moved or recreated by a prop change.
  createEffect(
    () => chart(),
    (host) => {
      const idx = untrack(paneIdx);
      const api = addSeries(
        host,
        untrack(() => ({ ...options })),
        idx,
      );

      _props.onCreateSeries?.(api, idx);
      setCreated({ api, pane: host.panes()[idx] });

      return () => {
        host.removeSeries(api);
        _props.onRemoveSeries?.(api, untrack(paneIdx));
      };
    },
  );

  createEffect(
    () => {
      const data = _props.data;
      return { api: series().api, data, markers: _props.markers(data) };
    },
    {
      effect: ({ api, data, markers }) => {
        api.setData(data);
        _props.onSetData?.({ chart: chart(), series: api, data });

        createSeriesMarkers(api, markers);
        _props.onSetMarkers?.(markers);
      },
      error: throwToBoundary,
    },
  );

  createEffect(
    () => {
      // Pane 0 takes the chart's primitives; any other pane takes its `Pane`'s primitives.
      const isDefaultPane = paneIdx() === 0;
      return {
        pane: series().pane,
        isDefaultPane,
        primitives: isDefaultPane ? chartPrimitives() : panePrimitives(),
      };
    },
    {
      effect: ({ pane, isDefaultPane, primitives }) => {
        const onAttached = isDefaultPane
          ? chartContext.onChartPrimitivesAttached
          : paneContext.onPanePrimitivesAttached;
        const onDetached = isDefaultPane
          ? chartContext.onChartPrimitivesDetached
          : paneContext.onPanePrimitivesDetached;

        attachPanePrimitives(primitives, pane);
        onAttached(primitives);

        return () => {
          detachPanePrimitives(primitives, pane);
          onDetached(primitives);
        };
      },
      error: throwToBoundary,
    },
  );

  createEffect(() => ({ api: series().api, primitives: _props.primitives }), {
    effect: ({ api, primitives }) => {
      for (const primitive of primitives) {
        api.attachPrimitive(primitive);
      }
      _props.onAttachPrimitives?.(primitives);

      return () => {
        for (const primitive of primitives) {
          api.detachPrimitive(primitive);
        }
        _props.onDetachPrimitives?.(primitives);
      };
    },
    error: throwToBoundary,
  });

  createEffect(
    // Spreading reads (and so tracks) every option prop.
    () => ({ api: series().api, options: { ...options } }),
    {
      effect: ({ api, options }) => {
        api.applyOptions(options);
      },
      error: throwToBoundary,
    },
  );
}
