import { describe, it, expect } from 'vite-plus/test';
import { agulToolError, agulToolOutput, readAgulToolPart, toolNameOf, type AiSdkToolPart } from './tool-part.js';

// Shapes copied from `ai` 7.1.3 `UIToolInvocation` states.
const input = { schema: { type: 'object', properties: { date: { type: 'string', format: 'date' } } }, title: 'Day off' };
const part = (extra: Partial<AiSdkToolPart>): AiSdkToolPart => ({ type: 'tool-agul_form', toolCallId: 'call_1', ...extra });

describe('toolNameOf', () => {
  it('reads static and dynamic tool names', () => {
    expect(toolNameOf(part({}))).toBe('agul_form');
    expect(toolNameOf({ type: 'dynamic-tool', toolName: 'ask', toolCallId: 'c' })).toBe('ask');
    expect(toolNameOf({ type: 'text', toolCallId: 'c' })).toBeUndefined();
  });
});

describe('readAgulToolPart', () => {
  it('ignores parts of other tools', () => {
    expect(readAgulToolPart(part({ type: 'tool-weather', state: 'input-available', input }))).toBeUndefined();
  });

  it('shows a loader while the input streams', () => {
    expect(readAgulToolPart(part({ state: 'input-streaming', input: { schema: {} } }))).toEqual({ kind: 'streaming' });
  });

  it('shows the form when the input is available', () => {
    const view = readAgulToolPart(part({ state: 'input-available', input }));
    expect(view).toMatchObject({ kind: 'form', toolName: 'agul_form', toolCallId: 'call_1', input: { title: 'Day off' } });
  });

  it('shows the answers once output is available', () => {
    const view = readAgulToolPart(part({ state: 'output-available', input, output: { date: '2026-12-10' } }));
    expect(view).toMatchObject({ kind: 'answered', values: { date: '2026-12-10' } });
  });

  it('keeps an empty answer when the output is not an object', () => {
    expect(readAgulToolPart(part({ state: 'output-available', input, output: 'ok' }))).toMatchObject({ values: {} });
  });

  it('reports a tool error and an input it cannot draw', () => {
    expect(readAgulToolPart(part({ state: 'output-error', errorText: 'boom' }))).toEqual({ kind: 'error', message: 'boom' });
    expect(readAgulToolPart(part({ state: 'input-available', input: { schema: {} } }))?.kind).toBe('error');
  });

  it('draws nothing while waiting for approval, or after a denial', () => {
    expect(readAgulToolPart(part({ state: 'approval-requested', input }))).toEqual({ kind: 'none' });
    expect(readAgulToolPart(part({ state: 'approval-responded', input, approval: { approved: false } }))).toEqual({ kind: 'none' });
    expect(readAgulToolPart(part({ state: 'output-denied', input }))).toEqual({ kind: 'none' });
  });

  it('shows the form once the call is approved', () => {
    expect(readAgulToolPart(part({ state: 'approval-responded', input, approval: { approved: true } }))?.kind).toBe('form');
  });

  it('asks to report bad input back to the model only while the call waits', () => {
    const bad = { schema: { properties: { a: null } } };
    expect(readAgulToolPart(part({ state: 'input-available', input: bad }))).toMatchObject({
      kind: 'error',
      report: { toolName: 'agul_form', toolCallId: 'call_1' },
    });
    expect(readAgulToolPart(part({ state: 'output-available', input: bad }))).not.toHaveProperty('report');
  });

  it('accepts other registered names and dynamic tools', () => {
    const dynamic: AiSdkToolPart = { type: 'dynamic-tool', toolName: 'ask_user', toolCallId: 'c2', state: 'input-available', input };
    expect(readAgulToolPart(dynamic, ['ask_user'])?.kind).toBe('form');
    expect(readAgulToolPart(dynamic)).toBeUndefined();
  });
});

describe('agulToolOutput', () => {
  it('sends the values back under the same tool name and call id', () => {
    const view = readAgulToolPart(part({ state: 'input-available', input }));
    if (view?.kind !== 'form') throw new Error('expected a form');
    expect(agulToolOutput(view, { date: '2026-12-10' })).toEqual({
      tool: 'agul_form',
      toolCallId: 'call_1',
      output: { date: '2026-12-10' },
    });
  });
});

describe('agulToolError', () => {
  it('builds the output-error the AI SDK takes', () => {
    expect(agulToolError({ toolName: 'agul_form', toolCallId: 'c' }, 'bad form')).toEqual({
      tool: 'agul_form',
      toolCallId: 'c',
      state: 'output-error',
      errorText: 'bad form',
    });
  });
});
