import { describe, it, expect } from 'vite-plus/test';
import { readStream, type StreamFraming } from './read-stream.js';

function bytesResponse(chunks: Uint8Array[]): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
  );
}

const encode = (text: string) => new TextEncoder().encode(text);

async function collect(response: Response, framing: StreamFraming) {
  let text = '';
  const chunks: unknown[] = [];
  await readStream(response, framing, { onText: (t) => (text += t), onChunk: (c) => chunks.push(c) });
  return { text, chunks };
}

describe('readStream edge cases', () => {
  it('keeps a multi-byte character split across network chunks', async () => {
    const bytes = encode('data: {"delta":"Xin chào 👋"}\n\n');
    const cut = bytes.length - 6; // inside the emoji
    expect((await collect(bytesResponse([bytes.slice(0, cut), bytes.slice(cut)]), 'sse')).text).toBe('Xin chào 👋');
  });

  it('reads CRLF line endings and a last event with no blank line after it', async () => {
    expect((await collect(bytesResponse([encode('data: {"delta":"a"}\r\n\r\ndata: {"delta":"b"}')]), 'sse')).text).toBe('ab');
  });

  it('joins multi-line data and ignores comments and other fields', async () => {
    const body = ': keep-alive\nevent: message\nid: 7\ndata: line one\ndata: line two\n\n';
    expect((await collect(bytesResponse([encode(body)]), 'sse')).text).toBe('line one\nline two');
  });

  it('passes every JSON event to onChunk, even one with no text', async () => {
    const body = 'data: {"type":"TOOL_CALL_START","toolCallId":"c1"}\n\ndata: {"type":"RUN_FINISHED"}\n\n';
    expect((await collect(bytesResponse([encode(body)]), 'sse')).chunks).toHaveLength(2);
  });

  it('stops NDJSON at [DONE] and skips blank lines', async () => {
    const { text } = await collect(bytesResponse([encode('{"token":"a"}\n\n[DONE]\n{"token":"b"}\n')]), 'ndjson');
    expect(text).toBe('a');
  });

  it('reads a response that has no body stream', async () => {
    const response = { body: null, text: async () => 'whole' } as unknown as Response;
    expect((await collect(response, 'sse')).text).toBe('whole');
  });

  it('returns nothing for an empty body', async () => {
    expect(await collect(bytesResponse([]), 'sse')).toEqual({ text: '', chunks: [] });
  });
});
