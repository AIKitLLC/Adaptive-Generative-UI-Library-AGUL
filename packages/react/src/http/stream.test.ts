import { describe, it, expect } from 'vite-plus/test';
import { framingOf, readStream } from './stream.js';

describe('agul-react readStream wrapper', () => {
  it('maps formats to the framing they used before', () => {
    expect([framingOf('sse'), framingOf('ndjson'), framingOf('text'), framingOf('none')]).toEqual(['sse', 'ndjson', 'text', 'text']);
  });

  it('still reads an SSE body', async () => {
    let text = '';
    await readStream(new Response('data: {"delta":"hi"}\n\n'), 'sse', { onText: (t) => (text += t) });
    expect(text).toBe('hi');
  });

  it('ends with the error instead of passing it on as text', async () => {
    let text = '';
    const end = await readStream(new Response('data: {"delta":"Hal"}\n\ndata: {"type":"RUN_ERROR","message":"Token expired"}\n\n'), 'sse', {
      onText: (t) => (text += t),
    });
    expect(text).toBe('Hal');
    expect(end.error).toBe('Token expired');
  });
});
