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
});
