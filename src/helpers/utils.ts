import type { JSX } from "@solidjs/web";
import type { IChartApiBase, IPaneApi, MouseEventHandler, Time } from "lightweight-charts";
import { type Accessor, createEffect, type Merge, merge } from "solid-js";

import type { PanePrimitive } from "../types";

/**
 * Props with defaults, where an explicit `undefined` prop falls back to its default. Solid 2's
 * `merge` lets `undefined` override (1.x `mergeProps` did not), which would turn conditional props
 * such as `markers={show() ? fn : undefined}` into crashes.
 *
 * Same signature and result type as `merge(defaults, props)`. Each defaulted key is a getter that
 * reads only its own prop, so tracking stays per key.
 */
export const mergeDefaults = <D extends object, P extends object>(
  defaults: D,
  props: P,
): Merge<[D, P]> => {
  const resolved = {};

  for (const key of Reflect.ownKeys(defaults)) {
    Object.defineProperty(resolved, key, {
      enumerable: true,
      get: () => {
        const value = (props as Record<PropertyKey, unknown>)[key];
        return value === undefined ? (defaults as Record<PropertyKey, unknown>)[key] : value;
      },
    });
  }

  return merge(props, resolved) as unknown as Merge<[D, P]>;
};

/**
 * The `error` arm for effects that read user props. A computation error (such as a rejected async
 * prop) goes to the nearest `<Errored>` instead of being logged and skipped.
 */
export const throwToBoundary = (error: unknown): never => {
  throw error;
};

/**
 * Attaches pane primitives to a pane, and detaches them when they change, when the pane changes,
 * or on disposal.
 *
 * @param pane - The pane, or `undefined` until there is one
 * @param primitives - The primitives to attach
 * @param onAttached - Called after the primitives are attached
 * @param onDetached - Called after the primitives are detached
 */
export const createPanePrimitivesEffect = <HorzScaleItem = Time>(
  pane: Accessor<IPaneApi<HorzScaleItem> | undefined>,
  primitives: Accessor<PanePrimitive<HorzScaleItem>[]>,
  onAttached: (primitives: PanePrimitive<HorzScaleItem>[]) => void,
  onDetached: (primitives: PanePrimitive<HorzScaleItem>[]) => void,
) => {
  createEffect(
    () => ({ pane: pane(), primitives: primitives() }),
    ({ pane, primitives }) => {
      if (!pane) return;

      for (const primitive of primitives) pane.attachPrimitive(primitive);
      onAttached(primitives);

      return () => {
        for (const primitive of primitives) pane.detachPrimitive(primitive);
        onDetached(primitives);
      };
    },
  );
};

type ChartSubscriptionMethod<HorzScaleItem = Time> = keyof Pick<
  IChartApiBase<HorzScaleItem>,
  "subscribeClick" | "subscribeDblClick" | "subscribeCrosshairMove"
>;
type ChartUnubscriptionMethod<HorzScaleItem = Time> = keyof Pick<
  IChartApiBase<HorzScaleItem>,
  "unsubscribeClick" | "unsubscribeDblClick" | "unsubscribeCrosshairMove"
>;

/**
 * Subscribes the chart to `handlers` once the chart exists, and re-subscribes whenever the
 * handlers prop changes. The previous handlers are unsubscribed first, and all of them on disposal.
 */
export const createSubscriptionEffect = <HorzScaleItem = Time>(
  chart: Accessor<Omit<IChartApiBase<HorzScaleItem>, "addSeries"> | undefined>,
  methods: [ChartSubscriptionMethod<HorzScaleItem>, ChartUnubscriptionMethod<HorzScaleItem>],
  handlers: Accessor<
    MouseEventHandler<HorzScaleItem> | MouseEventHandler<HorzScaleItem>[] | undefined
  >,
) => {
  createEffect(() => ({ chart: chart(), handlers: handlers() }), {
    effect: ({ chart, handlers }) => {
      if (!chart || !handlers) return;
      const [subscribe, unsubscribe] = methods;
      const list = Array.isArray(handlers) ? handlers : [handlers];

      for (const handler of list) {
        chart[subscribe](handler);
      }

      return () => {
        for (const handler of list) {
          chart[unsubscribe](handler);
        }
      };
    },
    error: throwToBoundary,
  });
};

/**
 * Hands `el` to a component's `ref` prop. Solid compiles a variable ref (`ref={el}`) to a
 * callback, so at runtime a ref is a callback or a (possibly nested) array of them.
 */
export const applyRef = <T>(ref: JSX.Ref<T>, el: T) => {
  if (Array.isArray(ref)) {
    for (const entry of ref) applyRef(entry, el);
  } else if (typeof ref === "function") {
    (ref as (el: T) => void)(el);
  }
};
