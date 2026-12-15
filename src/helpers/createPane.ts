import type { IPaneApi } from "lightweight-charts";
import { type Accessor, createEffect, createSignal, onCleanup } from "solid-js";

import type { PaneContextType, PanePrimitive, PaneProps, SeriesHostChart } from "../types";
import { mergeDefaults } from "./utils";

type HeldPane<HorzScaleItem> = {
  readonly chart: SeriesHostChart<HorzScaleItem>;
  readonly pane: IPaneApi<HorzScaleItem>;
  /** Whether this Pane added the pane (and so hides it while empty and removes it on unmount). */
  readonly owned: boolean;
};

/**
 * The context for series outside any `Pane`: they go to the chart's default pane.
 */
export const defaultPaneContext = <HorzScaleItem>(): PaneContextType<HorzScaleItem> => ({
  isDefaultPane: true,
  resolvePane: (chart) => chart.panes()[0]!,
  onSeriesAdded: () => {},
  onSeriesRemoved: () => {},
  panePrimitives: () => [],
  onPanePrimitivesAttached: () => {},
  onPanePrimitivesDetached: () => {},
});

/**
 * Manages a `Pane` component's Lightweight Charts pane, for any chart type, and returns the
 * context its series use.
 *
 * The Pane adds its pane once the chart exists, so panes stack in the order their `Pane`
 * components appear, whatever order their series are created in. It keeps the pane for as long as
 * it is mounted: Lightweight Charts would drop a pane when its last series goes and add a new one
 * at the bottom for the next, so instead the Pane hides its pane while it is empty (unless
 * `preserveEmptyPane`), and removes it on unmount. `stretchFactor` and `visible` are applied to
 * the pane whenever they change.
 *
 * @param props - The Pane component's props
 * @param chart - The parent chart (waits until the chart exists)
 */
export function createPane<HorzScaleItem>(
  props: PaneProps<HorzScaleItem>,
  chart: Accessor<SeriesHostChart<HorzScaleItem>>,
): PaneContextType<HorzScaleItem> {
  const _props = mergeDefaults(
    {
      primitives: [] as PanePrimitive<HorzScaleItem>[],
      visible: true,
      preserveEmptyPane: false,
    },
    props,
  );

  // `held` is read by series as they are created, in the same flush that sets it; the signal
  // drives this Pane's effects.
  let held: HeldPane<HorzScaleItem> | undefined;
  const [heldPane, setHeldPane] = createSignal<HeldPane<HorzScaleItem>>();
  const [seriesCount, setSeriesCount] = createSignal(0);

  const resolvePane = (host: SeriesHostChart<HorzScaleItem>) => {
    if (!held) {
      const existing = _props.index === undefined ? undefined : host.panes()[_props.index];
      held = existing
        ? { chart: host, pane: existing, owned: false }
        : // Preserved, so Lightweight Charts never drops it: this Pane decides when it goes.
          { chart: host, pane: host.addPane(true), owned: true };
      setHeldPane(held);
    }
    return held.pane;
  };

  createEffect(
    () => chart(),
    (host) => {
      resolvePane(host);
    },
  );

  createEffect(
    () => ({ held: heldPane(), stretchFactor: _props.stretchFactor }),
    ({ held, stretchFactor }) => {
      if (held && stretchFactor !== undefined) held.pane.setStretchFactor(stretchFactor);
    },
  );

  createEffect(
    () => {
      const held = heldPane();
      const isEmpty = seriesCount() === 0;
      return {
        held,
        visible: _props.visible && !(held?.owned && isEmpty && !_props.preserveEmptyPane),
      };
    },
    ({ held, visible }) => {
      held?.pane.setVisible(visible);
    },
  );

  onCleanup(() => {
    if (!held?.owned) return;

    if (held.pane.getSeries().length === 0) {
      held.chart.removePane(held.pane.paneIndex());
    } else {
      // Its series are still being removed: the last one's removal takes the pane with it.
      held.pane.setPreserveEmptyPane(false);
    }
  });

  return {
    isDefaultPane: _props.index === 0,
    resolvePane,
    onSeriesAdded: () => setSeriesCount((count) => count + 1),
    onSeriesRemoved: () => setSeriesCount((count) => count - 1),
    panePrimitives: () => _props.primitives,
    onPanePrimitivesAttached: (primitives) => _props.onAttachPrimitives?.(primitives),
    onPanePrimitivesDetached: (primitives) => _props.onDetachPrimitives?.(primitives),
  };
}
