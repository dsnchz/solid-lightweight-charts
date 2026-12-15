import { isServer } from "@solidjs/web";
import type { IPaneApi } from "lightweight-charts";
import { type Accessor, createEffect, createSignal, onCleanup, untrack } from "solid-js";

import type { PaneContextType, PanePrimitive, PaneProps, SeriesHostChart } from "../types";
import { createPanePrimitivesEffect, mergeDefaults } from "./utils";

/** One mounted `Pane` component. */
type Member = {
  /** An empty text node the Pane renders, whose place in the DOM is the Pane's place in JSX. */
  readonly marker: Node | undefined;
  readonly visible: Accessor<boolean>;
  readonly preserveEmptyPane: Accessor<boolean>;
};

/** A Lightweight Charts pane and the `Pane` components that render into it. */
type PaneGroup<HorzScaleItem> = {
  /** The Panes' `index`, or a key of its own for a Pane without one. */
  readonly key: number | symbol;
  readonly chart: SeriesHostChart<HorzScaleItem>;
  readonly pane: IPaneApi<HorzScaleItem>;
  /** Added for the group (and so hidden while empty and removed with it); not the default pane. */
  readonly owned: boolean;
  readonly members: Set<Member>;
  seriesCount: number;
};

type Layout<HorzScaleItem> = Map<number | symbol, PaneGroup<HorzScaleItem>>;

// One layout per chart instance: the Panes rendering into it, whichever component created them.
const layouts = new WeakMap<object, Layout<unknown>>();

const layoutOf = <HorzScaleItem>(chart: SeriesHostChart<HorzScaleItem>) => {
  let layout = layouts.get(chart) as Layout<HorzScaleItem> | undefined;
  if (!layout) {
    layout = new Map();
    layouts.set(chart, layout as Layout<unknown>);
  }
  return layout;
};

const precedes = (a: Node, b: Node) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** The group's first Pane in document order, or `undefined` if none is in the document. */
const firstMarker = <HorzScaleItem>(group: PaneGroup<HorzScaleItem>) => {
  let first: Node | undefined;
  for (const { marker } of group.members) {
    if (marker?.isConnected && (!first || precedes(marker, first))) first = marker;
  }
  return first;
};

/**
 * Puts the chart's Pane-owned panes in order: the order their Panes appear in JSX, except that
 * panes with an explicit `index` are sorted by it among themselves. Only Pane-owned panes move,
 * within the positions they already hold, so panes added outside the library keep their places.
 */
const arrange = <HorzScaleItem>(layout: Layout<HorzScaleItem>) => {
  const groups = [...layout.values()].filter((group) => group.owned);
  const markers = new Map(groups.map((group) => [group, firstMarker(group)]));

  // Panes not in the document (none should be, once effects run) keep their current order, last.
  const byJsx = [...groups].sort((a, b) => {
    const [ma, mb] = [markers.get(a), markers.get(b)];
    if (ma && mb) return precedes(ma, mb) ? -1 : 1;
    if (ma || mb) return ma ? -1 : 1;
    return a.pane.paneIndex() - b.pane.paneIndex();
  });

  const indexed = byJsx
    .filter((group) => typeof group.key === "number")
    .sort((a, b) => (a.key as number) - (b.key as number));
  let next = 0;
  const desired = byJsx.map((group) => (typeof group.key === "number" ? indexed[next++]! : group));

  desired.forEach((group, i) => {
    // Each group moves up to the first position the groups not yet placed hold. Swapping
    // neighbours rather than `moveTo`: `moveTo` rejects a pane added in the same update.
    const target = Math.min(...desired.slice(i).map(({ pane }) => pane.paneIndex()));
    for (let at = group.pane.paneIndex(); at > target; at--) group.chart.swapPanes(at, at - 1);
  });
};

/** Shows the group's pane unless a Pane hides it, or it is empty and no Pane preserves it. */
const refreshVisibility = <HorzScaleItem>(group: PaneGroup<HorzScaleItem>) => {
  const members = [...group.members];
  if (members.length === 0) return;

  const empty = group.owned && group.seriesCount === 0;
  const visible =
    members.every((member) => untrack(member.visible)) &&
    (!empty || members.some((member) => untrack(member.preserveEmptyPane)));

  group.pane.setVisible(visible);
};

const join = <HorzScaleItem>(
  chart: SeriesHostChart<HorzScaleItem>,
  key: number | symbol,
  member: Member,
) => {
  const layout = layoutOf(chart);
  let group = layout.get(key);

  if (!group) {
    const isDefaultPane = key === 0;
    group = {
      key,
      chart,
      // Preserved, so Lightweight Charts never drops it: the group decides when it goes.
      pane: isDefaultPane ? chart.panes()[0]! : chart.addPane(true),
      owned: !isDefaultPane,
      members: new Set(),
      seriesCount: 0,
    };
    layout.set(key, group);
  }

  group.members.add(member);
  arrange(layout);
  return group;
};

const leave = <HorzScaleItem>(group: PaneGroup<HorzScaleItem>, member: Member) => {
  const layout = layoutOf(group.chart);
  group.members.delete(member);

  if (group.members.size > 0) {
    arrange(layout);
    refreshVisibility(group);
    return;
  }

  layout.delete(group.key);

  if (group.owned && group.pane.getSeries().length === 0) {
    group.chart.removePane(group.pane.paneIndex());
    return;
  }

  // The pane outlives its Panes (the default pane, or series added to it outside the library):
  // shown, and for an added pane, dropped by Lightweight Charts with its last series.
  group.pane.setVisible(true);
  if (group.owned) group.pane.setPreserveEmptyPane(false);
};

/**
 * The context for series outside any `Pane`: they go to the chart's default pane.
 */
export const defaultPaneContext = <HorzScaleItem>(): PaneContextType<HorzScaleItem> => ({
  resolvePane: (chart) => chart.panes()[0]!,
  onSeriesAdded: () => {},
  onSeriesRemoved: () => {},
});

/**
 * Manages a `Pane` component's Lightweight Charts pane, for any chart type. Returns the context
 * for its series and the marker node the Pane must render (where it appears in JSX).
 *
 * Once the chart exists, the Pane joins its pane: its own, or the one shared by every Pane with
 * the same `index` (`0` is the chart's default pane). Panes stack in JSX order, or by `index`
 * among indexed Panes, including Panes that mount later. A pane lives as long as one of its Panes
 * is mounted: while it has no series it is hidden (unless `preserveEmptyPane`), so it keeps its
 * place for its next series. `stretchFactor`, `visible` and `primitives` are applied whenever
 * they change.
 *
 * @param props - The Pane component's props
 * @param chart - The parent chart (waits until the chart exists)
 */
export function createPane<HorzScaleItem>(
  props: PaneProps<HorzScaleItem>,
  chart: Accessor<SeriesHostChart<HorzScaleItem>>,
) {
  const _props = mergeDefaults(
    {
      primitives: [] as PanePrimitive<HorzScaleItem>[],
      visible: true,
      preserveEmptyPane: false,
    },
    props,
  );

  const member: Member = {
    marker: isServer ? undefined : document.createTextNode(""),
    visible: () => _props.visible,
    preserveEmptyPane: () => _props.preserveEmptyPane,
  };
  // Which pane a Pane renders into is fixed when it mounts.
  const key = untrack(() => _props.index) ?? Symbol("pane");

  // `group` is read by series as they are created, in the same flush that sets it; the signal
  // drives this Pane's effects.
  let group: PaneGroup<HorzScaleItem> | undefined;
  const [joined, setJoined] = createSignal<PaneGroup<HorzScaleItem>>();

  const resolvePane = (host: SeriesHostChart<HorzScaleItem>) => {
    if (!group) {
      group = join(host, key, member);
      setJoined(group);
    }
    return group.pane;
  };

  createEffect(
    () => chart(),
    (host) => {
      resolvePane(host);
    },
  );

  createEffect(
    () => ({ group: joined(), stretchFactor: _props.stretchFactor }),
    ({ group, stretchFactor }) => {
      if (group && stretchFactor !== undefined) group.pane.setStretchFactor(stretchFactor);
    },
  );

  createEffect(
    () => ({
      group: joined(),
      visible: _props.visible,
      preserveEmptyPane: _props.preserveEmptyPane,
    }),
    ({ group }) => {
      if (group) refreshVisibility(group);
    },
  );

  createPanePrimitivesEffect(
    () => joined()?.pane,
    () => _props.primitives,
    (primitives) => _props.onAttachPrimitives?.(primitives),
    (primitives) => _props.onDetachPrimitives?.(primitives),
  );

  onCleanup(() => {
    if (group) leave(group, member);
  });

  const context: PaneContextType<HorzScaleItem> = {
    resolvePane,
    onSeriesAdded: () => {
      group!.seriesCount++;
      refreshVisibility(group!);
    },
    onSeriesRemoved: () => {
      group!.seriesCount--;
      refreshVisibility(group!);
    },
  };

  return { context, marker: member.marker };
}
