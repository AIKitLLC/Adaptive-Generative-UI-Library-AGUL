/**
 * `agulFormTool()`: the `agul_form` tool, ready for CopilotKit's `useHumanInTheLoop`.
 *
 * Why one factory: a CopilotKit app should get AGUL's form with one hook call,
 * `useHumanInTheLoop(agulFormTool())`, with the same tool name, description and input schema as the
 * other AGUL adapters. The object only has the fields of CopilotKit 1.92's `ReactHumanInTheLoop`, so it
 * works without AGUL importing CopilotKit.
 */
import type React from 'react';
import { AGUL_FORM_TOOL_DESCRIPTION, AGUL_FORM_TOOL_NAME } from '@aikitstudio/agul-core';
import { AgulCopilotForm } from './AgulCopilotForm.js';
import { agulFormParameters, type AgulFormParameters } from './parameters.js';
import type { CopilotKitToolRenderProps } from './tool-call.js';

export interface AgulFormToolOptions {
  /** Tool name the model calls. Default `agul_form`. */
  name?: string;
  /** Tool description for the model. Default `AGUL_FORM_TOOL_DESCRIPTION`. */
  description?: string;
  /** Register the tool for this CopilotKit agent only. Default: every agent. */
  agentId?: string;
  /** Run the agent again after the user answers. CopilotKit's default when not set. */
  followUp?: boolean;
  /** Hide the tool from the agent without unregistering it. CopilotKit's default (shown) when not set. */
  available?: boolean;
}

/** The tool definition `useHumanInTheLoop` takes (`ReactHumanInTheLoop` in `@copilotkit/react-core/v2`). */
export interface AgulFormTool {
  name: string;
  description: string;
  parameters: AgulFormParameters;
  /** A function component, so it fits CopilotKit's `ComponentType` render without a class's `defaultProps`. */
  render: (props: CopilotKitToolRenderProps) => React.ReactElement;
  agentId?: string;
  followUp?: boolean;
  available?: boolean;
}

/**
 * The `agul_form` tool for CopilotKit: `useHumanInTheLoop(agulFormTool())`.
 * The model sends a JSON Schema, AGUL draws the form, and the submitted values go back as the tool result.
 */
export function agulFormTool(options: AgulFormToolOptions = {}): AgulFormTool {
  const tool: AgulFormTool = {
    name: options.name ?? AGUL_FORM_TOOL_NAME,
    description: options.description ?? AGUL_FORM_TOOL_DESCRIPTION,
    parameters: agulFormParameters,
    // one component for every call, so CopilotKit does not remount the form on each render of the host
    render: AgulCopilotForm,
  };
  if (options.agentId !== undefined) tool.agentId = options.agentId;
  if (options.followUp !== undefined) tool.followUp = options.followUp;
  if (options.available !== undefined) tool.available = options.available;
  return tool;
}
