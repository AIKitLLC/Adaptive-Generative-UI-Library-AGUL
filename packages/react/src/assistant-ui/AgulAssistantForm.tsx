/**
 * `<AgulAssistantForm>`: the `render` of the assistant-ui form tool. Draws an `agul_form` call as an AGUL form.
 *
 * Why: assistant-ui's human tools pause the run until the UI calls `addResult`, and the page must draw the
 * question and send the answer. Writing that form by hand for each tool is the glue AGUL removes: the
 * model writes a JSON Schema and AGUL draws the whole form, as in the AI SDK and CopilotKit adapters.
 *
 * Untrusted input never throws out of here: a bad form shows an alert and is reported to the model once,
 * and a render error is caught by the boundary.
 */
import React from 'react';
import { Alert, Button, Card, Form, Skeleton, Space, Typography } from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import { formFitsBudget } from '@aikitstudio/agul-core';
import { renderSchemaFields, schemaDefaults } from '../components/FormView.js';
import { useAgulPlugins } from '../plugins/PluginContext.js';
import { ToolPartBoundary } from '../ai-sdk/ToolPartBoundary.js';
import { oncePerFlight } from '../shared/once-per-flight.js';
import { readAgulAssistantToolCall, type AssistantUiToolCallProps } from './tool-call.js';
import { answerWithValues, reportOnce } from './respond.js';

const TEST_ID = 'agul-assistant-ui-form';

/** Draws one assistant-ui form-tool call: a loader, the form, the sent answer, or an alert. */
export function AgulAssistantForm(props: AssistantUiToolCallProps): React.ReactElement {
  const { status, toolCallId, addResult } = props;
  const onError = (error: unknown) => {
    // a form that throws while drawing would leave the call waiting forever, so tell the model once
    if (status?.type !== 'requires-action' || props.result !== undefined) return;
    reportOnce(toolCallId, `The form could not be drawn: ${error instanceof Error ? error.message : String(error)}`, addResult);
  };
  return (
    <ToolPartBoundary onError={onError} testId={TEST_ID}>
      <AssistantFormView {...props} />
    </ToolPartBoundary>
  );
}

function AssistantFormView(props: AssistantUiToolCallProps): React.ReactElement {
  const { addResult } = props;
  const view = readAgulAssistantToolCall(props);
  const plugins = useAgulPlugins();
  const [form] = Form.useForm();
  const [sending, setSending] = React.useState(false);
  const [failure, setFailure] = React.useState<string>();
  // one guard per mount, so a double click or a second Enter sends the answer once
  const [send] = React.useState(() => oncePerFlight((run: () => Promise<void>) => run()));
  const reportCall = view.kind === 'error' ? view.report?.toolCallId : undefined;
  const errorText = view.kind === 'error' ? view.message : '';

  React.useEffect(() => {
    if (reportCall) reportOnce(reportCall, errorText, addResult);
  }, [reportCall, errorText, addResult]);

  if (view.kind === 'streaming') {
    return (
      <Card data-testid={TEST_ID} data-state="streaming">
        <Skeleton active title={false} paragraph={{ rows: 2 }} />
      </Card>
    );
  }
  if (view.kind === 'error') {
    return <Alert data-testid={TEST_ID} data-state="error" type="error" showIcon title={view.message} />;
  }

  const answered = view.kind === 'answered';
  const { input } = view;
  // a list draws one row of inputs per value: too many would freeze the page (see formFitsBudget)
  const shown = answered ? view.values : schemaDefaults(input.schema);
  const fits = formFitsBudget(input.schema, shown);
  if (answered && !fits) {
    return <Alert data-testid={TEST_ID} data-state="too-large" type="warning" showIcon title="This answer is too large to show here." />;
  }
  const submit = (values: Record<string, unknown>) =>
    void send(async () => {
      setSending(true);
      setFailure(undefined);
      try {
        answerWithValues(addResult, values);
      } catch (error) {
        setFailure(error instanceof Error && error.message ? error.message : 'Sending the answer failed. Try again.');
        // rethrown so oncePerFlight lets the user send again
        throw error;
      } finally {
        setSending(false);
      }
    }).catch(() => undefined);

  return (
    <Card data-testid={TEST_ID} data-state={view.kind} title={input.title}>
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
            data-testid={`${TEST_ID}-submit`}
          >
            {answered ? 'Sent' : (input.submitLabel ?? 'Submit')}
          </Button>
        </Space>
        {failure && <Alert style={{ marginTop: 12 }} type="error" showIcon title={failure} data-testid={`${TEST_ID}-failure`} />}
      </Form>
    </Card>
  );
}
