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
import { formFitsBudget } from '@aikitstudio/agul-core';
import { renderSchemaFields, schemaDefaults } from '../components/FormView.js';
import { useAgulPlugins } from '../plugins/PluginContext.js';
import { ToolPartBoundary } from './ToolPartBoundary.js';
import {
  agulToolError,
  agulToolOutput,
  readAgulToolPart,
  type AgulToolError,
  type AgulToolOutput,
  type AiSdkToolPart,
} from './tool-part.js';

export interface AgulToolPartProps {
  /** A tool part from `message.parts` (`ToolUIPart` or `DynamicToolUIPart`). */
  part: AiSdkToolPart;
  /**
   * Pass `addToolOutput` from `useChat`. Called with the submitted values, or once with an
   * `output-error` when the model's form cannot be drawn, so the model can try again.
   */
  addToolOutput?: (output: AgulToolOutput | AgulToolError) => unknown;
  /** Called with the submitted values, for hosts that send them another way. */
  onSubmit?: (values: Record<string, unknown>, output: AgulToolOutput) => unknown;
  /** Names the form tool is registered under. Default `['agul_form']`. */
  toolNames?: readonly string[];
}

/** Draws a form-tool part. Returns `null` for parts of other tools, so it can sit in any `parts.map`. */
export function AgulToolPart(props: AgulToolPartProps): React.ReactElement {
  const { part, addToolOutput, toolNames } = props;
  const onError = (error: unknown) => {
    // a form that throws while drawing would leave the call waiting forever, so tell the model once
    const view = readAgulToolPart(part, toolNames);
    if (view?.kind !== 'form') return;
    const text = `The form could not be drawn: ${error instanceof Error ? error.message : String(error)}`;
    reportOnce(view, text, addToolOutput);
  };
  return (
    <ToolPartBoundary onError={onError}>
      <ToolPartView {...props} />
    </ToolPartBoundary>
  );
}

const reported = new Set<string>();

function reportOnce(
  call: { toolName: string; toolCallId: string },
  errorText: string,
  addToolOutput: AgulToolPartProps['addToolOutput'],
): void {
  // a module-level set, so a remount or React's double effect in dev doesn't report the same call twice
  if (!addToolOutput || reported.has(call.toolCallId)) return;
  reported.add(call.toolCallId);
  try {
    void Promise.resolve(addToolOutput(agulToolError(call, errorText))).catch(() => reported.delete(call.toolCallId));
  } catch {
    reported.delete(call.toolCallId);
  }
}

function ToolPartView({ part, addToolOutput, onSubmit, toolNames }: AgulToolPartProps): React.ReactElement | null {
  const view = readAgulToolPart(part, toolNames);
  const plugins = useAgulPlugins();
  const [form] = Form.useForm();
  const [sending, setSending] = React.useState(false);
  const [failure, setFailure] = React.useState<string>();
  const inFlight = React.useRef(false);
  const report = view?.kind === 'error' ? view.report : undefined;
  const reportTool = report?.toolName;
  const reportCall = report?.toolCallId;
  const errorText = view?.kind === 'error' ? view.message : '';

  React.useEffect(() => {
    if (reportTool && reportCall) reportOnce({ toolName: reportTool, toolCallId: reportCall }, errorText, addToolOutput);
  }, [reportTool, reportCall, addToolOutput, errorText]);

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
  // a list draws one row of inputs per value: too many would freeze the page (see formFitsBudget)
  const shown = answered ? view.values : schemaDefaults(input.schema);
  const fits = formFitsBudget(input.schema, shown);
  if (answered && !fits) {
    return <Alert data-testid="agul-tool-part" data-state="too-large" type="warning" showIcon title="This answer is too large to show here." />;
  }
  const submit = async (values: Record<string, unknown>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const output = agulToolOutput(view, values);
    setSending(true);
    setFailure(undefined);
    try {
      await onSubmit?.(values, output);
      await addToolOutput?.(output);
    } catch (error) {
      setFailure(error instanceof Error && error.message ? error.message : 'Sending the answer failed. Try again.');
    } finally {
      inFlight.current = false;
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
        initialValues={fits ? shown : {}}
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
        {failure && <Alert style={{ marginTop: 12 }} type="error" showIcon title={failure} data-testid="agul-tool-part-failure" />}
      </Form>
    </Card>
  );
}
