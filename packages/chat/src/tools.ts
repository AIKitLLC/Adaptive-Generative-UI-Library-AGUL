import { TERMINAL_TOOL_STATES, type ToolPart, type ToolState } from './model.js';

/**
 * Which tool states may follow which. The server is the source of truth for results, so an `output-*`
 * may arrive from any open state; but an approval can only be answered while it is requested, and a
 * finished call never reopens.
 */
const NEXT: Record<ToolState, readonly ToolState[]> = {
  'input-streaming': ['input-available', 'approval-requested', ...TERMINAL_TOOL_STATES],
  'input-available': ['approval-requested', ...TERMINAL_TOOL_STATES],
  'approval-requested': ['approval-responded', ...TERMINAL_TOOL_STATES],
  'approval-responded': TERMINAL_TOOL_STATES,
  'output-available': [],
  'output-error': [],
  'output-denied': [],
};

export function canMoveTo(from: ToolState, to: ToolState): boolean {
  return NEXT[from].includes(to);
}

/** Moves the part to `to` with `changes`, or returns it unchanged when that move is not allowed. */
export function moveTool(part: ToolPart, to: ToolState, changes: Partial<ToolPart> = {}): ToolPart {
  if (!canMoveTo(part.state, to)) return part;
  return { ...part, ...changes, state: to };
}

/** Parses streamed arguments; text that is not complete JSON stays unparsed. */
export function parseToolInput(text: string): unknown {
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
