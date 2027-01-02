import type { ChatAction } from './actions.js';
import type { ChatState } from './model.js';

/**
 * Composable event middleware that can inspect, transform, drop (`null`), or expand an incoming `ChatAction`
 * before it reaches the reducer (inspired by `@ag-ui/client` Middleware without RxJS dependency).
 */
export interface ChatMiddleware {
  readonly name?: string;
  onEvent?: (action: ChatAction, state: ChatState) => ChatAction | readonly ChatAction[] | null | undefined;
}

export type FilterToolCallsConfig =
  | { readonly allowedTools: readonly string[]; readonly disallowedTools?: never }
  | { readonly disallowedTools: readonly string[]; readonly allowedTools?: never };

/** Runs a chain of `ChatMiddleware` over a single `ChatAction`, returning 0..N resulting actions. */
export function runChatMiddleware(
  middlewares: readonly ChatMiddleware[],
  action: ChatAction,
  state: ChatState,
): ChatAction[] {
  if (middlewares.length === 0) return [action];
  let current: ChatAction[] = [action];
  for (let m = 0; m < middlewares.length; m += 1) {
    const handler = middlewares[m]?.onEvent;
    if (!handler) continue;
    const next: ChatAction[] = [];
    for (let i = 0; i < current.length; i += 1) {
      const a = current[i]!;
      const res = handler(a, state);
      if (res === null) continue;
      if (res === undefined) {
        next.push(a);
      } else if (Array.isArray(res)) {
        for (let j = 0; j < res.length; j += 1) next.push(res[j]!);
      } else {
        next.push(res as ChatAction);
      }
    }
    current = next;
    if (current.length === 0) return current;
  }
  return current;
}

const MAX_BLOCKED_TOOL_IDS = 4096;

/**
 * Middleware that allows or blocks tool calls by tool name, suppressing all lifecycle actions
 * (`tool-start`, `tool-input-delta`, `tool-input`, `tool-output`, `tool-error`, `tool-denied`,
 * `tool-approval-request`) belonging to blocked calls.
 */
export function createFilterToolCallsMiddleware(config: FilterToolCallsConfig): ChatMiddleware {
  const allowed = config.allowedTools ? new Set(config.allowedTools) : null;
  const disallowed = config.disallowedTools ? new Set(config.disallowedTools) : null;
  const blockedIds = new Set<string>();

  const rememberBlocked = (toolCallId: string): void => {
    if (blockedIds.has(toolCallId)) return;
    if (blockedIds.size >= MAX_BLOCKED_TOOL_IDS) {
      const oldest = blockedIds.values().next().value;
      if (oldest !== undefined) blockedIds.delete(oldest);
    }
    blockedIds.add(toolCallId);
  };

  const isBlockedName = (name: string): boolean => {
    if (allowed !== null) return !allowed.has(name);
    if (disallowed !== null) return disallowed.has(name);
    return false;
  };

  return {
    name: 'filter-tool-calls',
    onEvent(action) {
      if (action.type === 'reset') {
        blockedIds.clear();
        return action;
      }
      if (action.type === 'tool-start') {
        if (isBlockedName(action.toolName)) {
          rememberBlocked(action.toolCallId);
          return null;
        }
        return action;
      }
      if (
        action.type === 'tool-input-delta' ||
        action.type === 'tool-input' ||
        action.type === 'tool-output' ||
        action.type === 'tool-error' ||
        action.type === 'tool-denied' ||
        action.type === 'tool-approval-request'
      ) {
        if (blockedIds.has(action.toolCallId)) return null;
        if (action.type === 'tool-approval-request' && action.toolName && isBlockedName(action.toolName)) {
          rememberBlocked(action.toolCallId);
          return null;
        }
      }
      return action;
    },
  };
}

/**
 * Coalesces adjacent streaming delta actions (`text-delta`, `reasoning-delta`, `tool-input-delta`)
 * targeting the same message/part/tool into minimal replay logs without altering reducer semantics.
 */
export function compactEvents(actions: readonly ChatAction[]): ChatAction[] {
  const out: ChatAction[] = [];
  for (let i = 0; i < actions.length; i += 1) {
    const a = actions[i]!;
    const prev = out.length > 0 ? out[out.length - 1] : undefined;
    if (prev) {
      if (
        a.type === 'text-delta' &&
        prev.type === 'text-delta' &&
        a.messageId === prev.messageId &&
        a.partId === prev.partId
      ) {
        out[out.length - 1] = { ...prev, delta: prev.delta + a.delta };
        continue;
      }
      if (
        a.type === 'reasoning-delta' &&
        prev.type === 'reasoning-delta' &&
        a.messageId === prev.messageId &&
        a.partId === prev.partId
      ) {
        out[out.length - 1] = { ...prev, delta: prev.delta + a.delta };
        continue;
      }
      if (
        a.type === 'tool-input-delta' &&
        prev.type === 'tool-input-delta' &&
        a.toolCallId === prev.toolCallId
      ) {
        out[out.length - 1] = { ...prev, delta: prev.delta + a.delta };
        continue;
      }
    }
    out.push(a);
  }
  return out;
}
