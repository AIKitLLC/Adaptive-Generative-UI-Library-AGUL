import type { DesktopRpcPatch } from './types';

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function mapHarnessRpcEvent(lineOrObj: string | Record<string, unknown>): DesktopRpcPatch {
  let obj: Record<string, unknown> | null;
  if (typeof lineOrObj === 'string') {
    const trimmed = lineOrObj.trim();
    if (!trimmed) {
      return { kind: 'ignore', targetPane: 'none', eventType: '' };
    }
    try {
      obj = asRecord(JSON.parse(trimmed));
    } catch {
      return {
        kind: 'invalid',
        targetPane: 'none',
        eventType: 'malformed_json',
        rawError: 'Failed to parse JSONL RPC event',
      };
    }
  } else {
    obj = asRecord(lineOrObj);
  }

  if (!obj || typeof obj.type !== 'string') {
    return {
      kind: 'invalid',
      targetPane: 'none',
      eventType: 'missing_type',
      rawError: 'RPC event must be an object with string "type"',
    };
  }

  const evType = obj.type;

  switch (evType) {
    case 'agent_start':
    case 'turn_start':
      return { kind: 'status-busy', targetPane: 'status-bar', eventType: evType, busy: true };

    case 'agent_settled':
      return { kind: 'status-idle', targetPane: 'status-bar', eventType: evType, busy: false };

    case 'agent_end':
    case 'turn_end':
      return { kind: 'chat-message-end', targetPane: 'chat-thread', eventType: evType, busy: false };

    case 'message_update': {
      const ame = asRecord(obj.assistantMessageEvent);
      if (!ame || typeof ame.type !== 'string') {
        return { kind: 'ignore', targetPane: 'none', eventType: evType };
      }
      if (ame.type === 'text_delta' && typeof ame.delta === 'string') {
        return { kind: 'chat-stream', targetPane: 'chat-thread', eventType: evType, text: ame.delta };
      }
      if (ame.type === 'thinking_delta' && typeof ame.delta === 'string') {
        return { kind: 'chat-reasoning', targetPane: 'chat-thread', eventType: evType, text: ame.delta };
      }
      return { kind: 'ignore', targetPane: 'none', eventType: evType };
    }

    case 'tool_execution_start':
      return {
        kind: 'tool-activity',
        targetPane: 'agent-team',
        eventType: evType,
        toolName: typeof obj.toolName === 'string' ? obj.toolName : undefined,
        callId: typeof obj.toolCallId === 'string' ? obj.toolCallId : undefined,
        busy: true,
      };

    case 'tool_execution_end':
      return {
        kind: 'tool-activity',
        targetPane: 'agent-team',
        eventType: evType,
        toolName: typeof obj.toolName === 'string' ? obj.toolName : undefined,
        callId: typeof obj.toolCallId === 'string' ? obj.toolCallId : undefined,
        ok: typeof obj.isError === 'boolean' ? !obj.isError : true,
        busy: false,
      };

    case 'approval_request':
      return {
        kind: 'approval-modal',
        targetPane: 'approval-sheet',
        eventType: evType,
        toolName: typeof obj.toolName === 'string' ? obj.toolName : undefined,
        callId: typeof obj.id === 'string' ? obj.id : undefined,
        text: typeof obj.summary === 'string' ? obj.summary : undefined,
      };

    default:
      return { kind: 'ignore', targetPane: 'none', eventType: evType };
  }
}
