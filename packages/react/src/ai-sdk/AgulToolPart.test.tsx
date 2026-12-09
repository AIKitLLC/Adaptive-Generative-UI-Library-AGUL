import { describe, it, expect } from 'vite-plus/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from 'antd';
import { AgulToolPart } from './AgulToolPart.js';
import type { AiSdkToolPart } from './tool-part.js';

const input = {
  title: 'Request a day off',
  description: 'Pick the day.',
  submitLabel: 'Send request',
  schema: {
    type: 'object',
    properties: {
      date: { type: 'string', format: 'date', title: 'Day' },
      reason: { type: 'string', enum: ['sick', 'family'], title: 'Reason' },
    },
    required: ['date'],
  },
};

const render = (part: AiSdkToolPart) =>
  renderToStaticMarkup(
    <App>
      <AgulToolPart part={part} addToolOutput={() => undefined} />
    </App>,
  );

describe('AgulToolPart', () => {
  it('draws the form with title, fields and submit label', () => {
    const html = render({ type: 'tool-agul_form', toolCallId: 'c1', state: 'input-available', input });
    expect(html).toContain('data-state="form"');
    expect(html).toContain('Request a day off');
    expect(html).toContain('Pick the day.');
    expect(html).toContain('Day');
    expect(html).toContain('Reason');
    expect(html).toContain('Send request');
  });

  it('shows the answered form as sent', () => {
    const html = render({ type: 'tool-agul_form', toolCallId: 'c1', state: 'output-available', input, output: { date: '2026-12-10' } });
    expect(html).toContain('data-state="answered"');
    expect(html).toContain('Sent');
    expect(html).not.toContain('Send request');
  });

  it('shows a loader while streaming and an alert on error', () => {
    expect(render({ type: 'tool-agul_form', toolCallId: 'c1', state: 'input-streaming' })).toContain('data-state="streaming"');
    const error = render({ type: 'tool-agul_form', toolCallId: 'c1', state: 'output-error', errorText: 'Tool failed' });
    expect(error).toContain('data-state="error"');
    expect(error).toContain('Tool failed');
  });

  it('draws nothing for other tools', () => {
    expect(render({ type: 'tool-weather', toolCallId: 'c2', state: 'input-available', input: {} })).toBe(
      render({ type: 'tool-weather', toolCallId: 'c3', state: 'output-available' }),
    );
    expect(render({ type: 'tool-weather', toolCallId: 'c2', state: 'input-available', input: {} })).not.toContain('agul-tool-part');
  });
  it('draws a form with badly typed keywords instead of crashing', () => {
    const bad = { schema: { required: 5, properties: { day: { title: 5, enum: 'abc' }, gone: null, note: { type: 'string', title: 'Note' } } } };
    const html = render({ type: 'tool-agul_form', toolCallId: 'c4', state: 'input-available', input: bad });
    expect(html).toContain('data-state="form"');
    expect(html).toContain('Note');
  });

  it('does not draw thousands of list rows from a stored answer or a model default', () => {
    const schema = {
    type: 'object',
    properties: {
      rows: { type: 'array', title: 'Rows', items: { type: 'object', properties: { a: { type: 'string', title: 'Cell A' }, b: { type: 'string' } } } },
    },
  };
    const answered = render({ type: 'tool-agul_form', toolCallId: 'c9', state: 'output-available', input: { schema }, output: { rows: Array.from({ length: 5000 }, () => ({})) } });
    expect(answered).toContain('data-state="too-large"');
    expect(answered).not.toContain('Cell A');
    // three tag lists of 500 defaults each pass the cleaner but not the budget: the form starts empty
    const tags = (title: string) => ({ type: 'array', title, items: { type: 'string' }, default: Array.from({ length: 500 }, (_, i) => `t${i}`) });
    const pending = render({ type: 'tool-agul_form', toolCallId: 'c9', state: 'input-available', input: { schema: { type: 'object', properties: { a: tags('A'), b: tags('B'), c: tags('C') } } } });
    expect(pending).toContain('data-state="form"');
    expect(pending).not.toContain('t499');
    const one = render({ type: 'tool-agul_form', toolCallId: 'c9', state: 'input-available', input: { schema: { type: 'object', properties: { a: tags('A') } } } });
    expect(one).toContain('t499');
  });
});
