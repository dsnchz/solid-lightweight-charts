import { type Accessor, createMemo, createSignal, onSettled } from "solid-js";

import { type Bar, KEEP, Market, type Spec, STEPS } from "./market";

/** An exchange for the weather and the light. None of these can be bought anywhere else. */
const SPECS: readonly Spec[] = [
  { id: "EMBER", name: "Ember", start: 182.4, tick: 0.01, temper: 1, seed: 11 },
  { id: "TIDE", name: "Tide", start: 64.2, tick: 0.005, temper: 0.8, seed: 23 },
  { id: "MOSS", name: "Moss", start: 21.75, tick: 0.0025, temper: 0.55, seed: 37 },
  { id: "SLEET", name: "Sleet", start: 1240, tick: 0.25, temper: 1.5, seed: 41 },
  { id: "GLINT", name: "Glint", start: 8.12, tick: 0.001, temper: 1.2, seed: 53 },
  { id: "DUSK", name: "Dusk", start: 412.5, tick: 0.05, temper: 0.9, seed: 67 },
  { id: "KELP", name: "Kelp", start: 33.1, tick: 0.0025, temper: 0.7, seed: 71 },
  { id: "THAW", name: "Thaw", start: 96.8, tick: 0.01, temper: 1.7, seed: 83 },
  { id: "OCHRE", name: "Ochre", start: 540, tick: 0.05, temper: 0.6, seed: 97 },
  { id: "HAZE", name: "Haze", start: 15.4, tick: 0.001, temper: 1.1, seed: 101 },
];

/** Minutes of the market's time to a second of yours. */
export const SPEEDS = [0, 1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];

const HISTORY = 900;
const SHORT_HISTORY = 240;

/** The markets, the clock that runs them, and how often their charts hear of it. */
export const createDesk = () => {
  const markets = SPECS.map((spec) => new Market(spec));
  const run = (market: Market, bars: number) => {
    for (let i = 0; i < bars * STEPS; i++) market.step();
  };
  run(markets[0]!, HISTORY);
  for (const market of markets.slice(1)) run(market, SHORT_HISTORY);

  const [chosen, setChosen] = createSignal(0);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [speed, setSpeed] = createSignal<Speed>(still ? 0 : 1);
  /** Three clocks: the big chart's, the book's, and the small charts'. */
  const [beat, setBeat] = createSignal(0);
  const [slow, setSlow] = createSignal(0);
  const [slowest, setSlowest] = createSignal(0);
  const [frames, setFrames] = createSignal(0);
  const market = createMemo(() => markets[chosen()]!);

  onSettled(() => {
    let frame = 0;
    let before = performance.now();
    let due = 0;
    let count = 0;
    let drawn = 0;
    let since = before;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const passed = Math.min(100, now - before);
      before = now;
      drawn++;
      if (now - since > 1000) {
        setFrames(Math.round((drawn * 1000) / (now - since)));
        drawn = 0;
        since = now;
      }
      due += (passed / 1000) * speed() * STEPS;
      const steps = Math.floor(due);
      due -= steps;
      for (let i = 0; i < steps; i++) {
        const tide = (Math.random() - 0.5) * 0.5;
        for (const each of markets) each.step(tide);
      }
      if (steps === 0) return;
      count++;
      if (count % 2 === 0) {
        market().snapshot();
        setBeat((n) => n + 1);
      }
      if (count % 6 === 0) setSlow((n) => n + 1);
      if (count % 20 === 0) setSlowest((n) => n + 1);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });

  /** After something the visitor did: everything hears of it now, also while the clock stands. */
  const poke = () => {
    market().snapshot();
    setBeat((n) => n + 1);
    setSlow((n) => n + 1);
  };

  return {
    markets,
    market,
    chosen,
    choose: (index: number) => {
      markets[index]!.snapshot();
      setChosen(index);
    },
    speed,
    setSpeed,
    beat,
    slow,
    slowest,
    frames,
    poke,
    news: (ticks: number) => {
      const here = market();
      for (const each of markets) {
        each.news(each === here ? ticks : ticks * (0.2 + Math.random() * 0.5));
      }
      poke();
    },
  };
};
export type Desk = ReturnType<typeof createDesk>;

/**
 * A row for each bar, made once: at a beat only the bar being made (and any new one) gets a new
 * row. The array is new every time, which is what tells the chart.
 */
export const createRows = <Row>(
  market: Accessor<Market>,
  beat: Accessor<number>,
  make: (bar: Bar, market: Market) => Row,
  most = KEEP,
) => {
  let of: Market | undefined;
  let done = 0;
  let rows: Row[] = [];
  return createMemo(
    () => {
      beat();
      const now = market();
      if (of !== now) {
        of = now;
        rows = [];
        done = Math.max(now.dropped, now.now + 1 - most);
      }
      // The last row was of a bar in the making.
      if (rows.length > 0) {
        rows.pop();
        done--;
      }
      rows = rows.slice();
      for (; done <= now.now; done++) rows.push(make(now.bars[done - now.dropped]!, now));
      if (rows.length > most) rows.splice(0, rows.length - most);
      return rows;
    },
    { equals: false },
  );
};
