import { useState } from 'react';
import { AgulToolPart, type AgulToolError, type AgulToolOutput, type AiSdkToolPart } from '@aikitstudio/agul-react/ai-sdk';
import { callId, sampleAnswer, sampleFormCall, startAnswered } from './sample.js';

/**
 * Vercel AI SDK: a `useChat` tool part. Here the part is held in state; in an app it comes from
 * `message.parts`, and `addToolOutput` comes from `useChat`.
 */
export function AiSdkCard() {
  const [part, setPart] = useState<AiSdkToolPart>(() => ({
    type: 'tool-agul_form',
    toolCallId: callId('ai-sdk'),
    input: sampleFormCall,
    ...(startAnswered() ? { state: 'output-available', output: sampleAnswer } : { state: 'input-available' }),
  }));
  return (
    <AgulToolPart
      part={part}
      addToolOutput={(result) => setPart((current) => ({ ...current, ...toPartUpdate(result) }))}
    />
  );
}

/** What `useChat` does to the part after `addToolOutput`: an answer or an error. */
function toPartUpdate(result: AgulToolOutput | AgulToolError): Partial<AiSdkToolPart> {
  return 'state' in result
    ? { state: 'output-error', errorText: result.errorText }
    : { state: 'output-available', output: result.output };
}
