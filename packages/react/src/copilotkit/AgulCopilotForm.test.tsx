import { describe, it, expect } from 'vite-plus/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from 'antd';
import { AgulCopilotForm } from './AgulCopilotForm.js';
import type { CopilotKitToolRenderProps } from './tool-call.js';

const args = {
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

const base = { name: 'agul_form', description: '', toolCallId: 'c1' };
const render = (props: Omit<CopilotKitToolRenderProps, 'name' | 'toolCallId'> & { toolCallId?: string }) =>
  renderToStaticMarkup(
    <App>
      <AgulCopilotForm {...base} {...props} />
    </App>,
  );
const respond = async () => undefined;

describe('AgulCopilotForm', () => {
  it('shows a light loader while the arguments stream in', () => {
    const html = render({ status: 'inProgress', args: { title: 'Req' } });
    expect(html).toContain('data-state="streaming"');
    expect(html).not.toContain('agul-copilotkit-form-submit');
  });

  it('draws the form from the schema while the call waits for the user', () => {
    const html = render({ status: 'executing', args, respond });
    expect(html).toContain('data-state="form"');
    expect(html).toContain('Request a day off');
    expect(html).toContain('Pick the day.');
    expect(html).toContain('Day');
    expect(html).toContain('Reason');
    expect(html).toContain('Send request');
  });

  it('shows the sent answer when complete', () => {
    const html = render({ status: 'complete', args, result: JSON.stringify({ date: '2026-12-10', reason: 'family' }) });
    expect(html).toContain('data-state="answered"');
    expect(html).toContain('Sent');
    expect(html).not.toContain('Send request');
  });

  it('shows an error result as an alert', () => {
    const html = render({ status: 'complete', args, result: 'Error: Human-in-the-loop interaction aborted' });
    expect(html).toContain('data-state="error"');
    expect(html).toContain('Human-in-the-loop interaction aborted');
  });

  it('shows an alert, not a crash, for hostile input', () => {
    const deep: Record<string, unknown> = { type: 'string', title: 'Leaf' };
    let node = deep;
    for (let i = 0; i < 50; i += 1) node = { type: 'object', properties: { inner: node } };
    const huge = { type: 'object', properties: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`f${i}`, { type: 'string' }])) };
    const proto = JSON.parse('{"schema":{"type":"object","properties":{"__proto__":{"type":"string","title":"Proto"}}}}');
    const hostile: unknown[] = [null, 'text', 42, [], {}, { schema: 'not json' }, { schema: null }, { title: 'No schema' }];
    for (const bad of hostile) {
      const html = render({ status: 'executing', args: bad, respond });
      expect(html).toContain('data-state="error"');
    }
    // a deep, huge or `__proto__` schema is cleaned and capped, then drawn
    expect(render({ status: 'executing', args: { schema: node }, respond })).toContain('data-state="form"');
    expect(render({ status: 'executing', args: { schema: huge }, respond })).toContain('data-state="form"');
    expect(render({ status: 'executing', args: proto, respond })).toContain('Proto');
    expect(({} as Record<string, unknown>).type).toBeUndefined();
  });

  it('draws a form with badly typed keywords instead of crashing', () => {
    const bad = { schema: { required: 5, properties: { day: { title: 5, enum: 'abc' }, gone: null, note: { type: 'string', title: 'Note' } } } };
    const html = render({ status: 'executing', args: bad, respond });
    expect(html).toContain('data-state="form"');
    expect(html).toContain('Note');
  });

  it('does not draw thousands of list rows from a stored answer', () => {
    const schema = {
    type: 'object',
    properties: {
      rows: { type: 'array', title: 'Rows', items: { type: 'object', properties: { a: { type: 'string', title: 'Cell A' }, b: { type: 'string' } } } },
    },
  };
    const html = render({ status: 'complete', args: { schema }, result: JSON.stringify({ rows: Array.from({ length: 5000 }, () => ({})) }) });
    expect(html).toContain('data-state="too-large"');
    expect(html).not.toContain('Cell A');
  });
});
