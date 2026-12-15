---
"@dschz/solid-lightweight-charts": major
---

Solid 2.0. This release requires `solid-js` ^2.0.0 and `@solidjs/web` ^2.0.0 (both peer dependencies); 0.4.x stays the Solid 1 line. The component API is unchanged: `TimeChart`, `PriceChart` and `YieldCurveChart` with `.Series`, `.CustomSeries`, `.Pane` and `.Tooltip`, the same props and callbacks, and the same type inference from `type`.

- Children of a chart mount immediately, inside a `<Loading>` boundary the chart provides, and wait for the chart only where they use it. Series, panes and tooltips always see a created chart (never `undefined`).
- Async data works: a series' `data` can come from an async memo. The chart and the series are created at once and the data is applied when it resolves; a refetch keeps the current data until the new data lands.
- A rejected async prop goes to the nearest `<Errored>` boundary.
- `onClick`, `onDblClick` and `onCrosshairMove` are reactive: changing the handler unsubscribes the old one and subscribes the new one (they were read once, at mount).
- `Tooltip` content renders under the chart's owner, so context from the app (theme, i18n, stores) is available inside it.
- The chart `ref` prop takes any Solid ref: a variable (`ref={el}`), a callback, or an array of them (it was typed as a callback only).
- `Tooltip` `seriesData` values are typed on the chart's horizontal scale (`MouseEventParams<HorzScaleItem>["seriesData"]`): on `PriceChart` and `YieldCurveChart` their `time` is a `number`, not a `Time`.
- An explicit `undefined` prop still falls back to its default (`primitives={show() ? [p] : undefined}` behaves as if omitted).
- Package: a `solid` export condition ships a JSX-preserved build, so Solid-aware bundlers (SolidStart, `@solidjs/vite-plugin`) compile it for their own target. JSR now publishes the compiled build instead of `.tsx` source, which JSR does not compile.
