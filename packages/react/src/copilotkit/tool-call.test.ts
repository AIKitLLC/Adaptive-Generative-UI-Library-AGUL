import { describe, it, expect } from 'vite-plus/test';
import { agulCopilotError, readAgulCopilotToolCall } from './tool-call.js';
import { agulFormParameters } from './parameters.js';
import { agulFormTool } from './agul-form-tool.js';
import { AgulCopilotForm } from './AgulCopilotForm.js';
import { AGUL_FORM_TOOL_DESCRIPTION, agulFormToolInputSchema } from '@aikitstudio/agul-core';

const args = { title: 'Pick', schema: { type: 'object', properties: { day: { type: 'string', title: 'Day' } } } };
const call = { name: 'agul_form', toolCallId: 'c1' };

describe('readAgulCopilotToolCall', () => {
  it('maps each CopilotKit status', () => {
    expect(readAgulCopilotToolCall({ ...call, status: 'inProgress', args: {} })).toEqual({ kind: 'streaming' });
    const form = readAgulCopilotToolCall({ ...call, status: 'executing', args, respond: async () => undefined });
    expect(form.kind).toBe('form');
    const answered = readAgulCopilotToolCall({ ...call, status: 'complete', args, result: '{"day":"Mon"}' });
    expect(answered).toMatchObject({ kind: 'answered', values: { day: 'Mon' } });
  });

  it('reads odd results without throwing', () => {
    expect(readAgulCopilotToolCall({ ...call, status: 'complete', args, result: '' })).toMatchObject({ kind: 'answered', values: {} });
    expect(readAgulCopilotToolCall({ ...call, status: 'complete', args, result: '[1]' })).toMatchObject({ kind: 'answered', values: {} });
    expect(readAgulCopilotToolCall({ ...call, status: 'complete', args, result: agulCopilotError('bad') })).toEqual({ kind: 'error', message: 'bad' });
  });

  it('reports bad input only while the call waits', () => {
    expect(readAgulCopilotToolCall({ ...call, status: 'executing', args: {} })).toMatchObject({ kind: 'error', report: { toolCallId: 'c1' } });
    const done = readAgulCopilotToolCall({ ...call, status: 'complete', args: {}, result: '{}' });
    expect(done.kind).toBe('error');
    expect(done.kind === 'error' && done.report).toBeFalsy();
  });
});

describe('agulFormTool', () => {
  it('builds the useHumanInTheLoop argument with AGUL defaults', () => {
    const tool = agulFormTool();
    expect(tool).toEqual({ name: 'agul_form', description: AGUL_FORM_TOOL_DESCRIPTION, parameters: agulFormParameters, render: AgulCopilotForm });
    expect(agulFormTool({ name: 'ask', agentId: 'a', followUp: false, available: true })).toMatchObject({ name: 'ask', agentId: 'a', followUp: false, available: true });
    // the same component every time, so CopilotKit does not remount the form
    expect(agulFormTool().render).toBe(tool.render);
  });
});

describe('agulFormParameters', () => {
  it('hands CopilotKit the core input schema, as a fresh copy', () => {
    const standard = agulFormParameters['~standard'];
    const first = standard.jsonSchema.input({ target: 'draft-07' });
    expect(first).toEqual(agulFormToolInputSchema);
    delete first.additionalProperties;
    expect(standard.jsonSchema.input({ target: 'draft-07' })).toHaveProperty('additionalProperties', false);
    expect(agulFormToolInputSchema).toHaveProperty('additionalProperties', false);
  });

  it('accepts objects and rejects the rest', () => {
    const { validate } = agulFormParameters['~standard'];
    expect(validate({ schema: {} })).toEqual({ value: { schema: {} } });
    expect(validate('x')).toHaveProperty('issues');
    expect(validate(null)).toHaveProperty('issues');
  });
});
