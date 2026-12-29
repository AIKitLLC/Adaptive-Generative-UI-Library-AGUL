import type { ChatAction } from '../actions.js';
import type { ChatRole } from '../model.js';
import type { AgUiEvent, AgUiInterrupt, AgUiResumeEntry } from './ag-ui-events.js';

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
  /** Text message id -> the chat message it is shown in (the run's reply, or its own for user and system). */
  const textHost = new Map<string, string>();

  /** The run's one assistant message. */
  const replyId = () => (reply ??= `${runId ?? 'ag-ui'}:reply`);
  /** The chat message a text message's parts go into. */
  const hostOf = (messageId: string) => textHost.get(messageId) ?? replyId();

  function startText(messageId: string, value: unknown): ChatAction {
    const who = role(value);
    if (who === 'assistant') {
      reply ??= messageId;
      textHost.set(messageId, reply);
      return { type: 'message-start', messageId: reply, role: 'assistant' };
    }
    textHost.set(messageId, messageId);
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

  function decode(event: AgUiEvent): ChatAction[] {
    switch (event.type) {
      case 'TEXT_MESSAGE_CONTENT':
        return event.delta ? [{ type: 'text-delta', messageId: hostOf(event.messageId), partId: event.messageId, delta: event.delta }] : [];
      case 'TOOL_CALL_ARGS':
        return [{ type: 'tool-input-delta', toolCallId: event.toolCallId, delta: event.delta }];
      case 'TOOL_CALL_START':
        return [{ type: 'tool-start', messageId: replyId(), toolCallId: event.toolCallId, toolName: event.toolCallName }];
      case 'TOOL_CALL_END':
        return [{ type: 'tool-input', toolCallId: event.toolCallId }];
      case 'TOOL_CALL_RESULT':
        return [{ type: 'tool-output', toolCallId: event.toolCallId, output: event.content }];
      case 'RUN_STARTED':
        runId = event.runId;
        reply = undefined;
        return [{ type: 'run-start', runId: event.runId }];
      case 'RUN_FINISHED': {
        const outcome = event.outcome;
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
        return [
          {
            type: 'run-error',
            message: str(event.message) ? event.message : 'Run failed',
            ...(str(event.code) ? { code: event.code } : {}),
            ...(reply ? { messageId: reply } : {}),
          },
        ];
      case 'TEXT_MESSAGE_START':
        return [startText(event.messageId, event.role)];
      case 'TEXT_MESSAGE_END':
        return [{ type: 'text-end', messageId: hostOf(event.messageId), partId: event.messageId }];
      case 'TEXT_MESSAGE_CHUNK': {
        const id = event.messageId ?? chunkText;
        if (!id) return [];
        const out: ChatAction[] = [];
        if (id !== chunkText) {
          if (chunkText) out.push({ type: 'text-end', messageId: hostOf(chunkText), partId: chunkText });
          chunkText = id;
          out.push(startText(id, event.role));
        }
        if (event.delta) out.push({ type: 'text-delta', messageId: hostOf(id), partId: id, delta: event.delta });
        return out;
      }
      case 'TOOL_CALL_CHUNK': {
        const id = event.toolCallId ?? chunkTool;
        if (!id) return [];
        const out: ChatAction[] = [];
        if (id !== chunkTool) {
          if (chunkTool) out.push({ type: 'tool-input', toolCallId: chunkTool });
          chunkTool = id;
          if (!str(event.toolCallName)) return out;
          out.push({ type: 'tool-start', messageId: replyId(), toolCallId: id, toolName: event.toolCallName });
        }
        if (event.delta) out.push({ type: 'tool-input-delta', toolCallId: id, delta: event.delta });
        return out;
      }
      case 'REASONING_MESSAGE_START':
        return [];
      case 'REASONING_MESSAGE_CONTENT':
        return event.delta ? [{ type: 'reasoning-delta', messageId: replyId(), partId: event.messageId, delta: event.delta }] : [];
      case 'REASONING_MESSAGE_END':
        return [{ type: 'reasoning-end', messageId: replyId(), partId: event.messageId }];
      case 'REASONING_MESSAGE_CHUNK': {
        const id = event.messageId ?? chunkReasoning;
        if (!id) return [];
        const out: ChatAction[] = [];
        if (chunkReasoning && id !== chunkReasoning) out.push({ type: 'reasoning-end', messageId: replyId(), partId: chunkReasoning });
        chunkReasoning = id;
        if (event.delta) out.push({ type: 'reasoning-delta', messageId: replyId(), partId: id, delta: event.delta });
        return out;
      }
      case 'CUSTOM':
        return [{ type: 'data', messageId: replyId(), name: event.name, data: event.value }];
    }
  }

  return (raw: unknown): ChatAction[] => {
    if (raw === null || typeof raw !== 'object') return [];
    const rec = raw as Record<string, unknown>;
    const type = rec.type;
    if (typeof type !== 'string') return [];

    // Fast zero-alloc path when no *_CHUNK sequence is currently open (>99.9% of events)
    if (chunkText === undefined && chunkTool === undefined && chunkReasoning === undefined) {
      if (!wellFormed(rec, type)) return [];
      return decode(raw as AgUiEvent);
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
    if (!wellFormed(rec, type)) return closed;
    const decoded = decode(raw as AgUiEvent);
    if (closed.length === 0) return decoded;
    for (let i = 0; i < decoded.length; i += 1) closed.push(decoded[i]!);
    return closed;
  };
}

/** Events this decoder reads, with the fields that must be strings. Null-safe Map avoids Object.prototype hits. */
const REQUIRED = new Map<string, readonly string[]>(
  'RUN_STARTED:runId;RUN_FINISHED:;RUN_ERROR:;TEXT_MESSAGE_START:messageId;TEXT_MESSAGE_CONTENT:messageId,delta;TEXT_MESSAGE_END:messageId;TEXT_MESSAGE_CHUNK:;TOOL_CALL_START:toolCallId,toolCallName;TOOL_CALL_ARGS:toolCallId,delta;TOOL_CALL_END:toolCallId;TOOL_CALL_CHUNK:;TOOL_CALL_RESULT:toolCallId;REASONING_MESSAGE_START:messageId;REASONING_MESSAGE_CONTENT:messageId,delta;REASONING_MESSAGE_END:messageId;REASONING_MESSAGE_CHUNK:;CUSTOM:name'
    .split(';')
    .map((entry) => {
      const [k, v] = entry.split(':') as [string, string];
      return [k, v ? v.split(',') : []] as const;
    }),
);

function wellFormed(event: Record<string, unknown>, type: string): boolean {
  const fields = REQUIRED.get(type);
  if (fields === undefined) return false;
  for (let i = 0; i < fields.length; i += 1) {
    if (typeof event[fields[i]!] !== 'string') return false;
  }
  return true;
}

/**
 * The resume entry that answers an approval interrupt on the next run. AG-UI leaves the payload to the agent,
 * so `{ approved, reason }` is a default; pass your own when the agent expects another shape.
 */
export function agUiResume(approvalId: string, approved: boolean, reason?: string, payload?: unknown): AgUiResumeEntry {
  return { interruptId: approvalId, status: 'resolved', payload: payload ?? (reason === undefined ? { approved } : { approved, reason }) };
}
