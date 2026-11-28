import { describe, it, expect } from 'vite-plus/test';
import type { ToolPart } from '@aikitstudio/agul-chat';
import { argumentSummary, humanizeToolName, toolStatus } from './tool-label.js';

const tool = (over: Partial<ToolPart>): ToolPart => ({ type: 'tool', toolCallId: 'c1', toolName: 'x', state: 'input-available', inputText: '', ...over });

describe('humanizeToolName', () => {
  it('reads snake, camel and kebab case as words', () => {
    expect(humanizeToolName('delete_user_records')).toBe('Delete user records');
    expect(humanizeToolName('deleteUserRecords')).toBe('Delete user records');
    expect(humanizeToolName('get-weather')).toBe('Get weather');
    expect(humanizeToolName('files.read')).toBe('Files read');
  });

  it('names an empty tool name instead of showing nothing', () => {
    expect(humanizeToolName('')).toBe('Tool call');
    expect(humanizeToolName('__')).toBe('Tool call');
  });
});

describe('argumentSummary', () => {
  it('lists the first simple arguments and skips nested ones', () => {
    expect(argumentSummary({ id: 7, table: 'users', filter: { a: 1 } })).toBe('id: 7, table: users');
    expect(argumentSummary({ a: 1, b: 2, c: 3, d: 4 })).toBe('a: 1, b: 2, c: 3, …');
  });

  it('cuts long values and handles plain and missing input', () => {
    expect(argumentSummary({ note: 'x'.repeat(60) })).toMatch(/^note: x+…$/);
    expect(argumentSummary('hello')).toBe('hello');
    expect(argumentSummary(undefined)).toBeUndefined();
    expect(argumentSummary({ nested: { a: 1 } })).toBeUndefined();
  });
});

describe('toolStatus', () => {
  it('says an expired or stopped call was not run, not that it failed', () => {
    expect(toolStatus(tool({ state: 'output-error', endReason: 'expired' }))).toEqual({ text: 'Not run' });
    expect(toolStatus(tool({ state: 'output-error', endReason: 'stopped' }))).toEqual({ text: 'Stopped' });
    expect(toolStatus(tool({ state: 'output-error' })).text).toBe('Failed');
  });

  it('says whether an answer has reached the server', () => {
    const answered = (sent?: boolean) => tool({ state: 'approval-responded', approval: { id: 'a', approved: true, sent } });
    expect(toolStatus(answered()).text).toBe('Sending your answer…');
    expect(toolStatus(answered(true)).text).toBe('Answer sent');
  });

  it('does not ask the user about an approval the server decides itself', () => {
    expect(toolStatus(tool({ state: 'approval-requested', approval: { id: 'a', isAutomatic: true } })).text).toBe('Being checked');
  });
});
