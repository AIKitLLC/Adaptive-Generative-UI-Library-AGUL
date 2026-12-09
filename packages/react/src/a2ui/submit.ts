/**
 * Sends a submitted `AgulForm` to the agent the A2UI way.
 *
 * Why write, then dispatch: an A2UI event context can only carry values from the data model, by
 * binding (`{"values": {"@path": "/order"}}`). So the values go to the form's `value` path first, and
 * then the action is resolved and dispatched, exactly as the generic binder does for a `Button`.
 * The agent gets the whole object in one entry, or single fields if it binds `/order/name`.
 */
import type { ComponentContext } from '@a2ui/web_core/v1_0';
import { plainValues } from './form-props.js';

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === 'object' && value !== null && typeof (value as { then?: unknown }).then === 'function';

/** Writes the values to `valuePath`, then resolves and dispatches `action`. */
export async function submitAgulForm(
  context: ComponentContext,
  valuePath: string,
  action: Record<string, unknown>,
  values: unknown,
): Promise<void> {
  context.dataContext.set(valuePath, plainValues(values));
  // a function-call action runs on the renderer and is not sent as an event
  const isFunctionCall = typeof action.functionCall === 'object' && action.functionCall !== null;
  let resolved: unknown = context.dataContext.resolveAction(action, { userActivation: true });
  if (isThenable(resolved)) resolved = await resolved;
  if (isFunctionCall || resolved === undefined) return;
  await context.dispatchAction(resolved as Record<string, unknown>);
}

/**
 * Wraps an async function so a call made while one is still running is dropped. Why: a double click
 * or Enter pressed twice would send the same form to the agent twice.
 */
export function oncePerFlight<A extends unknown[]>(run: (...args: A) => Promise<void>): (...args: A) => Promise<boolean> {
  let running = false;
  return async (...args: A) => {
    if (running) return false;
    running = true;
    try {
      await run(...args);
      return true;
    } finally {
      running = false;
    }
  };
}
