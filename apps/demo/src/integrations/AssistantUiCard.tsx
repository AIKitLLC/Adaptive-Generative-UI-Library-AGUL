import { useState } from 'react';
import { AgulAssistantForm, type AssistantUiToolCallProps } from '@aikitstudio/agul-react/assistant-ui';
import { callId, sampleAnswer, sampleFormCall, startAnswered } from './sample.js';

/**
 * assistant-ui: the props assistant-ui passes to the tool's render for an `agul_form` call
 * (registered with `Tools({ toolkit: agulFormToolkit() })`). Here they are held in
 * state; in an app assistant-ui sets the result after `addResult`.
 */
export function AssistantUiCard() {
  const [result, setResult] = useState<unknown>(() => (startAnswered() ? sampleAnswer : undefined));
  const done = result !== undefined;
  const props: AssistantUiToolCallProps = {
    toolCallId: callId('assistant-ui'),
    toolName: 'agul_form',
    args: sampleFormCall,
    result,
    status: { type: done ? 'complete' : 'requires-action' },
    addResult: (answer: never) => setResult(answer),
  };
  return <AgulAssistantForm {...props} />;
}
