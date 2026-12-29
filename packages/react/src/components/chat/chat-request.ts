import type { ChatBinding, OperationPage, SchemaObject, StreamFormat } from '@aikitstudio/agul-core';
import { defaultBody, plainHistory, type ChatProtocol, type ChatTurn } from '@aikitstudio/agul-chat';
import { extractChunkText, readPath } from '@aikitstudio/agul-chat/text';
import { describeApiError, responseError } from '../../http/errors.js';

// How a chat page from an OpenAPI operation talks to its endpoint: what it sends and how it reads the answer.

/** Join a base URL and API path without dropping the base path (mirrors `@aikitstudio/agul-core`'s `joinUrl`). */
export function chatApiUrl(baseUrl: string, apiEndpoint: string): string {
  if (!baseUrl) return apiEndpoint;
  let end = baseUrl.length;
  while (end > 0 && baseUrl.charCodeAt(end - 1) === 47) end -= 1;
  let start = 0;
  while (start < apiEndpoint.length && apiEndpoint.charCodeAt(start) === 47) start += 1;
  return `${baseUrl.slice(0, end)}/${apiEndpoint.slice(start)}`;
}

/**
 * The reply protocol to fix on the client. AG-UI and the AI SDK stream must be declared (AG-UI over SSE looks
 * like plain SSE); everything else is read from each response's headers, as ChatView always did.
 */
export function chatProtocol(stream: StreamFormat): ChatProtocol | undefined {
  return stream === 'ag-ui' || stream === 'ai-sdk' ? stream : undefined;
}

export function chatAccept(stream: StreamFormat): string {
  return stream === 'sse' || stream === 'ag-ui' || stream === 'ai-sdk'
    ? 'text/event-stream'
    : 'application/json, text/plain, */*';
}

/** Request fields each protocol fills itself (AG-UI `RunAgentInput`, the AI SDK chat request). */
const PROTOCOL_FIELDS: Record<ChatProtocol, string[]> = {
  'ag-ui': ['threadId', 'runId', 'parentRunId', 'state', 'messages', 'tools', 'context', 'forwardedProps', 'resume'],
  'ai-sdk': ['id', 'messages', 'trigger', 'messageId'],
  text: [],
  sse: [],
  ndjson: [],
  json: [],
};

/**
 * Body fields the user fills in the Settings form: all but the message, history and session, and for AG-UI and
 * the AI SDK all but the fields their protocol fills.
 */
export function settingsSchema(page: OperationPage): SchemaObject | undefined {
  const chat = page.chat!;
  const protocol = chatProtocol(page.stream);
  const reserved = new Set([chat.messageField, chat.historyField, chat.sessionField, ...(protocol ? PROTOCOL_FIELDS[protocol] : [])].filter(Boolean));
  const entries = Object.entries(page.body?.properties ?? {}).filter(([key]) => !reserved.has(key));
  if (entries.length === 0) return undefined;
  return {
    type: 'object',
    properties: Object.fromEntries(entries),
    required: (page.body?.required ?? []).filter((key) => !reserved.has(key)),
  };
}

export interface BodyInput {
  page: OperationPage;
  turn: ChatTurn;
  settings: Record<string, unknown>;
  session?: string;
}

/**
 * The request body. AG-UI and AI SDK endpoints get their protocol's own body, with the settings in AG-UI
 * `forwardedProps` or at the top level for the AI SDK (where `useChat({ body })` puts extra fields). Other
 * endpoints get the fields the page names.
 */
export function chatBody({ page, turn, settings, session }: BodyInput): Record<string, unknown> {
  const protocol = chatProtocol(page.stream);
  if (protocol === 'ag-ui') return { ...(defaultBody(protocol, turn) as Record<string, unknown>), forwardedProps: settings };
  if (protocol === 'ai-sdk') return { ...settings, ...(defaultBody(protocol, turn) as Record<string, unknown>) };

  const chat: ChatBinding = page.chat!;
  // the new user message is the last one; history is the turns before it
  const history = plainHistory(turn.text !== undefined ? turn.messages.slice(0, -1) : turn.messages);
  const body: Record<string, unknown> = { ...settings };
  if (chat.historyField && chat.historyField === chat.messageField) {
    // OpenAI-style: the whole conversation, new turn included, goes in one `messages` array
    body[chat.historyField] = [...history, { role: 'user', content: turn.text ?? '' }];
  } else {
    body[chat.messageField] = turn.text ?? '';
    if (chat.historyField) body[chat.historyField] = history;
  }
  if (chat.sessionField && session && chat.sessionField in (page.body?.properties ?? {})) body[chat.sessionField] = session;
  return body;
}

/** The reply text of a JSON answer: `replyPath` first, then the usual fields, then the JSON itself. */
export function replyTextOf(payload: unknown, replyPath: string | undefined): string {
  if (typeof payload === 'string') return payload;
  if (replyPath) {
    const value = readPath(payload, replyPath.split('.'));
    if (typeof value === 'string') return value;
  }
  return extractChunkText(payload) ?? JSON.stringify(payload, null, 2);
}

/** The conversation id a reply carries in the session field, if any. */
export function sessionOf(payload: unknown, sessionField: string | undefined): string | undefined {
  if (!sessionField || !payload || typeof payload !== 'object') return undefined;
  const value = (payload as Record<string, unknown>)[sessionField];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

/**
 * The runtime fetch, with AGUL's own wording for failures: a failed status or an unreachable API becomes the
 * same message the rest of AGUL shows. A stop is passed on untouched, so it is never shown as an error.
 */
export function chatFetch(base: (url: string, init?: RequestInit) => Promise<Response>): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let response: Response;
    try {
      response = await base(url, init);
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      throw new Error(describeApiError(error).message);
    }
    if (!response.ok) throw await responseError(response);
    return response;
  };
}
