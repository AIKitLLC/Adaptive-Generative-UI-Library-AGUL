// `@aikitstudio/agul-react/copilotkit`: draw CopilotKit `agul_form` tool calls with AGUL (no CopilotKit import).
export { agulFormTool, type AgulFormTool, type AgulFormToolOptions } from './agul-form-tool.js';
export { AgulCopilotForm } from './AgulCopilotForm.js';
export { agulFormParameters, type AgulFormParameters, type AgulFormToolArgs } from './parameters.js';
export {
  agulCopilotError,
  readAgulCopilotToolCall,
  type AgulCopilotView,
  type CopilotKitToolRenderProps,
} from './tool-call.js';
export {
  AGUL_FORM_TOOL_NAME,
  AGUL_FORM_TOOL_DESCRIPTION,
  agulFormToolInputSchema,
  cleanFormSchema,
  readFormToolInput,
  type AgulFormToolInput,
} from '@aikitstudio/agul-core';
