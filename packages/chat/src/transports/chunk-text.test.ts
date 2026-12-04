import { describe, it, expect } from 'vite-plus/test';
import { extractChunkError, extractChunkText } from './chunk-text.js';
import { readStream } from './read-stream.js';

const sse = (events: unknown[]) => new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''));

describe('extractChunkText: only answer text', () => {
  it('takes the text deltas of AG-UI and AI SDK events and common shapes', () => {
    expect(extractChunkText({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'a' })).toBe('a');
    expect(extractChunkText({ type: 'TEXT_MESSAGE_CHUNK', delta: 'b' })).toBe('b');
    expect(extractChunkText({ type: 'text-delta', id: 't', delta: 'c' })).toBe('c');
    expect(extractChunkText({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'd' } })).toBe('d');
    expect(extractChunkText({ type: 'response.output_text.delta', delta: 'e' })).toBe('e');
    expect(extractChunkText({ choices: [{ delta: { content: 'f' } }] })).toBe('f');
    expect(extractChunkText({ text: 'g', error: null })).toBe('g');
  });

  it('never takes tool arguments, tool results, reasoning or errors', () => {
    for (const chunk of [
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c', delta: '{"id":7}' },
      { type: 'TOOL_CALL_RESULT', messageId: 'm', toolCallId: 'c', content: 'secret row' },
      { type: 'REASONING_MESSAGE_CONTENT', messageId: 'r', delta: 'thinking' },
      { type: 'THINKING_TEXT_MESSAGE_CONTENT', delta: 'thinking' },
      { type: 'RUN_ERROR', message: 'boom' },
      { type: 'reasoning-delta', id: 'r', delta: 'thinking' },
      { type: 'tool-input-delta', toolCallId: 'c', inputTextDelta: '{"q"' },
      { type: 'tool-output-available', toolCallId: 'c', output: 'row' },
      { type: 'data-weather', data: { text: 'x' } },
      { type: 'error', errorText: 'boom' },
      { type: 'response.reasoning_text.delta', delta: 'thinking' },
      { type: 'response.function_call_arguments.delta', delta: '{' },
      { error: { message: 'quota' } },
    ]) {
      expect(extractChunkText(chunk), JSON.stringify(chunk)).toBeUndefined();
    }
  });
});

describe('extractChunkError', () => {
  it('finds stream failures of each protocol', () => {
    expect(extractChunkError({ type: 'error', errorText: 'rate limited' })).toBe('rate limited');
    expect(extractChunkError({ type: 'RUN_ERROR', message: 'Token expired', code: 'unauthorized' })).toBe('Token expired');
    expect(extractChunkError({ error: { message: 'quota' } })).toBe('quota');
    expect(extractChunkError({ error: 'down' })).toBe('down');
    expect(extractChunkError({ type: 'error' })).toBe('The stream reported an error');
  });

  it('does not treat a failed tool call or a null error as a failed stream', () => {
    expect(extractChunkError({ type: 'tool-output-error', toolCallId: 'c', errorText: 'not found' })).toBeUndefined();
    expect(extractChunkError({ type: 'tool-input-error', toolCallId: 'c', errorText: 'bad', input: {} })).toBeUndefined();
    expect(extractChunkError({ text: 'ok', error: null })).toBeUndefined();
    expect(extractChunkError('error')).toBeUndefined();
  });
});

describe('readStream: errors end the reply', () => {
  it('reports the error, stops reading and never shows it as text', async () => {
    let text = '';
    const errors: string[] = [];
    const chunks: unknown[] = [];
    const end = await readStream(
      sse([
        { type: 'text-delta', id: 't', delta: 'Half' },
        { type: 'reasoning-delta', id: 'r', delta: 'hmm' },
        { type: 'error', errorText: 'rate limited' },
        { type: 'text-delta', id: 't', delta: ' after' },
      ]),
      'sse',
      { onText: (t) => (text += t), onError: (message) => errors.push(message), onChunk: (chunk) => chunks.push(chunk) },
    );
    expect(text).toBe('Half');
    expect(errors).toEqual(['rate limited']);
    expect(end).toEqual({ error: 'rate limited' });
    expect(chunks).toHaveLength(3);
  });

  it('ends without an error on a normal stream', async () => {
    expect(await readStream(sse([{ text: 'ok' }]), 'sse', { onText: () => {} })).toEqual({});
  });

  it('reports an error in the last NDJSON line without a newline', async () => {
    const errors: string[] = [];
    await readStream(new Response('{"text":"a"}\n{"error":"down"}'), 'ndjson', { onText: () => {}, onError: (message) => errors.push(message) });
    expect(errors).toEqual(['down']);
  });
});
