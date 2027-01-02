import { applyJsonPatch, type JsonPatchOp } from '@aikitstudio/agul-patch';
import type { ChatAction } from '../actions.js';
import type { ChatRole } from '../model.js';
import type { AgUiInterrupt, AgUiResumeEntry } from './ag-ui-events.js';

const str = (value: unknown): value is string => typeof value === 'string';

function role(value: unknown): ChatRole {
  if (value === 'user') return 'user';
  if (value === 'system' || value === 'developer') return 'system';
  return 'assistant';
}

/**
 * Turns AG-UI events into chat actions. Stateful to follow the `*_CHUNK` events, which may leave out the ids of
 * the message or tool call they continue, and to keep one run's reply in one message: reasoning, tool calls and
 * text of a run go into the run's assistant message (the first assistant message id seen, else one made from the
 * run id), so a UI shows one bubble per reply whatever order they come in. Events it does not use (state, steps,
 * activity, raw) give []. An interrupt that names a tool call becomes an approval request; nothing is approved here.
 */
export function createAgUiDecoder(): (event: unknown) => ChatAction[] {
  let reply: string | undefined;
  let runId: string | undefined;
  let chunkText: string | undefined;
  let chunkTool: string | undefined;
  let chunkReasoning: string | undefined;
  /** Single-entry hot cache avoids `textHost.get()` hash lookups across consecutive tokens of the same text part. */
  let lastTextId: string | undefined;
  let lastTextHost: string | undefined;
  /** Text message id -> the chat message it is shown in (the run's reply, or its own for user and system). */
  const textHost = new Map<string, string>();
  /** Bounded activity snapshot store for RFC 6902 `ACTIVITY_DELTA` updates. */
  const activities = new Map<string, unknown>();

  /** The run's one assistant message. */
  const replyId = () => (reply ??= `${runId ?? 'ag-ui'}:reply`);
  /** The chat message a text message's parts go into. */
  const hostOf = (messageId: string): string => {
    if (messageId === lastTextId && lastTextHost !== undefined) return lastTextHost;
    const host = textHost.get(messageId) ?? replyId();
    lastTextId = messageId;
    lastTextHost = host;
    return host;
  };

  function startText(messageId: string, value: unknown): ChatAction {
    const who = role(value);
    if (who === 'assistant') {
      reply ??= messageId;
      textHost.set(messageId, reply);
      lastTextId = messageId;
      lastTextHost = reply;
      return { type: 'message-start', messageId: reply, role: 'assistant' };
    }
    textHost.set(messageId, messageId);
    lastTextId = messageId;
    lastTextHost = messageId;
    return { type: 'message-start', messageId, role: who };
  }

  /** A chunk run ends when any other kind of event arrives. */
  function closeChunks(keep?: 'text' | 'tool' | 'reasoning'): ChatAction[] {
    const out: ChatAction[] = [];
    if (keep !== 'text' && chunkText) {
      out.push({ type: 'text-end', messageId: hostOf(chunkText), partId: chunkText });
      chunkText = undefined;
    }
    if (keep !== 'tool' && chunkTool) {
      out.push({ type: 'tool-input', toolCallId: chunkTool });
      chunkTool = undefined;
    }
    if (keep !== 'reasoning' && chunkReasoning) {
      out.push({ type: 'reasoning-end', messageId: replyId(), partId: chunkReasoning });
      chunkReasoning = undefined;
    }
    return out;
  }

  function interrupt(item: AgUiInterrupt): ChatAction {
    // `message` is the human-readable prompt; `reason` is the agent's own open label, not meant for people.
    // `messageId` lets the reducer show an approval for a call this UI never saw (from a reload or a subagent)
    if (str(item.toolCallId)) {
      return {
        type: 'tool-approval-request',
        toolCallId: item.toolCallId,
        approvalId: item.id,
        messageId: replyId(),
        ...(str(item.message) ? { reason: item.message } : {}),
        ...(str(item.expiresAt) ? { expiresAt: item.expiresAt } : {}),
      };
    }
    return { type: 'data', messageId: replyId(), name: 'interrupt', id: item.id, data: item };
  }

  // Single fused switch: validates required fields with monomorphic static property loads
  // instead of a Map lookup + megamorphic keyed `event[field]` loop on every event.
  function decodeValidated(rec: Record<string, unknown>, type: string): ChatAction[] {
    switch (type) {
      case 'TEXT_MESSAGE_CONTENT':
        return str(rec.messageId) && str(rec.delta) && rec.delta
          ? [{ type: 'text-delta', messageId: hostOf(rec.messageId), partId: rec.messageId, delta: rec.delta }]
          : [];
      case 'TOOL_CALL_ARGS':
        return str(rec.toolCallId) && str(rec.delta)
          ? [{ type: 'tool-input-delta', toolCallId: rec.toolCallId, delta: rec.delta }]
          : [];
      case 'TOOL_CALL_START':
        return str(rec.toolCallId) && str(rec.toolCallName)
          ? [{ type: 'tool-start', messageId: replyId(), toolCallId: rec.toolCallId, toolName: rec.toolCallName }]
          : [];
      case 'TOOL_CALL_END':
        return str(rec.toolCallId) ? [{ type: 'tool-input', toolCallId: rec.toolCallId }] : [];
      case 'TOOL_CALL_RESULT':
        return str(rec.toolCallId) ? [{ type: 'tool-output', toolCallId: rec.toolCallId, output: rec.content }] : [];
      case 'RUN_STARTED':
        if (!str(rec.runId)) return [];
        runId = rec.runId;
        reply = lastTextId = lastTextHost = undefined;
        textHost.clear();
        activities.clear();
        return [{ type: 'run-start', runId }];
      case 'RUN_FINISHED': {
        const outcome = rec.outcome as { type?: unknown; interrupts?: AgUiInterrupt[] } | undefined;
        if (outcome?.type === 'cancelled') return [{ type: 'run-abort' }];
        if (outcome?.type === 'interrupt' && Array.isArray(outcome.interrupts)) {
          const out: ChatAction[] = [];
          for (let i = 0; i < outcome.interrupts.length; i += 1) {
            const item = outcome.interrupts[i];
            if (item && str(item.id)) out.push(interrupt(item));
          }
          out.push({ type: 'run-finish' });
          return out;
        }
        return [{ type: 'run-finish' }];
      }
      case 'RUN_ERROR':
        return [{ type: 'run-error', message: str(rec.message) ? rec.message : 'Run failed', ...(str(rec.code) ? { code: rec.code } : {}), ...(reply ? { messageId: reply } : {}) }];
      case 'TEXT_MESSAGE_START':
        return str(rec.messageId) ? [startText(rec.messageId, rec.role)] : [];
      case 'TEXT_MESSAGE_END':
        return str(rec.messageId) ? [{ type: 'text-end', messageId: hostOf(rec.messageId), partId: rec.messageId }] : [];
      case 'TEXT_MESSAGE_CHUNK': {
        const id = str(rec.messageId) ? rec.messageId : chunkText;
        if (!id) return [];
        const out: ChatAction[] = [];
        if (id !== chunkText) {
          if (chunkText) out.push({ type: 'text-end', messageId: hostOf(chunkText), partId: chunkText });
          chunkText = id;
          out.push(startText(id, rec.role));
        }
        if (str(rec.delta) && rec.delta) out.push({ type: 'text-delta', messageId: hostOf(id), partId: id, delta: rec.delta });
        return out;
      }
      case 'TOOL_CALL_CHUNK': {
        const id = str(rec.toolCallId) ? rec.toolCallId : chunkTool;
        if (!id) return [];
        const out: ChatAction[] = [];
        if (id !== chunkTool) {
          if (chunkTool) out.push({ type: 'tool-input', toolCallId: chunkTool });
          chunkTool = id;
          if (!str(rec.toolCallName)) return out;
          out.push({ type: 'tool-start', messageId: replyId(), toolCallId: id, toolName: rec.toolCallName });
        }
        if (str(rec.delta) && rec.delta) out.push({ type: 'tool-input-delta', toolCallId: id, delta: rec.delta });
        return out;
      }
      case 'REASONING_MESSAGE_START':
        return [];
      case 'REASONING_MESSAGE_CONTENT':
        return str(rec.messageId) && str(rec.delta) && rec.delta
          ? [{ type: 'reasoning-delta', messageId: replyId(), partId: rec.messageId, delta: rec.delta }]
          : [];
      case 'REASONING_MESSAGE_END':
        return str(rec.messageId) ? [{ type: 'reasoning-end', messageId: replyId(), partId: rec.messageId }] : [];
      case 'REASONING_MESSAGE_CHUNK': {
        const id = str(rec.messageId) ? rec.messageId : chunkReasoning;
        if (!id) return [];
        const out: ChatAction[] = [];
        if (chunkReasoning && id !== chunkReasoning) out.push({ type: 'reasoning-end', messageId: replyId(), partId: chunkReasoning });
        chunkReasoning = id;
        if (str(rec.delta) && rec.delta) out.push({ type: 'reasoning-delta', messageId: replyId(), partId: id, delta: rec.delta });
        return out;
      }
      case 'CUSTOM':
        return str(rec.name) ? [{ type: 'data', messageId: replyId(), name: rec.name, data: rec.value }] : [];
      case 'STATE_SNAPSHOT':
        return Object.hasOwn(rec, 'snapshot') ? [{ type: 'state-snapshot', state: rec.snapshot }] : [];
      case 'STATE_DELTA':
        return Array.isArray(rec.delta) ? [{ type: 'state-delta', delta: rec.delta as JsonPatchOp[] }] : [];
      case 'ACTIVITY_SNAPSHOT': {
        const id = str(rec.messageId) ? rec.messageId : undefined;
        if (!id || !Object.hasOwn(rec, 'content')) return [];
        if (activities.size >= 256) activities.clear();
        activities.set(id, rec.content);
        return [
          {
            type: 'data',
            messageId: replyId(),
            name: str(rec.activityType) ? `activity:${rec.activityType}` : 'activity',
            id,
            data: rec.content,
          },
        ];
      }
      case 'ACTIVITY_DELTA': {
        const id = str(rec.messageId) ? rec.messageId : undefined;
        if (!id || !Array.isArray(rec.patch)) return [];
        const base = activities.get(id) ?? {};
        let next: unknown;
        try {
          next = applyJsonPatch(base, rec.patch as JsonPatchOp[]);
        } catch {
          return [];
        }
        if (activities.size >= 256) activities.clear();
        activities.set(id, next);
        return [
          {
            type: 'data',
            messageId: replyId(),
            name: str(rec.activityType) ? `activity:${rec.activityType}` : 'activity',
            id,
            data: next,
          },
        ];
      }
      default:
        return [];
    }
  }

  return (raw: unknown): ChatAction[] => {
    if (raw === null || typeof raw !== 'object') return [];
    const rec = raw as Record<string, unknown>;
    const type = rec.type;
    if (typeof type !== 'string') return [];

    // Fast zero-alloc path when no *_CHUNK sequence is currently open (>99.9% of events)
    if (chunkText === undefined && chunkTool === undefined && chunkReasoning === undefined) {
      return decodeValidated(rec, type);
    }

    const kind =
      type === 'TEXT_MESSAGE_CHUNK'
        ? 'text'
        : type === 'TOOL_CALL_CHUNK'
          ? 'tool'
          : type === 'REASONING_MESSAGE_CHUNK'
            ? 'reasoning'
            : undefined;
    const closed = closeChunks(kind);
    const decoded = decodeValidated(rec, type);
    if (closed.length === 0) return decoded;
    for (let i = 0; i < decoded.length; i += 1) closed.push(decoded[i]!);
    return closed;
  };
}

/**
 * The resume entry that answers an approval interrupt on the next run. AG-UI leaves the payload to the agent,
 * so `{ approved, reason }` is a default; pass your own when the agent expects another shape.
 */
export function agUiResume(approvalId: string, approved: boolean, reason?: string, payload?: unknown): AgUiResumeEntry {
  return { interruptId: approvalId, status: 'resolved', payload: payload ?? (reason === undefined ? { approved } : { approved, reason }) };
}
