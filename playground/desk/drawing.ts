/**
 * What this page draws itself, through the library's own openings for it: two custom series (the
 * heat, the big trades) and series primitives (the book, the traded volume, the visitor's orders).
 */
import type {
  CustomSeriesOptions,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitiveAxisView,
  PaneRendererCustomData,
  PriceToCoordinateConverter,
  PrimitiveHoveredItem,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import { customSeriesDefaultOptions } from "lightweight-charts";

import type { SeriesPrimitive } from "../../src";
import { BUY, HEAT, INK, SELL } from "./colors";
import { type Bar, KEEP, type Market, money, type Order, REACH, SHOTS } from "./market";

type Target = Parameters<ICustomSeriesPaneRenderer["draw"]>[0];
type Row = Bar & { readonly time: Time };
type Data = PaneRendererCustomData<Time, Row>;

const TALL = 1536;
const TILE_BARS = 64;
const WIDE = TILE_BARS * SHOTS;

type Tile = { readonly canvas: HTMLCanvasElement; readonly floor: number; upTo: number };

/** The parts the two custom series share: they scale and label like the candles they lie under. */
abstract class BarView implements ICustomSeriesPaneView<Time, Row, CustomSeriesOptions> {
  protected data: Data | undefined;
  update(data: Data) {
    this.data = data;
  }
  priceValueBuilder(bar: Row) {
    return [bar.low, bar.high, bar.close];
  }
  isWhitespace(bar: Row | { time: Time }): bar is { time: Time } {
    return !("close" in bar);
  }
  defaultOptions() {
    return customSeriesDefaultOptions;
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target, toY) => {
        const { data } = this;
        if (data?.visibleRange && data.bars.length > 0) this.draw(target, toY, data);
      },
    };
  }
  protected abstract draw(target: Target, toY: PriceToCoordinateConverter, data: Data): void;
}

/** Every order that waited, at every price, at every moment: the brighter, the more. */
export class HeatView extends BarView {
  readonly #tiles = new Map<number, Tile>();
  #of: Market | undefined;

  constructor(readonly market: () => Market) {
    super();
  }

  /** 64 bars of snapshots as a picture, one pixel to a level; only the last one still changes. */
  #tile(market: Market, index: number): Tile | undefined {
    const first = index * TILE_BARS;
    const from = Math.max(first, market.dropped, market.now - KEEP + 2);
    const until = Math.min(first + TILE_BARS - 1, market.now);
    if (until < from) return undefined;
    let tile = this.#tiles.get(index);
    if (!tile) {
      const canvas = document.createElement("canvas");
      canvas.width = WIDE;
      canvas.height = TALL;
      const floor = market.floors[market.slot(from, 0)]! + REACH - TALL / 2;
      tile = { canvas, floor, upTo: from };
      this.#tiles.set(index, tile);
    }
    const context = tile.canvas.getContext("2d")!;
    const column = context.createImageData(1, TALL);
    const pixels = new Uint32Array(column.data.buffer);
    for (let bar = Math.max(from, tile.upTo); bar <= until; bar++) {
      const shots = bar === market.now ? market.shot + 1 : SHOTS;
      for (let shot = 0; shot < shots; shot++) {
        const slot = market.slot(bar, shot);
        const floor = market.floors[slot]!;
        const at = slot * REACH * 2;
        pixels.fill(0);
        for (let i = 0; i < REACH * 2; i++) {
          const y = TALL - 1 - (floor + i - tile.floor);
          if (y >= 0 && y < TALL) pixels[y] = HEAT[market.shots[at + i]!]!;
        }
        context.putImageData(column, (bar - first) * SHOTS + shot, 0);
      }
    }
    tile.upTo = until;
    return tile;
  }

  protected draw(target: Target, toY: PriceToCoordinateConverter, data: Data) {
    const market = this.market();
    if (market !== this.#of) {
      this.#tiles.clear();
      this.#of = market;
    }
    const range = data.visibleRange!;
    const bars = data.bars;
    const one = bars[Math.max(0, Math.min(bars.length - 1, Math.floor(range.from)))];
    const top = toY(market.price(market.bid + 100));
    const base = toY(market.price(market.bid));
    if (!one || top === null || base === null) return;
    const perLevel = (base - top) / 100;
    const oneNumber = one.originalData.number;
    const firstBar = Math.max(market.dropped, oneNumber - 1);
    const lastBar = Math.min(market.now, oneNumber + (range.to - range.from) + 2);
    for (const index of this.#tiles.keys()) {
      if ((index + 1) * TILE_BARS < market.dropped) this.#tiles.delete(index);
    }

    target.useMediaCoordinateSpace(({ context }) => {
      context.save();
      context.imageSmoothingEnabled = false;
      for (
        let index = Math.floor(firstBar / TILE_BARS);
        index <= Math.floor(lastBar / TILE_BARS);
        index++
      ) {
        const tile = this.#tile(market, index);
        if (!tile) continue;
        const x = one.x + (index * TILE_BARS - oneNumber - 0.5) * data.barSpacing;
        const y = base - (tile.floor + TALL - 0.5 - market.bid) * perLevel;
        context.drawImage(tile.canvas, x, y, TILE_BARS * data.barSpacing, TALL * perLevel);
      }
      context.restore();
    });
  }
}

/** The biggest trades, as wide as they were big. */
export class PrintsView extends BarView {
  constructor(readonly market: () => Market) {
    super();
  }
  protected draw(target: Target, toY: PriceToCoordinateConverter, data: Data) {
    const market = this.market();
    const { from, to } = data.visibleRange!;
    const size = Math.min(1.25, 0.5 + data.barSpacing / 14);
    target.useMediaCoordinateSpace(({ context }) => {
      for (let i = Math.floor(from); i < to; i++) {
        const bar = data.bars[i];
        if (!bar) continue;
        for (const print of bar.originalData.prints) {
          const y = toY(market.price(print.level));
          if (y === null) continue;
          const radius = Math.min(26, Math.sqrt(print.size) * 0.5) * size;
          const color = print.side === "buy" ? BUY : SELL;
          context.beginPath();
          context.arc(bar.x, y, radius, 0, Math.PI * 2);
          context.globalAlpha = 0.2;
          context.fillStyle = color;
          context.fill();
          context.globalAlpha = 0.95;
          context.lineWidth = 1.4;
          context.strokeStyle = color;
          context.stroke();
        }
      }
      context.globalAlpha = 1;
    });
  }
}

type Attached = SeriesAttachedParameter<Time, "Candlestick">;

/** A primitive that draws in one go and reads what it draws from the market. */
abstract class MarketPrimitive implements SeriesPrimitive<"Candlestick"> {
  protected at: Attached | undefined;
  readonly #views: readonly IPrimitivePaneView[];

  constructor(
    protected readonly market: () => Market,
    order: PrimitivePaneViewZOrder,
  ) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target) =>
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          if (this.at) this.draw(context, mediaSize.width, mediaSize.height, this.at);
          context.restore();
        }),
    };
    this.#views = [{ renderer: () => renderer, zOrder: () => order }];
  }
  attached(at: Attached) {
    this.at = at;
  }
  detached() {
    this.at = undefined;
  }
  paneViews() {
    return this.#views;
  }
  /** The levels in view, and how many pixels each has. */
  protected view(at: Attached, height: number) {
    const market = this.market();
    const highest = at.series.coordinateToPrice(0);
    const lowest = at.series.coordinateToPrice(height);
    if (highest === null || lowest === null) return undefined;
    const from = market.level(lowest);
    const to = market.level(highest);
    return { market, from, to, pixels: height / Math.max(1, to - from) };
  }
  protected abstract draw(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    at: Attached,
  ): void;
}

/** What waits right now, to the right of the last bar. */
export class BookPrimitive extends MarketPrimitive {
  protected draw(context: CanvasRenderingContext2D, width: number, height: number, at: Attached) {
    const view = this.view(at, height);
    const scale = at.chart.timeScale();
    // The market can be a bar or two ahead of what the chart was last given.
    const { bars } = this.market();
    let last: number | null = null;
    for (let i = bars.length - 1; last === null && i >= 0 && i > bars.length - 6; i--) {
      last = scale.timeToCoordinate(bars[i]!.time as Time);
    }
    if (!view || last === null) return;
    const left = last + scale.options().barSpacing;
    const room = width - left;
    if (room < 24) return;
    const { market, pixels } = view;
    const thick = Math.max(1, pixels - (pixels > 3 ? 1 : 0));
    for (let level = view.from; level <= view.to; level++) {
      const size = market.waiting[level] ?? 0;
      if (size < 1) continue;
      const y = at.series.priceToCoordinate(market.price(level));
      if (y === null) continue;
      const wall = size > 240;
      context.globalAlpha = wall ? 0.95 : 0.55;
      context.fillStyle = level <= market.bid ? BUY : SELL;
      context.fillRect(left, y - thick / 2, Math.min(room, (Math.sqrt(size) / 34) * room), thick);
    }
  }
}

/** How much traded at each price, over the bars in view. */
export class VolumePrimitive extends MarketPrimitive {
  protected draw(context: CanvasRenderingContext2D, width: number, height: number, at: Attached) {
    const view = this.view(at, height);
    const range = at.chart.timeScale().getVisibleLogicalRange();
    if (!view || !range) return;
    const { market, pixels } = view;
    // Levels closer than two pixels are drawn as one.
    const per = Math.max(1, Math.ceil(3 / pixels));
    const sums = new Map<number, number>();
    let most = 1;
    for (
      let i = Math.max(0, Math.floor(range.from));
      i <= range.to && i < market.bars.length;
      i++
    ) {
      for (const [level, size] of market.bars[i]!.traded) {
        const row = Math.floor(level / per);
        const sum = (sums.get(row) ?? 0) + size;
        sums.set(row, sum);
        if (sum > most) most = sum;
      }
    }
    for (const [row, sum] of sums) {
      const y = at.series.priceToCoordinate(market.price((row + 0.5) * per - 0.5));
      if (y === null) continue;
      context.fillStyle = sum === most ? "rgba(255,255,255,0.85)" : "rgba(239,233,247,0.3)";
      const thick = per * pixels - 1;
      context.fillRect(0, y - thick / 2, (sum / most) * Math.min(150, width * 0.14), thick);
    }
  }
}

const CHIP = { height: 20, close: 20 };

/** The visitor's orders: a line each, a chip to drag it by, and a cross to take it back. */
export class OrdersPrimitive extends MarketPrimitive {
  held: number | undefined;
  #axis: ISeriesPrimitiveAxisView[] = [];
  readonly #widths = new Map<number, number>();

  #yOf(order: Order) {
    return this.at?.series.priceToCoordinate(this.market().price(order.level)) ?? null;
  }
  /** Which order is there, and whether it is its cross. */
  find(x: number, y: number) {
    for (const order of this.market().orders) {
      const at = this.#yOf(order);
      if (at === null || Math.abs(at - y) > CHIP.height / 2) continue;
      const end = 12 + (this.#widths.get(order.id) ?? 0);
      if (x > 8 && x < end) return { id: order.id, cross: x > end - CHIP.close };
    }
    return undefined;
  }
  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    const found = this.find(x, y);
    return found
      ? {
          externalId: `order ${found.id}`,
          zOrder: "top",
          cursorStyle: found.cross ? "pointer" : "ns-resize",
        }
      : null;
  }
  updateAllViews() {
    const market = this.market();
    this.#axis = market.orders.map((order) => ({
      coordinate: () => this.#yOf(order) ?? -100,
      text: () => money(market, order.level),
      textColor: () => INK,
      backColor: () => (order.side === "buy" ? BUY : SELL),
    }));
  }
  priceAxisViews() {
    return this.#axis;
  }
  protected draw(context: CanvasRenderingContext2D, width: number) {
    context.font = "600 11px ui-sans-serif, system-ui, sans-serif";
    context.textBaseline = "middle";
    for (const order of this.market().orders) {
      const y = this.#yOf(order);
      if (y === null) continue;
      const color = order.side === "buy" ? BUY : SELL;
      const done = 1 - order.left / order.size;
      const text =
        `${order.side === "buy" ? "Buy" : "Sell"} ${Math.ceil(order.left)}` +
        (order.ahead > 1 ? `, ${Math.round(order.ahead)} ahead of you` : ", next in line");
      const wide = context.measureText(text).width + 18 + CHIP.close;
      this.#widths.set(order.id, wide);
      context.strokeStyle = color;
      context.lineWidth = this.held === order.id ? 2.5 : 1.5;
      context.beginPath();
      context.moveTo(12 + wide, y);
      context.lineTo(width, y);
      context.stroke();
      context.fillStyle = INK;
      context.fillRect(12, y - CHIP.height / 2, wide, CHIP.height);
      context.globalAlpha = 0.35;
      context.fillStyle = color;
      context.fillRect(12, y - CHIP.height / 2, wide * done, CHIP.height);
      context.globalAlpha = 1;
      context.strokeRect(12, y - CHIP.height / 2, wide, CHIP.height);
      context.fillStyle = color;
      context.fillText(text, 20, y + 0.5);
      const x = 12 + wide - CHIP.close / 2;
      context.beginPath();
      context.moveTo(x - 3.5, y - 3.5);
      context.lineTo(x + 3.5, y + 3.5);
      context.moveTo(x + 3.5, y - 3.5);
      context.lineTo(x - 3.5, y + 3.5);
      context.stroke();
    }
  }
}
