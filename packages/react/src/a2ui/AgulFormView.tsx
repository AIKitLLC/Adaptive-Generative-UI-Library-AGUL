/**
 * The view of `AgulForm`: AGUL's schema form inside an error boundary, wired to the A2UI data model.
 *
 * Untrusted input never throws out of here: bad props show an alert and are reported to the agent
 * once, and a render error is caught by the boundary.
 */
import React from 'react';
import { Alert, Button, Card, Form, Typography } from 'antd';
import type { ComponentContext } from '@a2ui/web_core/v1_0';
import { formFitsBudget } from '@aikitstudio/agul-core';
import { renderSchemaFields, schemaDefaults } from '../components/FormView.js';
import { useAgulPlugins } from '../plugins/PluginContext.js';
import { ToolPartBoundary } from '../ai-sdk/ToolPartBoundary.js';
import { initialValues, mergeValues, readAgulFormProps } from './form-props.js';
import { oncePerFlight, submitAgulForm } from './submit.js';
import { useDynamicText, useDynamicValue } from './use-dynamic.js';

const reported = new WeakSet<object>();
const TOO_LARGE = 'The form values have too many list rows to draw. Send fewer rows.';

/** Tells the agent once per props version that its form could not be drawn, so it can send a new one. */
function reportOnce(context: ComponentContext, message: string): void {
  const properties = context.componentModel.properties as object;
  const surface = context.dataContext.surface;
  if (!surface || reported.has(properties)) return;
  reported.add(properties);
  try {
    void Promise.resolve(
      surface.dispatchError({
        code: 'VALIDATION_FAILED',
        message,
        surfaceId: surface.id,
        details: { componentId: context.componentModel.id },
      }),
    ).catch(() => undefined);
  } catch {
    // reporting is best effort; the alert is still shown
  }
}

function FormError({ message }: { message: string }): React.ReactElement {
  return <Alert data-testid="agul-a2ui-form" data-state="error" type="error" showIcon title={message} />;
}

function AgulFormView({ context }: { context: ComponentContext }): React.ReactElement {
  const props = readAgulFormProps(context.componentModel.properties);
  const raw = context.componentModel.properties as Record<string, unknown>;
  const title = useDynamicText(context.dataContext, raw.title);
  const description = useDynamicText(context.dataContext, raw.description);
  const submitLabel = useDynamicText(context.dataContext, raw.submitLabel);
  const valuePath = props.ok ? props.valuePath : undefined;
  const stored = useDynamicValue(context.dataContext, valuePath ? { '@path': valuePath } : undefined);
  const plugins = useAgulPlugins();
  const [form] = Form.useForm();
  const [sending, setSending] = React.useState(false);
  const [failure, setFailure] = React.useState<string>();
  // the JSON this form last wrote, to tell its own echo from the agent's update
  const written = React.useRef<string>(undefined);
  // one guard per mount, so a double click or a second Enter sends the form once
  const [send] = React.useState(() => oncePerFlight((run: () => Promise<void>) => run()));
  // the values the agent last stored, not the rows the user added while editing
  const [agentValues, setAgentValues] = React.useState<unknown>(stored);
  const drawn = props.ok ? { ...schemaDefaults(props.schema), ...initialValues(stored) } : undefined;
  // a list draws one row of inputs per stored value: too many would freeze the page (see formFitsBudget)
  const fits = !props.ok || formFitsBudget(props.schema, { ...schemaDefaults(props.schema), ...initialValues(agentValues) });
  const errorText = props.ok ? (fits ? undefined : TOO_LARGE) : props.message;

  React.useEffect(() => {
    if (errorText) reportOnce(context, errorText);
  }, [context, errorText]);

  // the agent may fill the data model after the form is drawn: show what it wrote, not our own echo
  const storedJson = JSON.stringify(stored ?? null);
  React.useEffect(() => {
    if (storedJson === written.current || stored === undefined) return;
    setAgentValues(stored);
    // the alert is up, so no form is mounted: the next form starts from `drawn`
    if (errorText) return;
    // too many rows: the next render shows the alert, so the rows are never drawn
    if (props.ok && !formFitsBudget(props.schema, { ...schemaDefaults(props.schema), ...initialValues(stored) })) return;
    form.setFieldsValue(initialValues(stored));
    // `storedJson` stands for `stored`; the schema and the alert are read again on every agent update
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, storedJson]);

  if (!props.ok || errorText) return <FormError message={errorText ?? 'The form cannot be drawn.'} />;

  const { valuePath: path, action } = props;
  const submit = (values: unknown) =>
    void send(async () => {
      setSending(true);
      setFailure(undefined);
      try {
        const merged = mergeValues(stored, values);
        written.current = JSON.stringify(merged);
        await submitAgulForm(context, path, action, merged);
      } catch (error) {
        setFailure(error instanceof Error && error.message ? error.message : 'Sending the form failed. Try again.');
      } finally {
        setSending(false);
      }
    });

  const onValuesChange = (_: unknown, all: unknown) => {
    const values = mergeValues(stored, all);
    written.current = JSON.stringify(values);
    try {
      context.dataContext.set(path, values);
    } catch {
      // a path the data model refuses: the values still go out on submit
    }
  };

  return (
    <Card data-testid="agul-a2ui-form" data-state="form" title={title}>
      {description && <Typography.Paragraph type="secondary">{description}</Typography.Paragraph>}
      <Form
        form={form}
        layout="vertical"
        onFinish={submit}
        onValuesChange={onValuesChange}
        initialValues={drawn}
        disabled={sending}
      >
        {renderSchemaFields(props.schema, { schemas: {}, plugins })}
        <Button type="primary" htmlType="submit" loading={sending} data-testid="agul-a2ui-form-submit">
          {submitLabel ?? 'Submit'}
        </Button>
        {failure && <Alert style={{ marginTop: 12 }} type="error" showIcon title={failure} data-testid="agul-a2ui-form-failure" />}
      </Form>
    </Card>
  );
}

export function AgulFormRender({ context }: { context: ComponentContext }): React.ReactElement {
  const onError = (error: unknown) =>
    reportOnce(context, `The form could not be drawn: ${error instanceof Error ? error.message : String(error)}`);
  return (
    <ToolPartBoundary onError={onError} testId="agul-a2ui-form">
      <AgulFormView context={context} />
    </ToolPartBoundary>
  );
}
