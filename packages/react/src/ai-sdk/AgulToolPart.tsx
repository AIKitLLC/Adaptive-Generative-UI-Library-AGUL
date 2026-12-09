/**
 * `<AgulToolPart>`: draws a Vercel AI SDK `agul_form` tool call as an AGUL form inside the chat.
 *
 * Why: in a `useChat` app, a "client-side tool" has no `execute`; the UI must collect the answer and
 * send it back with `addToolOutput`. Writing that form by hand for each tool is the glue that stops
 * people from trying generative UI. Here the model writes a JSON Schema and AGUL draws the form.
 */
import React from 'react';
import { Alert, Button, Card, Form, Skeleton, Space, Typography } from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import { renderSchemaFields, schemaDefaults } from '../components/FormView.js';
import { useAgulPlugins } from '../plugins/PluginContext.js';
import { agulToolOutput, readAgulToolPart, type AgulToolOutput, type AiSdkToolPart } from './tool-part.js';

export interface AgulToolPartProps {
  /** A tool part from `message.parts` (`ToolUIPart` or `DynamicToolUIPart`). */
  part: AiSdkToolPart;
  /** Pass `addToolOutput` from `useChat`. Called with the submitted values. */
  addToolOutput?: (output: AgulToolOutput) => unknown;
  /** Called with the submitted values, for hosts that send them another way. */
  onSubmit?: (values: Record<string, unknown>, output: AgulToolOutput) => unknown;
  /** Names the form tool is registered under. Default `['agul_form']`. */
  toolNames?: readonly string[];
}

/** Draws a form-tool part. Returns `null` for parts of other tools, so it can sit in any `parts.map`. */
export function AgulToolPart({ part, addToolOutput, onSubmit, toolNames }: AgulToolPartProps): React.ReactElement | null {
  const view = readAgulToolPart(part, toolNames);
  const plugins = useAgulPlugins();
  const [form] = Form.useForm();
  const [sending, setSending] = React.useState(false);

  if (!view || view.kind === 'none') return null;
  if (view.kind === 'streaming') {
    return (
      <Card data-testid="agul-tool-part" data-state="streaming">
        <Skeleton active paragraph={{ rows: 2 }} />
      </Card>
    );
  }
  if (view.kind === 'error') {
    return <Alert data-testid="agul-tool-part" data-state="error" type="error" showIcon title={view.message} />;
  }

  const answered = view.kind === 'answered';
  const { input } = view;
  const submit = async (values: Record<string, unknown>) => {
    const output = agulToolOutput(view, values);
    setSending(true);
    try {
      await onSubmit?.(values, output);
      await addToolOutput?.(output);
    } finally {
      setSending(false);
    }
  };

  return (
    <Card data-testid="agul-tool-part" data-state={view.kind} title={input.title}>
      {input.description && <Typography.Paragraph type="secondary">{input.description}</Typography.Paragraph>}
      <Form
        form={form}
        layout="vertical"
        onFinish={submit}
        initialValues={answered ? view.values : schemaDefaults(input.schema)}
        disabled={answered || sending}
      >
        {renderSchemaFields(input.schema, { schemas: {}, plugins })}
        <Space>
          <Button
            type="primary"
            htmlType="submit"
            loading={sending}
            icon={answered ? <CheckOutlined /> : undefined}
            data-testid="agul-tool-part-submit"
          >
            {answered ? 'Sent' : (input.submitLabel ?? 'Submit')}
          </Button>
        </Space>
      </Form>
    </Card>
  );
}
