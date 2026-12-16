import { type JSX, render } from "@solidjs/web";
import type { MouseEventParams } from "lightweight-charts";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  getOwner,
  runWithOwner,
  Show,
} from "solid-js";

import type { TooltipChartApi, TooltipProps, TooltipRootProps } from "../types";
import { mergeDefaults } from "./utils";

const DEFAULT_OFFSET = { x: 8, y: 8 };

/**
 * Creates a tooltip for any Lightweight Charts instance.
 *
 * This hook handles all tooltip lifecycle, positioning, and rendering logic.
 * It can be used with TimeChart, PriceChart, YieldCurveChart, or any custom chart type.
 *
 * The generic constraint ensures the chart has the required methods (chartElement,
 * subscribeCrosshairMove, unsubscribeCrosshairMove), but the full ChartType is preserved
 * and passed through to the tooltip render props, giving users access to the complete chart API.
 *
 * @param chart - Accessor function that returns the chart instance
 * @param props - Tooltip configuration props
 *
 * @example
 * ```tsx
 * const Tooltip = (props: TooltipProps<Time, IChartApi>) => {
 *   const { chart } = useTimeChart();
 *   createTooltip(chart, props);
 *   return null;
 * };
 * ```
 */
export function createTooltip<HorzScaleItem>(
  chart: Accessor<TooltipChartApi<HorzScaleItem>>,
  props: TooltipRootProps<HorzScaleItem>,
) {
  const _props = mergeDefaults(
    {
      id: "solid-lwc-tooltip-root",
      style: {} as JSX.CSSProperties,
      zIndex: 20,
      fixed: false,
      offset: DEFAULT_OFFSET,
    },
    props,
  );

  let tooltipRoot!: HTMLDivElement;
  // The tooltip mounts under this owner: an effect's apply phase has none of its own, and this
  // one carries the app's context to the tooltip content.
  const owner = getOwner();

  const [visible, setVisible] = createSignal(false);
  // Unset until the crosshair first enters the chart; the tooltip renders only once it is set.
  const [tooltipProps, setTooltipProps] = createSignal<TooltipProps<HorzScaleItem>>();

  const onCrosshairMove = (param: MouseEventParams<HorzScaleItem>) => {
    const container = chart().chartElement();

    const outOfBounds =
      !param.point ||
      !param.time ||
      param.point.x < 0 ||
      param.point.y < 0 ||
      param.point.x > container.clientWidth ||
      param.point.y > container.clientHeight;

    if (outOfBounds) {
      setVisible(false);
      _props.onHide?.();
      return;
    }

    // Solid batches these writes: the tooltip never renders with stale props.
    setVisible(true);

    // At this point, we know point and time are defined due to the out-of-bounds check above
    setTooltipProps({
      chart: chart(),
      seriesData: param.seriesData,
      point: param.point!,
      time: param.time!,
    });

    _props.onShow?.();
  };

  const TooltipRoot = (rootProps: { readonly data: TooltipProps<HorzScaleItem> }) => {
    const tooltipPosition = createMemo(() => {
      // An axis left out of `offset` keeps its default.
      let left = rootProps.data.point.x + (_props.offset.x ?? DEFAULT_OFFSET.x);
      let top = rootProps.data.point.y + (_props.offset.y ?? DEFAULT_OFFSET.y);

      // For fixed positioning, convert chart-relative coords to viewport coords
      if (_props.fixed) {
        const chartRect = rootProps.data.chart.chartElement().getBoundingClientRect();
        left += chartRect.left;
        top += chartRect.top;
      }

      return _props.onPositionCalculated?.({ left, top }) ?? { left, top };
    });

    return (
      <div
        ref={(el) => (tooltipRoot = el)}
        id={_props.id}
        class={_props.class}
        style={{
          position: _props.fixed ? "fixed" : "absolute",
          "pointer-events": "none",
          "z-index": _props.zIndex,
          left: `${tooltipPosition().left}px`,
          top: `${tooltipPosition().top}px`,
          ..._props.style,
        }}
      >
        {_props.component
          ? (() => {
              const Component = _props.component;
              return <Component {...rootProps.data} />;
            })()
          : _props.children?.(rootProps.data)}
      </div>
    );
  };

  // Mounted into the chart's own element once the chart exists.
  createEffect(
    () => chart(),
    (instance) => {
      instance.subscribeCrosshairMove(onCrosshairMove);
      const dispose = runWithOwner(owner, () =>
        render(
          () => (
            <Show when={visible() ? tooltipProps() : undefined}>
              {(data) => <TooltipRoot data={data()} />}
            </Show>
          ),
          instance.chartElement(),
        ),
      );

      return () => {
        instance.unsubscribeCrosshairMove(onCrosshairMove);
        dispose();
        tooltipRoot?.remove();
      };
    },
  );
}
