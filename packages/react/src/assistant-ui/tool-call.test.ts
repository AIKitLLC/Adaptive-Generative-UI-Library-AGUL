import { describe, it, expect } from 'vite-plus/test';
import { agulAssistantError, readAgulAssistantToolCall, type AssistantUiToolCallProps } from './tool-call.js';
import { answerWithValues, reportOnce } from './respond.js';

const schema = { type: 'object', properties: { day: { type: 'string', title: 'Day' } } };
const base = { toolCallId: 'c1', toolName: 'agul_form', addResult: () => undefined };
const call = (rest: Partial<AssistantUiToolCallProps>): AssistantUiToolCallProps =>
  ({ ...base, args: { schema }, status: { type: 'requires-action', reason: 'tool-calls' }, ...rest }) as AssistantUiToolCallProps;

describe('readAgulAssistantToolCall', () => {
  it('maps the part status to what AGUL draws', () => {
    expect(readAgulAssistantToolCall(call({ status: { type: 'running' }, args: {} })).kind).toBe('streaming');
    expect(readAgulAssistantToolCall(call({})).kind).toBe('form');
    const answered = readAgulAssistantToolCall(call({ status: { type: 'complete' }, result: { day: 'Mon' } }));
    expect(answered).toMatchObject({ kind: 'answered', values: { day: 'Mon' } });
    expect(readAgulAssistantToolCall(call({ status: { type: 'incomplete', reason: 'cancelled' } }))).toEqual({
      kind: 'error',
      message: 'The form was not answered.',
    });
  });

  it('shows an error result, and asks for a report only while the call waits', () => {
    expect(readAgulAssistantToolCall(call({ status: { type: 'complete' }, result: 'Denied', isError: true }))).toEqual({ kind: 'error', message: 'Denied' });
    const bad = readAgulAssistantToolCall(call({ args: { schema: 'nope' } }));
    expect(bad).toMatchObject({ kind: 'error', report: { toolCallId: 'c1' } });
    expect(readAgulAssistantToolCall(call({ args: { schema: 'nope' }, status: { type: 'complete' }, result: {} }))).not.toHaveProperty('report');
  });

  it('never throws on hostile props', () => {
    for (const args of [null, 'text', 42, [], {}, { schema: null }]) {
      expect(readAgulAssistantToolCall(call({ args })).kind).toBe('error');
    }
    expect(readAgulAssistantToolCall({ ...base, args: {}, status: undefined as never }).kind).toBe('error');
  });
});

describe('answers', () => {
  it('builds an error in assistant-ui’s ToolResponse shape', () => {
    const error = agulAssistantError('Bad form');
    expect(error).toMatchObject({ result: 'Bad form', isError: true });
    expect(Symbol.for('aui.tool-response') in error).toBe(true);
  });

  it('reports a bad form once per call and sends values as the result', () => {
    const results: unknown[] = [];
    const addResult = (result: never) => void results.push(result);
    expect(reportOnce('r1', 'Bad', addResult)).toBe(true);
    expect(reportOnce('r1', 'Bad', addResult)).toBe(false);
    answerWithValues(addResult, { day: 'Mon' });
    expect(results).toHaveLength(2);
    expect(results[1]).toEqual({ day: 'Mon' });
    expect(() => answerWithValues(undefined, {})).toThrow('no longer waiting');
  });

  it('lets a failed report be tried again', () => {
    expect(reportOnce('r2', 'Bad', () => {
      throw new Error('closed');
    })).toBe(false);
    expect(reportOnce('r2', 'Bad', () => undefined)).toBe(true);
  });
});

describe('preliminary results', () => {
  it('keeps the form open while the result is only preliminary', () => {
    expect(readAgulAssistantToolCall(call({ result: { day: 'Mon' }, isPreliminary: true })).kind).toBe('form');
  });
});
