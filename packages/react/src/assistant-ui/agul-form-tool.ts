/**
 * `agulFormToolkit()`: the `agul_form` human tool, ready for assistant-ui's `Tools({ toolkit })`.
 *
 * Why one factory: an assistant-ui app should get AGUL's form with one toolkit entry, with the same tool
 * name, description and input schema as the other AGUL adapters. The objects only have the fields of
 * assistant-ui 0.15's human tool (`type: "human"`, `parameters`, `render`), so they work without AGUL
 * importing assistant-ui.
 */
import type React from 'react';
import { AGUL_FORM_TOOL_DESCRIPTION, AGUL_FORM_TOOL_NAME, agulFormToolInputSchema } from '@aikitstudio/agul-core';
import { AgulAssistantForm } from './AgulAssistantForm.js';
import type { AssistantUiToolCallProps } from './tool-call.js';

export interface AgulAssistantToolOptions {
  /** Tool name the model calls. Default `agul_form`. */
  name?: string;
  /** Tool description for the model. Default `AGUL_FORM_TOOL_DESCRIPTION`. */
  description?: string;
  /** Hide the tool from the model while true. assistant-ui's default (shown) when not set. */
  disabled?: boolean;
}

/** JSON Schema of the tool input, as a plain mutable object (assistant-ui takes a JSON Schema 7). */
export interface AgulFormJsonSchema {
  type: 'object';
  properties: Record<string, { type: 'object' | 'string'; description: string }>;
  required: string[];
  additionalProperties: boolean;
}

/** A human tool for assistant-ui's toolkit: the run pauses until the form is answered. */
export interface AgulAssistantTool {
  type: 'human';
  description: string;
  parameters: AgulFormJsonSchema;
  /** A function component, so it fits assistant-ui's `ComponentType` render without a class's `defaultProps`. */
  render: (props: AssistantUiToolCallProps) => React.ReactElement;
  disabled?: boolean;
}

/** The `agul_form` human tool. Put it in a toolkit under the tool name, or use {@link agulFormToolkit}. */
export function agulFormHumanTool(options: Omit<AgulAssistantToolOptions, 'name'> = {}): AgulAssistantTool {
  const { properties, required, additionalProperties } = agulFormToolInputSchema;
  const tool: AgulAssistantTool = {
    type: 'human',
    description: options.description ?? AGUL_FORM_TOOL_DESCRIPTION,
    // a fresh copy, so a host that edits its toolkit cannot change the shared schema
    parameters: {
      type: 'object',
      properties: Object.fromEntries(Object.entries(properties).map(([key, value]) => [key, { ...value }])),
      required: [...required],
      additionalProperties,
    },
    // one component for every call, so assistant-ui does not remount the form on each render of the host
    render: AgulAssistantForm,
  };
  if (options.disabled !== undefined) tool.disabled = options.disabled;
  return tool;
}

/**
 * A toolkit with the `agul_form` tool: `Tools({ toolkit: agulFormToolkit() })`, or spread it into your own.
 * The model sends a JSON Schema, AGUL draws the form, and the submitted values go back as the tool result.
 */
export function agulFormToolkit(options: AgulAssistantToolOptions = {}): Record<string, AgulAssistantTool> {
  const { name = AGUL_FORM_TOOL_NAME, ...rest } = options;
  return { [name]: agulFormHumanTool(rest) };
}
