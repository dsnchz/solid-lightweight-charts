export const BUY = "#74f0c9";
export const SELL = "#ffc2dc";
export const INK = "#0d0913";
export const TEXT = "#efe9f7";
export const QUIET = "#9d92ae";
export const LINE = "rgba(255,255,255,0.07)";

/** Cold to hot: nothing waits, a little, a lot, a wall. */
const STOPS: readonly (readonly [number, number, number, number])[] = [
  [0, 13, 9, 19],
  [0.22, 32, 16, 58],
  [0.42, 84, 22, 104],
  [0.6, 168, 38, 96],
  [0.76, 236, 92, 52],
  [0.9, 252, 180, 52],
  [1, 255, 250, 200],
];

/** A snapshot's byte to the pixel for it (little endian: alpha, blue, green, red). */
export const HEAT = Uint32Array.from({ length: 256 }, (_, byte) => {
  const t = Math.min(1, Math.max(0, (byte - 58) / 178)) ** 1.25;
  const to = Math.max(
    1,
    STOPS.findIndex(([at]) => at >= t),
  );
  const [from, r0, g0, b0] = STOPS[to - 1]!;
  const [until, r1, g1, b1] = STOPS[to]!;
  const k = (t - from) / (until - from);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
  return ((255 << 24) | (mix(b0, b1) << 16) | (mix(g0, g1) << 8) | mix(r0, r1)) >>> 0;
});
