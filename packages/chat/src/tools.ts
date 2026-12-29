import type { ToolPart, ToolState } from './model.js';

const BIT: Record<ToolState, number> = {
  'input-streaming': 1,
  'input-available': 2,
  'approval-requested': 4,
  'approval-responded': 8,
  'output-available': 16,
  'output-error': 32,
  'output-denied': 64,
};

const NEXT_MASK: Record<ToolState, number> = {
  'input-streaming': 118, // 2|4|16|32|64
  'input-available': 116, // 4|16|32|64
  'approval-requested': 120, // 8|16|32|64
  'approval-responded': 112, // 16|32|64
  'output-available': 0,
  'output-error': 0,
  'output-denied': 0,
};

export function canMoveTo(from: ToolState, to: ToolState): boolean {
  return (NEXT_MASK[from] & BIT[to]) !== 0;
}

/** Moves the part to `to` with `changes`, or returns it unchanged when that move is not allowed. */
export function moveTool(part: ToolPart, to: ToolState, changes?: Partial<ToolPart>): ToolPart {
  if ((NEXT_MASK[part.state] & BIT[to]) === 0) return part;
  return changes ? { ...part, ...changes, state: to } : { ...part, state: to };
}

/** Parses streamed arguments; text that is not complete JSON stays unparsed. */
export function parseToolInput(text: string): unknown {
  let i = 0;
  while (i < text.length && text.charCodeAt(i) <= 32) i += 1;
  if (i === text.length) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
