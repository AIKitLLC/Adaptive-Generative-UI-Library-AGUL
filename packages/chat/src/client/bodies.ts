import type { ChatMessage, ToolPart } from '../model.js';
import { messageText } from '../model.js';
import { forEachPart } from '../parts-list.js';
import { agUiResume } from '../protocols/ag-ui.js';
import type { ChatProtocol } from './protocol.js';

export interface ApprovalAnswer {
  approvalId: string;
  toolCallId: string;
  approved: boolean;
  reason?: string;
}

/** Everything a request body can be built from. `text` is unset when the request only carries approval answers. */
export interface ChatTurn {
  threadId: string;
  runId: string;
  text?: string;
  /** The conversation so far, the new user message included. */
  messages: ChatMessage[];
  /** Answers the user gave since the last request. */
  approvals: ApprovalAnswer[];
}

/** `[{ role, content }]`, the history shape most chat endpoints take. */
export function plainHistory(messages: ChatMessage[]): { role: string; content: string }[] {
  const out: { role: string; content: string }[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i]!;
    const content = messageText(message);
    if (content !== '') out.push({ role: message.role, content });
  }
  return out;
}

function aiSdkPart(part: ChatMessage['parts'][number]): Record<string, unknown> {
  if (part.type === 'text') return { type: 'text', text: part.text };
  if (part.type === 'reasoning') return { type: 'reasoning', text: part.text };
  if (part.type === 'data') return { type: `data-${part.name}`, ...(part.id ? { id: part.id } : {}), data: part.data };
  if (part.type === 'file') {
    return {
      type: 'file',
      filename: part.name,
      mediaType: part.mediaType,
      ...(part.url !== undefined ? { url: part.url } : {}),
    };
  }
  if (part.type === 'source') {
    return part.sourceType === 'url'
      ? {
          type: 'source-url',
          sourceId: part.id,
          ...(part.url !== undefined ? { url: part.url } : {}),
          ...(part.title !== undefined ? { title: part.title } : {}),
        }
      : {
          type: 'source-document',
          sourceId: part.id,
          ...(part.title !== undefined ? { title: part.title } : {}),
          ...(part.mediaType !== undefined ? { mediaType: part.mediaType } : {}),
        };
  }
  const tool: ToolPart = part;
  return {
    type: `tool-${tool.toolName}`,
    toolCallId: tool.toolCallId,
    state: tool.state,
    input: tool.input,
    ...(tool.output !== undefined ? { output: tool.output } : {}),
    ...(tool.errorText !== undefined ? { errorText: tool.errorText } : {}),
    ...(tool.approval ? { approval: tool.approval } : {}),
  };
}

/**
 * Default request bodies, one per protocol. A host whose endpoint wants another shape passes `body` to the
 * client instead. These follow each protocol's own request: AG-UI `RunAgentInput`, and the AI SDK chat request
 * (`{ id, messages }` with `UIMessage`-shaped parts, approval answers inside the tool parts).
 */
export function defaultBody(protocol: ChatProtocol | undefined, turn: ChatTurn): unknown {
  if (protocol === 'ag-ui') {
    return {
      threadId: turn.threadId,
      runId: turn.runId,
      messages: turn.messages.map((message) => ({ id: message.id, role: message.role, content: messageText(message) })),
      tools: [],
      context: [],
      ...(turn.approvals.length ? { resume: turn.approvals.map((answer) => agUiResume(answer.approvalId, answer.approved, answer.reason)) } : {}),
    };
  }
  if (protocol === 'ai-sdk') {
    return {
      id: turn.threadId,
      messages: turn.messages.map((message) => {
        const parts: Record<string, unknown>[] = [];
        forEachPart(message.parts, (part) => {
          parts.push(aiSdkPart(part));
        });
        return { id: message.id, role: message.role, parts };
      }),
    };
  }
  return { ...(turn.text !== undefined ? { message: turn.text } : {}), messages: plainHistory(turn.messages), ...(turn.approvals.length ? { approvals: turn.approvals } : {}) };
}
