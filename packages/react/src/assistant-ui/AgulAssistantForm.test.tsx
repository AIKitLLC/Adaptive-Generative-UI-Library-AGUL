import { describe, it, expect } from 'vite-plus/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from 'antd';
import { AgulAssistantForm } from './AgulAssistantForm.js';
import type { AssistantUiToolCallProps } from './tool-call.js';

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

const render = (props: Partial<AssistantUiToolCallProps>) =>
  renderToStaticMarkup(
    <App>
      <AgulAssistantForm
        toolCallId="c1"
        toolName="agul_form"
        args={args}
        status={{ type: 'requires-action', reason: 'tool-calls' }}
        addResult={() => undefined}
        {...props}
      />
    </App>,
  );

describe('AgulAssistantForm', () => {
  it('shows a light loader while the arguments stream in', () => {
    const html = render({ status: { type: 'running' }, args: { title: 'Req' } });
    expect(html).toContain('data-state="streaming"');
    expect(html).not.toContain('agul-assistant-ui-form-submit');
  });

  it('draws the form from the schema while the call waits for the user', () => {
    const html = render({});
    expect(html).toContain('data-state="form"');
    expect(html).toContain('Request a day off');
    expect(html).toContain('Pick the day.');
    expect(html).toContain('Reason');
    expect(html).toContain('Send request');
  });

  it('shows the sent answer when complete', () => {
    const html = render({ status: { type: 'complete' }, result: { date: '2026-12-10', reason: 'family' } });
    expect(html).toContain('data-state="answered"');
    expect(html).toContain('Sent');
    expect(html).not.toContain('Send request');
  });

  it('shows an error result or hostile input as an alert, not a crash', () => {
    expect(render({ status: { type: 'complete' }, result: 'Cancelled by user', isError: true })).toContain('Cancelled by user');
    for (const bad of [null, 'text', 42, [], {}, { schema: 'not json' }]) {
      expect(render({ args: bad })).toContain('data-state="error"');
    }
    const proto = JSON.parse('{"schema":{"type":"object","properties":{"__proto__":{"type":"string","title":"Proto"}}}}');
    expect(render({ args: proto })).toContain('Proto');
    expect(({} as Record<string, unknown>).type).toBeUndefined();
  });

  it('does not draw thousands of list rows from a stored answer', () => {
    const schema = {
      type: 'object',
      properties: { rows: { type: 'array', items: { type: 'object', properties: { a: { type: 'string', title: 'Cell A' } } } } },
    };
    const html = render({ status: { type: 'complete' }, args: { schema }, result: { rows: Array.from({ length: 5000 }, () => ({})) } });
    expect(html).toContain('data-state="too-large"');
    expect(html).not.toContain('Cell A');
  });
});
