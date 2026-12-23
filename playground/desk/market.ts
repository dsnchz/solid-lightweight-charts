/**
 * One market: an order book and what trades in it. Nothing here is drawn from a price formula:
 * orders arrive, wait, are cancelled and are matched, and the price is where they meet.
 *
 * Prices are whole ticks inside; `price()` turns them into money.
 */

/** Steps to a bar (one minute of the market's time). */
export const STEPS = 60;
/** Snapshots of the book to a bar: the heat is finer than the candles. */
export const SHOTS = 4;
/** How far from the middle a snapshot sees, in ticks each way. */
export const REACH = 384;
/** Bars kept. */
export const KEEP = 1200;
export const BAR_SECONDS = 60;

const LEVELS = 1 << 15;
const START = LEVELS >> 1;
/** Monday 5 January 2026, 08:00 UTC. The markets are invented, and so is the day. */
export const OPENING = 1767600000;

export type Side = "buy" | "sell";

export type Bar = {
  /** Counted from the opening. */
  readonly number: number;
  readonly time: number;
  readonly open: number;
  high: number;
  low: number;
  close: number;
  /** Bought and sold by those who did not wait. */
  bought: number;
  sold: number;
  /** Price times size so far, and size so far: the average price paid is one over the other. */
  value: number;
  volume: number;
  /** How much traded at each level. */
  readonly traded: Map<number, number>;
  /** The biggest trades. */
  readonly prints: Print[];
  /** What the visitor's trades are worth at the end of the bar. */
  worth: number;
};
export type Print = { readonly level: number; readonly size: number; readonly side: Side };

export type Order = {
  readonly id: number;
  readonly side: Side;
  readonly level: number;
  readonly size: number;
  left: number;
  /** What was there first, and trades first. */
  ahead: number;
};
export type Fill = {
  readonly bar: number;
  readonly side: Side;
  readonly level: number;
  readonly size: number;
};

type Wall = { readonly level: number; left: number; until: number; readonly shy: boolean };

export type Spec = {
  readonly id: string;
  readonly name: string;
  readonly start: number;
  readonly tick: number;
  /** How restless it is. */
  readonly temper: number;
  readonly seed: number;
};

const random = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export class Market {
  readonly bars: Bar[] = [];
  /** Bars dropped off the front so far: `bars[i]` is bar number `dropped + i`. */
  dropped = 0;
  /** What waits at each level, all of it but the visitor's. */
  readonly waiting = new Float32Array(LEVELS);
  bid = START - 1;
  ask = START;
  /** The last SHOTS × KEEP snapshots, REACH × 2 levels each, in a ring. */
  readonly shots = new Uint8Array(SHOTS * KEEP * REACH * 2);
  /** The lowest level of each snapshot. */
  readonly floors = new Int32Array(SHOTS * KEEP);

  orders: Order[] = [];
  fills: Fill[] = [];
  position = 0;
  cash = 0;
  matched = 0;
  arrived = 0;

  readonly #random: () => number;
  /** Some prices are liked better than others, and stay so for a while. */
  readonly #liking = new Float32Array(LEVELS);
  #walls: Wall[] = [];
  #step = 0;
  /** Where those who know better think the price should be, and how sure they are. */
  #fair = START;
  #drift = 0;
  #heat = 1;
  #mood = 0;
  #rush = 0;
  #nextId = 1;

  constructor(readonly spec: Spec) {
    this.#random = random(spec.seed);
    for (let level = 0; level < LEVELS; level++) {
      const round = level % 50 === 0 ? 3.2 : level % 10 === 0 ? 1.7 : 1;
      this.#liking[level] = round * Math.exp(this.#normal() * 0.55);
    }
    for (let d = 0; d < REACH * 1.2; d++) {
      this.waiting[this.bid - d] = this.#wanted(d, this.bid - d);
      this.waiting[this.ask + d] = this.#wanted(d, this.ask + d);
    }
    this.#open(START);
  }

  price(level: number) {
    return this.spec.start + (level - START) * this.spec.tick;
  }
  level(price: number) {
    return Math.round((price - this.spec.start) / this.spec.tick) + START;
  }
  get bar() {
    return this.bars[this.bars.length - 1]!;
  }
  /** The number of the bar being made, counted from the opening. */
  get now() {
    return this.dropped + this.bars.length - 1;
  }
  /** The snapshot of this bar being made. */
  get shot() {
    return Math.floor((this.#step % STEPS) / (STEPS / SHOTS));
  }
  get middle() {
    return (this.bid + this.ask) / 2;
  }
  /** What the visitor's trades would be worth, sold or bought back in the middle. */
  get worth() {
    return this.cash + this.position * this.price(this.middle);
  }

  #normal() {
    return Math.sqrt(-2 * Math.log(1 - this.#random())) * Math.cos(6.283185307 * this.#random());
  }
  /** What tends to wait `d` ticks from the middle: thin at the touch, thickest a little behind it. */
  #wanted(d: number, level: number) {
    return 26 * (0.4 + Math.min(1, d / 14)) * Math.exp(-d / 210) * this.#liking[level]!;
  }

  #open(level: number) {
    const price = this.price(level);
    const last = this.bars[this.bars.length - 1];
    const number = this.dropped + this.bars.length;
    this.bars.push({
      number,
      time: OPENING + number * BAR_SECONDS,
      open: price,
      high: price,
      low: price,
      close: price,
      bought: 0,
      sold: 0,
      value: last?.value ?? 0,
      volume: last?.volume ?? 0,
      traded: new Map(),
      prints: [],
      worth: last?.worth ?? 0,
    });
    if (this.bars.length > KEEP) {
      this.bars.shift();
      this.dropped++;
    }
  }

  /** `tide` is what moves all markets at once. */
  step(tide = 0) {
    const r = this.#random;
    const { temper } = this.spec;

    // Those who know better change their minds, more when it is already busy.
    this.#heat += (1 - this.#heat) * 0.004 + this.#normal() * 0.035;
    this.#heat = Math.min(3.2, Math.max(0.45, this.#heat));
    this.#fair += (this.#normal() * 0.8 + tide) * temper * this.#heat + this.#drift;
    this.#drift *= 0.985;
    const pull = this.#fair - this.middle;
    if (Math.abs(pull) > 90) this.#fair = this.middle + Math.sign(pull) * 90;

    // Orders come and go, level by level, towards what tends to wait there.
    for (let i = 0; i < 26; i++) {
      const buying = r() < 0.5;
      const near = r() < 0.55;
      const d = Math.floor(near ? r() * r() * 26 : r() * REACH * 1.05);
      // From the middle, so that a gap at the touch is filled from the inside.
      const level = buying ? Math.ceil(this.middle) - 1 - d : Math.floor(this.middle) + 1 + d;
      const wanted = this.#wanted(d, level) / (1 + (d < 12 ? (this.#heat - 1) * 0.5 : 0));
      const has = this.waiting[level]!;
      this.waiting[level] = Math.max(0, has + (wanted * (0.5 + r()) - has) * (near ? 0.34 : 0.2));
      this.arrived++;
    }
    if (r() < 0.02) {
      const level = Math.round(this.middle + (r() - 0.5) * REACH * 2);
      if (level % 10 !== 0) this.#liking[level] = Math.exp(this.#normal() * 0.7);
    }
    this.#whales();
    this.#touch();

    // Those who do not wait: one brings others, mostly on the same side.
    this.#rush *= 0.93;
    if (r() < Math.min(0.92, 0.3 * this.#heat + this.#rush)) {
      this.#mood = this.#mood * 0.9 + Math.max(-1, Math.min(1, pull * 0.05)) * 0.12;
      const side = r() < 0.5 + this.#mood * 0.48 ? "buy" : "sell";
      const size = Math.exp(this.#normal() * 1.05 + 2.15) * this.#heat;
      this.take(side, r() < 0.012 ? size * 9 : size);
      this.#rush = Math.min(0.5, this.#rush + 0.05);
      this.#mood += (side === "buy" ? 1 : -1) * 0.05;
    }

    this.#step++;
    if (this.#step % (STEPS / SHOTS) === 0) this.snapshot();
    if (this.#step % STEPS === 0) {
      this.bar.worth = this.worth;
      this.#open(this.level(this.bar.close));
      this.snapshot();
    }
  }

  /** The few who bring a lot, and those among them who take it away when the price comes close. */
  #whales() {
    const r = this.#random;
    if (this.#walls.length < 9 && r() < 0.011) {
      const below = r() < 0.5;
      const d = 14 + Math.floor(r() * 120);
      const rough = below ? this.bid - d : this.ask + d;
      const level = r() < 0.7 ? Math.round(rough / 10) * 10 : rough;
      const size = 260 + r() * r() * 1100;
      this.waiting[level]! += size;
      this.#walls.push({
        level,
        left: size,
        until: this.#step + STEPS * (12 + r() * 150),
        shy: r() < 0.45,
      });
    }
    this.#walls = this.#walls.filter((wall) => {
      const near = Math.abs(wall.level - this.middle) < 7;
      if (this.#step < wall.until && !(near && wall.shy) && this.waiting[wall.level]! > 40) {
        // The levels' own coming and going does not wear a wall down.
        if (this.waiting[wall.level]! < wall.left * 0.98 && !near) {
          this.waiting[wall.level] = wall.left;
        }
        return true;
      }
      if (!near || wall.shy) this.waiting[wall.level] = Math.min(this.waiting[wall.level]!, 18);
      return false;
    });
  }

  #mine(level: number, side: Side) {
    return this.orders.some((order) => order.level === level && order.side === side);
  }
  /** Finds the best prices again. */
  #touch() {
    while (this.waiting[this.bid + 1]! > 0.5 && this.bid + 1 < this.ask) this.bid++;
    while (this.waiting[this.ask - 1]! > 0.5 && this.ask - 1 > this.bid) this.ask--;
    while (this.waiting[this.bid]! <= 0.5 && !this.#mine(this.bid, "buy")) this.bid--;
    while (this.waiting[this.ask]! <= 0.5 && !this.#mine(this.ask, "sell")) this.ask++;
    if (this.orders.length === 0) return;
    for (const order of this.orders) {
      order.ahead = Math.min(order.ahead, this.waiting[order.level]!);
      if (order.side === "buy") this.bid = Math.max(this.bid, order.level);
      else this.ask = Math.min(this.ask, order.level);
    }
  }

  /** Buys or sells at once, from whoever waits closest. Returns what it cost. */
  take(side: Side, size: number, mine = false) {
    let left = size;
    let cost = 0;
    let worst = side === "buy" ? this.ask : this.bid;
    const bar = this.bar;
    for (let guard = 0; left > 0.01 && guard < 400; guard++) {
      const level = side === "buy" ? this.ask : this.bid;
      let here = 0;
      const eat = (most: number) => {
        const part = Math.min(left, Math.max(0, most));
        left -= part;
        here += part;
        return part;
      };
      for (const order of this.orders) {
        if (mine || order.level !== level || order.side === side) continue;
        const first = eat(order.ahead);
        order.ahead -= first;
        this.waiting[level]! -= first;
        const part = eat(order.left);
        if (part > 0) this.#fill(order, part);
      }
      this.waiting[level]! -= eat(this.waiting[level]!);
      this.orders = this.orders.filter((order) => order.left > 0.01);
      if (here > 0) {
        worst = level;
        const price = this.price(level);
        cost += here * price;
        bar.value += here * price;
        bar.volume += here;
        bar.traded.set(level, (bar.traded.get(level) ?? 0) + here);
      }
      if (left > 0.01) {
        this.waiting[level] = 0;
        if (mine && this.#mine(level, side === "buy" ? "sell" : "buy")) break;
      }
      this.#touch();
    }
    this.#follow(side);
    const done = size - left;
    this.matched++;
    if (side === "buy") bar.bought += done;
    else bar.sold += done;
    const price = this.price(worst);
    bar.close = price;
    if (price > bar.high) bar.high = price;
    if (price < bar.low) bar.low = price;
    if (done > 95) {
      bar.prints.push({ level: worst, size: done, side });
      if (bar.prints.length > 6) {
        bar.prints.splice(
          bar.prints.indexOf(bar.prints.reduce((a, b) => (a.size < b.size ? a : b))),
          1,
        );
      }
    }
    if (mine && done > 0) {
      this.position += side === "buy" ? done : -done;
      this.cash += side === "buy" ? -cost : cost;
      this.fills.push({ bar: this.now, side, level: this.level(cost / done), size: done });
    }
    return cost;
  }

  /** After a sweep, those on the other side come after the price, or the next one would jump back. */
  #follow(side: Side) {
    const gap = this.ask - this.bid;
    if (gap <= 6) return;
    const r = this.#random;
    for (let d = 2 + Math.floor(r() * 3); d < gap; d++) {
      const level = side === "buy" ? this.ask - d : this.bid + d;
      this.waiting[level] = this.#wanted(d, level) * (0.2 + r() * 0.6);
    }
    this.#touch();
  }

  #fill(order: Order, size: number) {
    order.left -= size;
    const price = this.price(order.level);
    this.position += order.side === "buy" ? size : -size;
    this.cash += order.side === "buy" ? -size * price : size * price;
    const last = this.fills[this.fills.length - 1];
    // One mark for an order that is filled bit by bit.
    if (last && last.bar === this.now && last.level === order.level && last.side === order.side) {
      this.fills[this.fills.length - 1] = { ...last, size: last.size + size };
    } else this.fills.push({ bar: this.now, side: order.side, level: order.level, size });
  }

  /** The visitor's order waits at `level`, behind what is there; it trades first if it can. */
  place(side: Side, level: number, size: number): Order | undefined {
    if (side === "buy" ? level >= this.ask : level <= this.bid) {
      this.take(side, size, true);
      return undefined;
    }
    const order: Order = {
      id: this.#nextId++,
      side,
      level,
      size,
      left: size,
      ahead: this.waiting[level]!,
    };
    this.orders = [...this.orders, order];
    this.#touch();
    return order;
  }
  cancel(id: number) {
    this.orders = this.orders.filter((order) => order.id !== id);
    this.#touch();
  }

  /** Something happened: those who know better move their price, and the book thins out. */
  news(ticks: number) {
    this.#fair = this.middle + ticks * 0.5;
    this.#drift = ticks * 0.025;
    this.#heat = 2.4;
    this.#rush = 0.4;
    this.#mood = Math.sign(ticks) * 0.9;
    for (let d = 0; d < 60; d++) {
      this.waiting[this.bid - d]! *= 0.35;
      this.waiting[this.ask + d]! *= 0.35;
    }
  }

  /** Writes the book down as the heat of the moment: a byte a level, on a scale of its logarithm. */
  snapshot() {
    const slot = this.slot(this.now, this.shot);
    const floor = Math.round(this.middle) - REACH;
    this.floors[slot] = floor;
    const at = slot * REACH * 2;
    for (let i = 0; i < REACH * 2; i++) {
      const size = this.waiting[floor + i]!;
      this.shots[at + i] = size <= 0.5 ? 0 : Math.min(255, Math.log1p(size) * 34);
    }
    for (const order of this.orders) {
      const i = order.level - floor;
      if (i >= 0 && i < REACH * 2) {
        this.shots[at + i] = Math.min(
          255,
          Math.log1p(this.waiting[order.level]! + order.left) * 34,
        );
      }
    }
  }
  slot(bar: number, shot: number) {
    return (((bar * SHOTS + shot) % (SHOTS * KEEP)) + SHOTS * KEEP) % (SHOTS * KEEP);
  }
}

export const digits = (market: Market) => Math.max(0, Math.round(-Math.log10(market.spec.tick)));
export const money = (market: Market, level: number) => market.price(level).toFixed(digits(market));
