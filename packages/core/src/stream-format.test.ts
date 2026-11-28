import { describe, it, expect } from 'vite-plus/test';
import { isStreamFormat, streamFormatOf, streamFraming } from './stream-format.js';
import type { ParsedEndpoint, ResponseObject } from './types.js';

function endpoint(responses: Record<string, ResponseObject>, extensions?: Record<string, unknown>): ParsedEndpoint {
  return { path: '/chat', method: 'post', operationId: 'chat', parameters: [], responses, extensions } as ParsedEndpoint;
}

const sse: ResponseObject = { description: 'OK', content: { 'text/event-stream': { schema: { type: 'string' } } } };

describe('streamFormatOf', () => {
  it('takes ag-ui and ai-sdk from x-agul-stream', () => {
    expect(streamFormatOf(endpoint({ '200': sse }, { 'x-agul-stream': 'ag-ui' }))).toBe('ag-ui');
    expect(streamFormatOf(endpoint({ '200': sse }, { 'x-agul-stream': 'ai-sdk' }))).toBe('ai-sdk');
  });

  it('ignores an unknown x-agul-stream value and infers from the response', () => {
    expect(streamFormatOf(endpoint({ '200': sse }, { 'x-agul-stream': 'SSE' }))).toBe('sse');
    expect(streamFormatOf(endpoint({ '200': { description: 'OK' } }, { 'x-agul-stream': 'websocket' }))).toBe('none');
  });

  it('detects the AI SDK stream from its declared response header, in any case', () => {
    const withHeader: ResponseObject = { ...sse, headers: { 'X-Vercel-AI-UI-Message-Stream': { schema: { type: 'string', enum: ['v1'] } } } };
    expect(streamFormatOf(endpoint({ '200': withHeader }))).toBe('ai-sdk');
  });

  it('keeps plain SSE as sse: AG-UI over SSE cannot be told apart without x-agul-stream', () => {
    expect(streamFormatOf(endpoint({ '200': sse }))).toBe('sse');
  });
});

describe('streamFraming', () => {
  it('reads ag-ui and ai-sdk as SSE and keeps the rest', () => {
    expect(streamFraming('ag-ui')).toBe('sse');
    expect(streamFraming('ai-sdk')).toBe('sse');
    expect(streamFraming('ndjson')).toBe('ndjson');
    expect(streamFraming('text')).toBe('text');
    expect(streamFraming('none')).toBe('none');
  });
});

describe('isStreamFormat', () => {
  it('accepts only known formats', () => {
    expect(isStreamFormat('ag-ui')).toBe(true);
    expect(isStreamFormat('json')).toBe(false);
    expect(isStreamFormat(undefined)).toBe(false);
  });
});
