import { describe, it, expect } from 'vite-plus/test';
import type { OperationPage } from '@aikitstudio/agul-core';
import type { ChatMessage, ChatTurn } from '@aikitstudio/agul-chat';
import { chatAccept, chatBody, chatFetch, chatProtocol, replyTextOf, sessionOf, settingsSchema } from './chat-request.js';

const page = (over: Partial<OperationPage> = {}): OperationPage => ({
  operationId: 'chat',
  kind: 'chat',
  label: 'Chat',
  group: 'chat',
  path: '/_/chat',
  method: 'post',
  apiEndpoint: '/chat',
  parameters: [],
  stream: 'sse',
  decidedBy: 'spec',
  body: {
    type: 'object',
    properties: { message: { type: 'string' }, history: { type: 'array' }, session_id: { type: 'string' }, persona: { type: 'string' } },
    required: ['message', 'persona'],
  },
  chat: { messageField: 'message', historyField: 'history', sessionField: 'session_id' },
  ...over,
});

const text = (id: string, role: ChatMessage['role'], value: string): ChatMessage => ({ id, role, parts: [{ type: 'text', id, text: value, done: true }] });
const turn = (over: Partial<ChatTurn> = {}): ChatTurn => ({
  threadId: 'th1',
  runId: 'r2',
  text: 'And my career?',
  messages: [text('u1', 'user', 'Will I find love?'), text('a1', 'assistant', 'Yes'), text('u2', 'user', 'And my career?')],
  approvals: [],
  ...over,
});

describe('chat page protocol', () => {
  it('fixes only AG-UI and the AI SDK stream, and asks for SSE when the reply is framed as SSE', () => {
    expect(chatProtocol('ag-ui')).toBe('ag-ui');
    expect(chatProtocol('ai-sdk')).toBe('ai-sdk');
    expect(chatProtocol('sse')).toBeUndefined();
    expect(chatProtocol('none')).toBeUndefined();
    expect(chatAccept('ag-ui')).toBe('text/event-stream');
    expect(chatAccept('none')).toBe('application/json, text/plain, */*');
  });

  it('puts every body field but message, history and session in Settings', () => {
    expect(settingsSchema(page())).toEqual({ type: 'object', properties: { persona: { type: 'string' } }, required: ['persona'] });
    expect(settingsSchema(page({ body: { type: 'object', properties: { message: { type: 'string' } } } }))).toBeUndefined();
  });

  it('keeps the fields AG-UI and the AI SDK fill themselves out of Settings', () => {
    const agUi = page({
      stream: 'ag-ui',
      chat: { messageField: 'messages' },
      body: { type: 'object', properties: { threadId: { type: 'string' }, runId: { type: 'string' }, messages: { type: 'array' }, tools: { type: 'array' }, context: { type: 'array' }, forwardedProps: { type: 'object' }, resume: { type: 'array' }, tone: { type: 'string' } }, required: ['threadId', 'runId', 'messages'] },
    });
    expect(settingsSchema(agUi)).toEqual({ type: 'object', properties: { tone: { type: 'string' } }, required: [] });
    const aiSdk = page({ stream: 'ai-sdk', chat: { messageField: 'messages' }, body: { type: 'object', properties: { id: { type: 'string' }, messages: { type: 'array' }, trigger: { type: 'string' } } } });
    expect(settingsSchema(aiSdk)).toBeUndefined();
  });
});

describe('chatBody', () => {
  it('sends the message, the turns before it as history, the settings and the session', () => {
    expect(chatBody({ page: page(), turn: turn(), settings: { persona: 'calm' }, session: 's1' })).toEqual({
      persona: 'calm',
      message: 'And my career?',
      history: [
        { role: 'user', content: 'Will I find love?' },
        { role: 'assistant', content: 'Yes' },
      ],
      session_id: 's1',
    });
  });

  it('sends the whole conversation in one field when history and message are the same field', () => {
    const openAi = page({ chat: { messageField: 'messages', historyField: 'messages' } });
    expect(chatBody({ page: openAi, turn: turn(), settings: {} })).toEqual({
      messages: [
        { role: 'user', content: 'Will I find love?' },
        { role: 'assistant', content: 'Yes' },
        { role: 'user', content: 'And my career?' },
      ],
    });
  });

  it('leaves the session out when the body has no such field', () => {
    const noSession = page({ body: { type: 'object', properties: { message: { type: 'string' } } } });
    expect(chatBody({ page: noSession, turn: turn(), settings: {}, session: 's1' })).not.toHaveProperty('session_id');
  });

  it('sends AG-UI RunAgentInput with the settings in forwardedProps', () => {
    const body = chatBody({ page: page({ stream: 'ag-ui' }), turn: turn(), settings: { persona: 'calm' } });
    expect(body).toMatchObject({ threadId: 'th1', runId: 'r2', tools: [], context: [], forwardedProps: { persona: 'calm' } });
    expect(body.messages).toHaveLength(3);
  });

  it('sends the AI SDK request with the settings beside id and messages, never over them', () => {
    const body = chatBody({ page: page({ stream: 'ai-sdk' }), turn: turn(), settings: { persona: 'calm', id: 'not-this' } });
    expect(body).toMatchObject({ persona: 'calm', id: 'th1' });
    expect(body.messages).toHaveLength(3);
  });
});

describe('reply helpers', () => {
  it('reads reply text by replyPath, then the usual fields, then shows the JSON', () => {
    expect(replyTextOf({ data: { answer: 'Hi' } }, 'data.answer')).toBe('Hi');
    expect(replyTextOf({ reply: 'Hello' }, undefined)).toBe('Hello');
    expect(replyTextOf('plain', 'x')).toBe('plain');
    expect(replyTextOf({ n: 1 }, undefined)).toBe('{\n  "n": 1\n}');
  });

  it('reads the session id from a reply', () => {
    expect(sessionOf({ session_id: 42 }, 'session_id')).toBe('42');
    expect(sessionOf({ session_id: { x: 1 } }, 'session_id')).toBeUndefined();
    expect(sessionOf({ session_id: 's' }, undefined)).toBeUndefined();
  });
});

describe('chatFetch', () => {
  it("words a failed status and an unreachable API as the rest of AGUL does", async () => {
    const denied = chatFetch(async () => new Response('{}', { status: 401 }));
    await expect(denied('https://api.test/chat')).rejects.toThrow('Not signed in, or the session expired');
    const offline = chatFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(offline('https://api.test/chat')).rejects.toThrow("The API couldn't be reached");
  });

  it('passes a stop on untouched and hands the URL on as text', async () => {
    const controller = new AbortController();
    controller.abort();
    const abort = new DOMException('aborted', 'AbortError');
    const stopped = chatFetch(async () => {
      throw abort;
    });
    await expect(stopped('https://api.test/chat', { signal: controller.signal })).rejects.toBe(abort);
    let seen = '';
    const ok = chatFetch(async (url) => {
      seen = url;
      return new Response('hi');
    });
    await ok(new URL('https://api.test/chat?x=1'));
    expect(seen).toBe('https://api.test/chat?x=1');
  });
});
