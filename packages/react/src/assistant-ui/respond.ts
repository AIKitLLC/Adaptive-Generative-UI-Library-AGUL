/**
 * Answers an assistant-ui form-tool call through `addResult`.
 *
 * Why here and not in the component: these are the places where a call could be answered twice (a fast
 * double submit, or an error report repeated by a remount), and they are easier to test as functions.
 */
import { agulAssistantError } from './tool-call.js';

type AddResult = (result: never) => void;

const reported = new Set<string>();

/**
 * Tells the model once per tool call that its form could not be drawn, so it can send a new one.
 * A module-level set, so a remount or React's double effect in dev doesn't report the same call twice.
 * Returns whether a report was sent.
 */
export function reportOnce(toolCallId: string, message: string, addResult: AddResult | undefined): boolean {
  if (!addResult || reported.has(toolCallId)) return false;
  reported.add(toolCallId);
  try {
    addResult(agulAssistantError(message) as never);
  } catch {
    // not reported: the next mount of this call tries again
    reported.delete(toolCallId);
    return false;
  }
  return true;
}

/** Sends the submitted values as the tool result, in the AGUL output shape: the values object itself. */
export function answerWithValues(addResult: AddResult | undefined, values: Record<string, unknown>): void {
  if (!addResult) throw new Error('This form is no longer waiting for an answer.');
  addResult(values as never);
}
