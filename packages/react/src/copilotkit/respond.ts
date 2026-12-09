/**
 * Sends the answer of a form-tool call back through CopilotKit's `respond`.
 *
 * Why here and not in the component: these are the two places where a call could be answered twice
 * (a fast double submit, or an error report repeated by a remount), and they are easier to test as
 * plain functions.
 */
import { agulCopilotError } from './tool-call.js';

// CopilotKit's `respond` returns a promise; any return value is accepted
type Respond = (result: unknown) => unknown;

const reported = new Set<string>();

/**
 * Tells the model once per tool call that its form could not be drawn, so it can send a new one.
 * A module-level set, so a remount or React's double effect in dev doesn't report the same call twice.
 * Returns whether a report was sent.
 */
export function reportOnce(toolCallId: string, message: string, respond: Respond | undefined): boolean {
  if (!respond || reported.has(toolCallId)) return false;
  reported.add(toolCallId);
  try {
    void Promise.resolve(respond(agulCopilotError(message))).catch(() => reported.delete(toolCallId));
  } catch {
    reported.delete(toolCallId);
  }
  return true;
}

/**
 * Wraps an async function so a call made while one is still running is dropped. Why: a double click
 * or Enter pressed twice would send the same form to the agent twice. After a successful run every
 * later call is dropped too; a failed run can be retried. Returns whether it ran.
 */
export function oncePerFlight<A extends unknown[]>(run: (...args: A) => Promise<void>): (...args: A) => Promise<boolean> {
  let running = false;
  let answered = false;
  return async (...args: A) => {
    // why sticky after success: CopilotKit shares one `respond` across the hook, so a click after the
    // answer went out, before `status` turns complete, could answer the next parallel call instead
    if (running || answered) return false;
    running = true;
    try {
      await run(...args);
      answered = true;
      return true;
    } finally {
      running = false;
    }
  };
}

/** Sends the submitted values as the tool result, in the AGUL output shape: the values object itself. */
export async function respondWithValues(respond: Respond | undefined, values: Record<string, unknown>): Promise<void> {
  if (!respond) throw new Error('This form is no longer waiting for an answer.');
  await respond(values);
}
