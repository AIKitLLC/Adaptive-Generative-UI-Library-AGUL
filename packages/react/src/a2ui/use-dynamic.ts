/**
 * Subscribes to one A2UI dynamic value (a literal, an `@path` binding or a function call).
 *
 * Why not the generic binder: `AgulForm` is binderless so its JSON Schema is never read as bindings;
 * its few dynamic props are resolved here. A value that fails to resolve reads as `undefined` instead
 * of throwing, so a bad binding can't crash the surface.
 */
import React from 'react';
import type { DataContext } from '@a2ui/web_core/v1_0';

function resolveOnce(context: DataContext, raw: unknown): unknown {
  if (raw === undefined) return undefined;
  try {
    return context.resolveDynamicValue(raw);
  } catch {
    return undefined;
  }
}

export function useDynamicValue(context: DataContext, raw: unknown): unknown {
  const key = JSON.stringify(raw ?? null);
  const [value, setValue] = React.useState<unknown>(() => resolveOnce(context, raw));
  React.useEffect(() => {
    if (raw === undefined) return undefined;
    try {
      // the value may have changed since the render that read it (or `raw` now points elsewhere)
      const subscription = context.subscribeDynamicValue(raw, (next) => setValue(() => next));
      const current = subscription.value;
      queueMicrotask(() => setValue(() => current));
      return () => subscription.unsubscribe();
    } catch {
      return undefined;
    }
    // `key` stands for `raw`: the agent sends a new object for the same value on every update
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context, key]);
  return raw === undefined ? undefined : value;
}

/** A dynamic string prop, or `undefined` when it does not resolve to a non-empty string. */
export function useDynamicText(context: DataContext, raw: unknown): string | undefined {
  const value = useDynamicValue(context, raw);
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}
