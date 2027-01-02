import { describe, it, expect, vi } from 'vite-plus/test';
import {
  chatReducer,
  createChatClient,
  initialChatState,
  readStream,
  reduceChatBatch,
  type ChatAction,
  type ToolPart,
} from './index.js';

function streamResponse(chunks: string[], contentType = 'text/event-stream'): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': contentType } });
}

describe('RT-1 chat hardening, batch fusion & network resilience', () => {
  it('fuses interleaved tool-start + tool-output in reduceChatBatch identically to chatReducer (>128 chunk promotion)', () => {
    const actions: ChatAction[] = [{ type: 'run-start', runId: 'r1' }];
    for (let i = 0; i < 300; i += 1) {
      actions.push({ type: 'tool-start', messageId: 'm1', toolCallId: `tc-${i}`, toolName: 'edit_file' });
      // Duplicate tool-start must remain idempotent
      if (i % 50 === 0) {
        actions.push({ type: 'tool-start', messageId: 'm1', toolCallId: `tc-${i}`, toolName: 'edit_file' });
      }
      actions.push({ type: 'tool-input-delta', toolCallId: `tc-${i}`, delta: `{"i":${i}}` });
      actions.push({ type: 'tool-input', toolCallId: `tc-${i}` });
      actions.push({ type: 'tool-output', toolCallId: `tc-${i}`, output: { ok: true, i } });
    }

    const batched = reduceChatBatch(initialChatState, actions);
    let seq = initialChatState;
    for (const a of actions) seq = chatReducer(seq, a);

    expect(batched.status).toBe(seq.status);
    expect(batched.messages).toHaveLength(1);
    expect(batched.messages[0]!.parts.length).toBe(300);
    for (let i = 0; i < 300; i += 1) {
      const bp = batched.messages[0]!.parts[i] as ToolPart;
      const sp = seq.messages[0]!.parts[i] as ToolPart;
      expect(bp).toEqual(sp);
    }
  });

  it('fails closed in readStream when maxLineBytes or maxEventBytes is exceeded and captures SSE id:', async () => {
    const errors: string[] = [];
    const ids: string[] = [];
    const okEnd = await readStream(
      streamResponse(['id: evt-42\ndata: {"text":"hi"}\n\n']),
      'sse',
      { onEventId: (id) => ids.push(id) },
    );
    expect(okEnd.error).toBeUndefined();
    expect(okEnd.lastEventId).toBe('evt-42');
    expect(ids).toEqual(['evt-42']);

    const lineEnd = await readStream(
      streamResponse(['data: ' + 'x'.repeat(200)]),
      'sse',
      { maxLineBytes: 64, onError: (m) => errors.push(m) },
    );
    expect(lineEnd.error).toMatch(/line exceeded/i);
    expect(errors).toHaveLength(1);

    const eventEnd = await readStream(
      streamResponse(['data: ' + 'a'.repeat(40) + '\n', 'data: ' + 'b'.repeat(40) + '\n\n']),
      'sse',
      { maxLineBytes: 128, maxEventBytes: 60 },
    );
    expect(eventEnd.error).toMatch(/event exceeded/i);
  });

  it('defers threadId generation until first request (Cloudflare workerd module-scope safe)', () => {
    const createId = vi.fn(() => 'lazy-id');
    const client = createChatClient({ url: 'https://example.test/chat', createId });
    expect(createId).not.toHaveBeenCalled();
    expect(client.getState().status).toBe('ready');
  });

  it('retries transient HTTP 503 with backoff and forwards Last-Event-ID on SSE reconnect', async () => {
    let calls = 0;
    const seenLastEventIds: Array<string | null> = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      calls += 1;
      const headers = new Headers(init?.headers);
      seenLastEventIds.push(headers.get('Last-Event-ID'));
      if (calls === 1) {
        return new Response('busy', { status: 503 });
      }
      return streamResponse(['id: evt-99\ndata: {"text":"recovered"}\n\n']);
    };

    const client = createChatClient({
      url: 'https://example.test/chat',
      protocol: 'sse',
      fetch: fetchMock,
      coalesceFrames: false,
      retry: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 5, jitter: false },
    });

    await client.send('hello');
    expect(calls).toBe(2);
    expect(client.getState().status).toBe('ready');
    expect(client.getLastEventId?.()).toBe('evt-99');

    // Second turn automatically carries Last-Event-ID from the thread
    await client.send('next');
    expect(seenLastEventIds[2]).toBe('evt-99');
  });

  it('buffers messages in bounded offlineQueue when offline and flushes when back online', async () => {
    const sentBodies: string[] = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      sentBodies.push(String(init?.body ?? ''));
      return new Response(JSON.stringify({ text: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const origDescriptor = Object.getOwnPropertyDescriptor(globalThis.navigator ?? {}, 'onLine');
    const nav = globalThis.navigator as { onLine?: boolean };
    let online = false;
    Object.defineProperty(nav, 'onLine', { configurable: true, get: () => online });

    const added: Array<EventListenerOrEventListenerObject> = [];
    const removed: Array<EventListenerOrEventListenerObject> = [];
    const origAdd = globalThis.addEventListener;
    const origRemove = globalThis.removeEventListener;
    globalThis.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject) => {
      if (type === 'online') added.push(fn);
    }) as typeof globalThis.addEventListener;
    globalThis.removeEventListener = ((type: string, fn: EventListenerOrEventListenerObject) => {
      if (type === 'online') removed.push(fn);
    }) as typeof globalThis.removeEventListener;

    try {
      const client = createChatClient({
        url: 'https://example.test/chat',
        protocol: 'json',
        fetch: fetchMock,
        coalesceFrames: false,
        offlineQueue: { maxSize: 2 },
      });

      // No listener leaked on construction while queue is empty
      expect(added).toHaveLength(0);

      await client.send('drop-oldest');
      await client.send('keep-1');
      await client.send('keep-2');
      expect(client.getOfflineQueueLength?.()).toBe(2);
      expect(sentBodies).toHaveLength(0);
      expect(added).toHaveLength(1);

      online = true;
      await client.flushOfflineQueue?.();
      expect(client.getOfflineQueueLength?.()).toBe(0);
      expect(sentBodies).toHaveLength(2);
      expect(sentBodies[0]).toContain('keep-1');
      expect(sentBodies[1]).toContain('keep-2');
      expect(removed).toHaveLength(1);
      expect(removed[0]).toBe(added[0]);

      // Reset also detaches any active online listener
      online = false;
      await client.send('buffered-then-reset');
      expect(added).toHaveLength(2);
      client.reset();
      expect(removed).toHaveLength(2);
      expect(removed[1]).toBe(added[1]);
    } finally {
      globalThis.addEventListener = origAdd;
      globalThis.removeEventListener = origRemove;
      if (origDescriptor) Object.defineProperty(nav, 'onLine', origDescriptor);
      else delete (nav as Record<string, unknown>)['onLine'];
    }
  });
});
