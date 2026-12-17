---
"@dschz/solid-lightweight-charts": major
---

Solid 2.0. This release requires `solid-js` ^2.0.0, `@solidjs/web` ^2.0.0 and `lightweight-charts` ^5.4.0 (all peer dependencies); 0.4.x stays the Solid 1 line. The component API is unchanged: `TimeChart`, `PriceChart` and `YieldCurveChart` with `.Series`, `.CustomSeries`, `.Pane` and `.Tooltip`, the same props and callbacks, and the same type inference from `type`.

- Children of a chart mount immediately, inside a `<Loading>` boundary the chart provides, and wait for the chart only where they use it. Series, panes and tooltips always see a created chart (never `undefined`).
- Async data works: a series' `data` can come from an async memo. The chart and the series are created at once and the data is applied when it resolves; a refetch keeps the current data until the new data lands.
- A rejected async prop goes to the nearest `<Errored>` boundary.
- `onClick`, `onDblClick` and `onCrosshairMove` are reactive: changing the handler unsubscribes the old one and subscribes the new one (they were read once, at mount).
- `Tooltip` content renders under the chart's owner, so context from the app (theme, i18n, stores) is available inside it.
- `Pane` exposes Lightweight Charts 5.4's pane options as props: `stretchFactor`, `visible` and `preserveEmptyPane`.
- Panes stack in the order their `Pane` components appear in JSX, including Panes that mount later (inside `<Show>`, say), which are inserted in place. Before, a pane was created by its first series, so panes followed the order series happened to be created in: two Panes could share a pane or swap places, and a series added after an earlier pane was removed could land in a new pane.
- A `Pane` keeps its pane while it is mounted: with no series the pane is hidden (unless `preserveEmptyPane`), so `chart.panes()` includes it, and it shows again in the same place when a series is added. It is removed when the `Pane` unmounts.
- `index` orders panes explicitly: Panes with an `index` are sorted by it among themselves, Panes with the same `index` share one pane, and `0` is the chart's default pane (a `Pane` there can set its options and primitives).
- Pane primitives are attached to the pane, once, by the chart (`primitives`) or the `Pane`: no longer once per series, so they stay attached when one of the pane's series is removed, attach to panes without series, and `onAttachPrimitives`/`onPrimitivesAttached` fire once per change.
- Markers: each series keeps one markers plugin and updates it in place. Before, every change to a series' data or markers attached another plugin. New `markersOptions` prop for Lightweight Charts' marker options (`zOrder`, `autoScale`).
- `onCreateSeries` and `onRemoveSeries` report the index of the pane the series is actually in.
- The chart `ref` prop takes any Solid ref: a variable (`ref={el}`), a callback, or an array of them (it was typed as a callback only).
- `Tooltip` `seriesData` values are typed on the chart's horizontal scale (`MouseEventParams<HorzScaleItem>["seriesData"]`): on `PriceChart` and `YieldCurveChart` their `time` is a `number`, not a `Time`.
- `Tooltip` `offset` with one axis (`offset={{ x: 20 }}`) keeps the documented 8px default for the other axis (it fell back to 10px).
- An explicit `undefined` prop still falls back to its default (`primitives={show() ? [p] : undefined}` behaves as if omitted).
- Package: a `solid` export condition ships a JSX-preserved build, so Solid-aware bundlers (SolidStart, `@solidjs/vite-plugin`) compile it for their own target. JSR now publishes the compiled build instead of `.tsx` source, which JSR does not compile.
- Package: ships `llms.txt`, an API cheatsheet for coding agents.
