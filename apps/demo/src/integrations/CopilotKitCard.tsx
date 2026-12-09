import { useState } from 'react';
import { AgulCopilotForm, type CopilotKitToolRenderProps } from '@aikitstudio/agul-react/copilotkit';
import { callId, sampleAnswer, sampleFormCall, startAnswered } from './sample.js';

/**
 * CopilotKit: the render props `useHumanInTheLoop(agulFormTool())` passes. Here they are held in
 * state; in an app CopilotKit moves the call from `executing` to `complete` after `respond`.
 */
export function CopilotKitCard() {
  const [result, setResult] = useState<unknown>(() => (startAnswered() ? sampleAnswer : undefined));
  const done = result !== undefined;
  const props: CopilotKitToolRenderProps = {
    name: 'agul_form',
    toolCallId: callId('copilotkit'),
    status: done ? 'complete' : 'executing',
    args: sampleFormCall,
    // CopilotKit passes a string result (an error report) through as it is
    result: done ? (typeof result === 'string' ? result : JSON.stringify(result)) : undefined,
    respond: done ? undefined : async (answer) => setResult(answer),
  };
  return <AgulCopilotForm {...props} />;
}
