// `@aikitstudio/agul-react/ai-sdk`: draw Vercel AI SDK tool calls with AGUL.
export { AgulToolPart, type AgulToolPartProps } from './AgulToolPart.js';
export {
  agulToolOutput,
  readAgulToolPart,
  toolNameOf,
  type AgulToolOutput,
  type AgulToolPartView,
  type AiSdkToolPart,
} from './tool-part.js';
export {
  AGUL_FORM_TOOL_NAME,
  AGUL_FORM_TOOL_DESCRIPTION,
  agulFormToolInputSchema,
  readFormToolInput,
  type AgulFormToolInput,
} from '@aikitstudio/agul-core';
