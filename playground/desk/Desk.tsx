import "./desk.css";

import type { Coordinate, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { CrosshairMode, LineStyle, LineType } from "lightweight-charts";
import { createMemo, createSignal, For, Match, Show, Switch, untrack } from "solid-js";

import { PriceChart, TimeChart, YieldCurveChart } from "../../src";
import { BUY, INK, LINE, QUIET, SELL, TEXT } from "./colors";
import { createDesk, createRows, SPEEDS } from "./createDesk";
import { BookPrimitive, HeatView, OrdersPrimitive, PrintsView, VolumePrimitive } from "./drawing";
import { type Bar, digits, type Market, money, type Side } from "./market";

const REPO = "https://github.com/dsnchz/solid-lightweight-charts";
const INSTALL = "npm install @dschz/solid-lightweight-charts lightweight-charts";
const STYLES = ["Candles", "Bars", "Line"] as const;
const SIZES = [100, 500, 2000] as const;
const HORIZONS = [1, 2, 3, 5, 8, 12, 18, 26, 36, 48, 62, 78, 98, 120];
const PHONE = matchMedia("(max-width: 860px)").matches;

type Row = Bar & { readonly time: UTCTimestamp };
const asRow = (bar: Bar) => bar as Row;
const at = (bar: Bar) => bar.time as UTCTimestamp;

const LAYOUT = {
  background: { color: "transparent" },
  textColor: QUIET,
  fontSize: 11,
  fontFamily: "ui-sans-serif, system-ui, sans-serif",
  panes: { separatorColor: LINE, separatorHoverColor: "rgba(255,255,255,0.18)" },
};
/** Charts in the margins: the picture only, and no logo of their own (the big one carries it). */
const SMALL = {
  layout: { ...LAYOUT, attributionLogo: false },
  grid: { vertLines: { visible: false }, horzLines: { visible: false } },
  handleScroll: false,
  handleScale: false,
} as const;
const HIDDEN = { visible: false, borderVisible: false } as const;
const NO_LINES = { lastValueVisible: false, priceLineVisible: false } as const;
const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const SIGNED = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
  signDisplay: "exceptZero",
});

/** How far a market typically gets in so many minutes, in percent of its price. */
const reachIn = (market: Market, minutes: number, from: number, until: number) => {
  let sum = 0;
  let count = 0;
  for (let i = Math.max(0, from); i + minutes < Math.min(until, market.bars.length); i++) {
    sum += (market.bars[i + minutes]!.close / market.bars[i]!.close - 1) ** 2;
    count++;
  }
  return count === 0 ? 0 : Math.sqrt(sum / count) * 100;
};

export const Desk = () => {
  const desk = createDesk();
  const { market, beat, slow } = desk;

  const [style, setStyle] = createSignal<(typeof STYLES)[number]>("Candles");
  const [heat, setHeat] = createSignal(true);
  const [size, setSize] = createSignal<number>(500);
  const [touched, setTouched] = createSignal(false);
  const [copied, setCopied] = createSignal(false);

  // ── the big chart ──
  // The chart draws when it likes, outside Solid: it reads the market of the moment.
  const shown = () => untrack(market);
  const heatView = new HeatView(shown);
  const printsView = new PrintsView(shown);
  const orders = new OrdersPrimitive(shown, "top");
  const drawn = [new VolumePrimitive(shown, "normal"), new BookPrimitive(shown, "normal"), orders];
  const bars = createRows(market, beat, asRow);
  const closes = createRows(market, beat, (bar) => ({ time: at(bar), value: bar.close }));
  const average = createRows(market, beat, (bar) => ({
    time: at(bar),
    value: bar.volume > 0 ? bar.value / bar.volume : bar.close,
  }));
  const bought = createRows(market, beat, (bar) => ({ time: at(bar), value: bar.bought }));
  const sold = createRows(market, beat, (bar) => ({ time: at(bar), value: -bar.sold }));
  const worth = createRows(market, beat, (bar, of) => ({
    time: at(bar),
    value: bar === of.bar ? of.worth : bar.worth,
  }));
  const priceFormat = createMemo(() => ({
    type: "price" as const,
    precision: digits(market()),
    minMove: market().spec.tick,
  }));
  const traded = createMemo(() => {
    beat();
    return market().fills.length > 0;
  });

  let series: ISeriesApi<"Custom"> | undefined;
  let frame!: HTMLDivElement;
  const levelAt = (y: number) => {
    const price = series?.coordinateToPrice(y as Coordinate);
    return price === null || price === undefined ? undefined : market().level(price);
  };
  const place = (y: number) => {
    const level = levelAt(y);
    if (level === undefined) return;
    const side: Side = level <= market().middle ? "buy" : "sell";
    market().place(side, level, size());
    setTouched(true);
    desk.poke();
  };
  const trade = (side: Side) => {
    market().take(side, size(), true);
    setTouched(true);
    desk.poke();
  };
  /** An order is dragged by its chip. The chart does not get the press, or it would scroll. */
  const grab = (event: MouseEvent | TouchEvent) => {
    const point = "touches" in event ? event.touches[0]! : event;
    const box = frame.getBoundingClientRect();
    const found = orders.find(point.clientX - box.left, point.clientY - box.top);
    if (!found) return;
    event.stopPropagation();
    event.preventDefault();
    const here = market();
    if (found.cross) {
      here.cancel(found.id);
      desk.poke();
      return;
    }
    let id = found.id;
    orders.held = id;
    const move = (to: PointerEvent) => {
      const level = levelAt(to.clientY - box.top);
      const order = here.orders.find((o) => o.id === id);
      if (level === undefined || !order || order.level === level) return;
      here.cancel(id);
      // Where it is let go, it joins the end of the line, as in any exchange.
      id = here.place(order.side, level, order.left)?.id ?? -1;
      orders.held = id;
      desk.poke();
    };
    const drop = () => {
      orders.held = undefined;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", drop);
      removeEventListener("pointercancel", drop);
      desk.poke();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", drop);
    addEventListener("pointercancel", drop);
  };

  // ── beside it ──
  const ladder = createMemo(() => {
    slow();
    const here = market();
    const sizes = (from: number, way: number) =>
      Array.from({ length: 9 }, (_, i) => {
        const level = from + way * i;
        const mine = here.orders.reduce((sum, o) => sum + (o.level === level ? o.left : 0), 0);
        return { price: money(here, level), size: here.waiting[level]! + mine, mine: mine > 0 };
      });
    return { asks: sizes(here.ask, 1).reverse(), bids: sizes(here.bid, -1) };
  });
  const depth = createMemo(() => {
    slow();
    const here = market();
    const side = (from: number, way: number) => {
      let sum = 0;
      return Array.from({ length: 130 }, (_, i) => {
        const level = from + way * i;
        sum += here.waiting[level]!;
        for (const order of here.orders) if (order.level === level) sum += order.left;
        return { time: here.price(level), value: sum };
      });
    };
    return { bids: side(here.bid, -1).reverse(), asks: side(here.ask, 1) };
  });
  const reach = createMemo(() => {
    desk.slowest();
    const here = market();
    const all = here.bars.length;
    const curve = (from: number, until: number) =>
      HORIZONS.map((minutes) => ({
        time: minutes,
        value: reachIn(here, minutes, from, until),
      }));
    return { now: curve(all - 240, all), all: curve(0, all) };
  });
  const quote = createMemo(() => {
    slow();
    const here = market();
    const first = here.bars[Math.max(0, here.bars.length - 240)]!.open;
    const last = here.bar.close;
    return {
      last: last.toFixed(digits(here)),
      change: (last / first - 1) * 100,
      position: here.position,
      worth: here.worth,
      waiting: here.orders.length,
    };
  });
  const totals = createMemo(() => {
    desk.slowest();
    return desk.markets.reduce((sum, m) => sum + m.arrived, 0);
  });

  const copy = async () => {
    await navigator.clipboard.writeText(INSTALL);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <main class="desk">
      <header>
        <h1>solid-lightweight-charts</h1>
        <p>
          Ten markets that exist only in this tab. {WHOLE.format(totals())} orders so far, drawn by
          13 charts at {desk.frames()} frames a second.
        </p>
        <nav>
          <a href={`${REPO}/tree/main/playground/desk`}>The code</a>
          <a href="timechart">9 examples</a>
          <a href={REPO}>GitHub</a>
          <button type="button" class="install" onClick={() => void copy()}>
            {copied() ? "Copied" : "Copy install command"}
          </button>
        </nav>
      </header>

      <section class={["big", { traded: traded() }]} aria-label={`${market().spec.name}, live`}>
        <div class="quote">
          <h2>{market().spec.name}</h2>
          <strong>{quote().last}</strong>
          <span class={quote().change >= 0 ? "up" : "down"}>
            {quote().change >= 0 ? "+" : ""}
            {quote().change.toFixed(2)}%
          </span>
          <Show
            when={traded()}
            fallback={
              <Show when={quote().waiting > 0}>
                <span class="mine">Your order waits its turn</span>
              </Show>
            }
          >
            <span class="mine">
              You hold {SIGNED.format(quote().position)}, {quote().worth >= 0 ? "up" : "down"}{" "}
              {WHOLE.format(Math.abs(quote().worth))}
            </span>
          </Show>
        </div>
        <div class="looks">
          <div role="group" aria-label="How to draw the price">
            <For each={STYLES}>
              {(name) => (
                <button
                  type="button"
                  aria-pressed={style() === name ? "true" : "false"}
                  onClick={() => setStyle(name)}
                >
                  {name}
                </button>
              )}
            </For>
          </div>
          <button
            type="button"
            aria-pressed={heat() ? "true" : "false"}
            onClick={() => setHeat((on) => !on)}
          >
            Heat
          </button>
          <div role="group" aria-label="Speed">
            <For each={SPEEDS}>
              {(speed) => (
                <button
                  type="button"
                  aria-pressed={desk.speed() === speed ? "true" : "false"}
                  aria-label={speed === 0 ? "Pause" : `${speed} times`}
                  onClick={() => desk.setSpeed(speed)}
                >
                  {speed === 0 ? "Pause" : `${speed}×`}
                </button>
              )}
            </For>
          </div>
        </div>
        <Show when={!touched()}>
          <p class="hint">
            The glow is orders waiting. Click a price on the chart to put yours in the way.
          </p>
        </Show>

        <div
          class="chart"
          ref={(el) => {
            frame = el;
            el.addEventListener("mousedown", grab, true);
            el.addEventListener("touchstart", grab, { capture: true, passive: false });
          }}
        >
          <TimeChart
            class="fill"
            layout={LAYOUT}
            grid={{ vertLines: { color: "transparent" }, horzLines: { color: "transparent" } }}
            crosshair={{
              mode: CrosshairMode.Normal,
              vertLine: { color: "rgba(255,255,255,0.35)", labelBackgroundColor: "#3a2c50" },
              horzLine: { color: "rgba(255,255,255,0.35)", labelBackgroundColor: "#3a2c50" },
            }}
            rightPriceScale={{ borderVisible: false, scaleMargins: { top: 0.16, bottom: 0.08 } }}
            timeScale={{
              borderVisible: false,
              timeVisible: true,
              secondsVisible: false,
              barSpacing: PHONE ? 6 : 8,
              minBarSpacing: 1,
              rightOffset: PHONE ? 8 : 16,
            }}
            onClick={(event) => {
              if (event.point && event.paneIndex === 0) place(event.point.y);
            }}
          >
            <TimeChart.CustomSeries
              paneView={heatView}
              data={bars()}
              visible={heat()}
              {...NO_LINES}
            />
            <TimeChart.CustomSeries
              paneView={printsView}
              data={bars()}
              {...NO_LINES}
              onCreateSeries={(created) => (series = created)}
            />
            <TimeChart.Series
              type="Line"
              data={average()}
              color="rgba(255,255,255,0.75)"
              lineWidth={1}
              lineStyle={LineStyle.Dashed}
              crosshairMarkerVisible={false}
              autoscaleInfoProvider={() => null}
              {...NO_LINES}
            />
            <Switch>
              <Match when={style() === "Candles"}>
                <TimeChart.Series
                  type="Candlestick"
                  data={bars()}
                  upColor={INK}
                  downColor={SELL}
                  borderUpColor={BUY}
                  borderDownColor={SELL}
                  wickUpColor={BUY}
                  wickDownColor={SELL}
                  priceFormat={priceFormat()}
                  priceLineColor={TEXT}
                  primitives={drawn}
                />
              </Match>
              <Match when={style() === "Bars"}>
                <TimeChart.Series
                  type="Bar"
                  data={bars()}
                  upColor={BUY}
                  downColor={SELL}
                  thinBars={false}
                  priceFormat={priceFormat()}
                  priceLineColor={TEXT}
                  primitives={drawn as never[]}
                />
              </Match>
              <Match when={style() === "Line"}>
                <TimeChart.Series
                  type="Line"
                  data={closes()}
                  color={TEXT}
                  lineWidth={2}
                  priceFormat={priceFormat()}
                  priceLineColor={TEXT}
                  primitives={drawn as never[]}
                />
              </Match>
            </Switch>
            <TimeChart.Tooltip class="tip" offset={{ x: 16, y: 16 }}>
              {(tip) => {
                const bar = () => market().bars.find((b) => b.time === tip.time);
                const waiting = () => {
                  const level = levelAt(tip.point.y);
                  return level === undefined ? 0 : (market().waiting[level] ?? 0);
                };
                return (
                  <Show when={bar()}>
                    {(b) => (
                      <>
                        <b>{new Date(b().time * 1000).toISOString().slice(11, 16)}</b>
                        <span>High {b().high.toFixed(digits(market()))}</span>
                        <span>Low {b().low.toFixed(digits(market()))}</span>
                        <span>Traded {WHOLE.format(b().bought + b().sold)}</span>
                        <span>Waiting here now {WHOLE.format(waiting())}</span>
                      </>
                    )}
                  </Show>
                );
              }}
            </TimeChart.Tooltip>

            <TimeChart.Pane stretchFactor={0.2}>
              <TimeChart.Series
                type="Histogram"
                data={bought()}
                color={BUY}
                priceFormat={{ type: "volume" }}
                {...NO_LINES}
              />
              <TimeChart.Series
                type="Histogram"
                data={sold()}
                color={SELL}
                priceFormat={{ type: "volume" }}
                {...NO_LINES}
              />
            </TimeChart.Pane>
            <TimeChart.Pane stretchFactor={0.2} visible={traded()}>
              <TimeChart.Series
                type="Baseline"
                data={worth()}
                baseValue={{ type: "price", price: 0 }}
                topLineColor={BUY}
                topFillColor1="rgba(116,240,201,0.35)"
                topFillColor2="rgba(116,240,201,0.02)"
                bottomLineColor={SELL}
                bottomFillColor1="rgba(255,194,220,0.02)"
                bottomFillColor2="rgba(255,194,220,0.35)"
                lineWidth={2}
                title="Your result"
                priceFormat={{ type: "volume" }}
              />
            </TimeChart.Pane>
          </TimeChart>
        </div>

        <div class="deal">
          <div role="group" aria-label="How much">
            <For each={SIZES}>
              {(n) => (
                <button
                  type="button"
                  aria-pressed={size() === n ? "true" : "false"}
                  onClick={() => setSize(n)}
                >
                  {WHOLE.format(n)}
                </button>
              )}
            </For>
          </div>
          <button type="button" class="buy" onClick={() => trade("buy")}>
            Buy now
          </button>
          <button type="button" class="sell" onClick={() => trade("sell")}>
            Sell now
          </button>
          <button type="button" onClick={() => desk.news(70)}>
            Good news
          </button>
          <button type="button" onClick={() => desk.news(-70)}>
            Bad news
          </button>
        </div>
      </section>

      <aside>
        <section class="ladder" aria-label="The book">
          <For each={ladder().asks} keyed={false}>
            {(row) => <Rung side="sell" {...row()} />}
          </For>
          <hr />
          <For each={ladder().bids} keyed={false}>
            {(row) => <Rung side="buy" {...row()} />}
          </For>
        </section>
        <section>
          <h3>What it takes to move the price</h3>
          <PriceChart
            class="fill"
            {...SMALL}
            rightPriceScale={HIDDEN}
            timeScale={{ borderVisible: false }}
            localization={{ precision: digits(market()) }}
          >
            <PriceChart.Series
              type="Area"
              data={depth().bids}
              lineColor={BUY}
              topColor="rgba(116,240,201,0.4)"
              bottomColor="rgba(116,240,201,0.04)"
              lineType={LineType.WithSteps}
              lineWidth={2}
              {...NO_LINES}
              onSetData={({ chart }) => chart.timeScale().fitContent()}
            />
            <PriceChart.Series
              type="Area"
              data={depth().asks}
              lineColor={SELL}
              topColor="rgba(255,194,220,0.4)"
              bottomColor="rgba(255,194,220,0.04)"
              lineType={LineType.WithSteps}
              lineWidth={2}
              {...NO_LINES}
            />
          </PriceChart>
        </section>
        <section>
          <h3>How far it gets in so many minutes</h3>
          <YieldCurveChart
            class="fill"
            {...SMALL}
            rightPriceScale={{ borderVisible: false }}
            timeScale={{ borderVisible: false }}
            yieldCurve={{ baseResolution: 1, minimumTimeRange: 120, startTimeRange: 0 }}
            localization={{ timeFormatter: (minutes: number) => `${minutes} min` }}
          >
            <YieldCurveChart.Series
              type="Line"
              data={reach().all}
              color={QUIET}
              lineWidth={1}
              lineStyle={LineStyle.Dashed}
              {...NO_LINES}
              onSetData={({ chart }) => chart.timeScale().fitContent()}
            />
            <YieldCurveChart.Series
              type="Area"
              data={reach().now}
              lineColor="#fcb434"
              topColor="rgba(252,180,52,0.35)"
              bottomColor="rgba(252,180,52,0)"
              lineType={LineType.Curved}
              lineWidth={2}
              priceFormat={{ type: "percent" }}
              {...NO_LINES}
            />
          </YieldCurveChart>
        </section>
      </aside>

      <section class="markets" aria-label="Markets">
        <For each={desk.markets}>
          {(each, index) => (
            <Small
              market={each}
              beat={desk.slowest}
              chosen={desk.chosen() === index()}
              onChoose={() => desk.choose(index())}
            />
          )}
        </For>
      </section>
    </main>
  );
};

const Rung = (props: {
  readonly side: Side;
  readonly price: string;
  readonly size: number;
  readonly mine: boolean;
}) => (
  <div class={["rung", props.side, { mine: props.mine }]}>
    <i style={{ width: `${Math.min(100, Math.sqrt(props.size) * 3)}%` }} />
    <span>{props.price}</span>
    <span>{WHOLE.format(props.size)}</span>
  </div>
);

const Small = (props: {
  readonly market: Market;
  readonly beat: () => number;
  readonly chosen: boolean;
  readonly onChoose: () => void;
}) => {
  const rows = createRows(
    () => props.market,
    () => props.beat(),
    (bar) => ({ time: at(bar), value: bar.close }),
    240,
  );
  const first = () => rows()[0]!.value;
  const last = () => rows()[rows().length - 1]!.value;
  const up = () => last() >= first();
  return (
    <button
      type="button"
      class="small"
      aria-pressed={props.chosen ? "true" : "false"}
      onClick={() => props.onChoose()}
    >
      <b>{props.market.spec.name}</b>
      <span>{last().toFixed(digits(props.market))}</span>
      <em class={up() ? "up" : "down"}>
        {up() ? "+" : ""}
        {((last() / first() - 1) * 100).toFixed(1)}%
      </em>
      <TimeChart
        class="fill"
        {...SMALL}
        rightPriceScale={HIDDEN}
        timeScale={HIDDEN}
        crosshair={{ mode: CrosshairMode.Hidden }}
      >
        <TimeChart.Series
          type="Baseline"
          data={rows()}
          baseValue={{ type: "price", price: first() }}
          topLineColor={BUY}
          topFillColor1="rgba(116,240,201,0.3)"
          topFillColor2="rgba(116,240,201,0)"
          bottomLineColor={SELL}
          bottomFillColor1="rgba(255,194,220,0)"
          bottomFillColor2="rgba(255,194,220,0.3)"
          lineWidth={1}
          crosshairMarkerVisible={false}
          {...NO_LINES}
          onSetData={({ chart }) => chart.timeScale().fitContent()}
        />
      </TimeChart>
    </button>
  );
};
