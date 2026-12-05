import type { ToolPart } from '@aikitstudio/agul-chat';

/**
 * A tool name people can read: `delete_user_records` and `deleteUserRecords` become "Delete user records".
 * The raw name stays available to developers on the card's `title` attribute.
 */
export function humanizeToolName(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_\-.:/]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
  if (words.length === 0) return 'Tool call';
  const [first, ...rest] = words;
  return [first!.charAt(0).toUpperCase() + first!.slice(1), ...rest].join(' ');
}

const short = (value: unknown) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
};

/** One line with the first few simple arguments ("id: 7, table: users"), so the folded card still says what it does. */
export function argumentSummary(input: unknown, max = 3): string | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== 'object') return short(input);
  const simple = Object.entries(input as Record<string, unknown>).filter(([, value]) => value === null || typeof value !== 'object');
  if (simple.length === 0) return undefined;
  const shown = simple.slice(0, max).map(([key, value]) => `${key}: ${short(value)}`);
  return simple.length > max ? `${shown.join(', ')}, …` : shown.join(', ');
}

export interface ToolStatus {
  text: string;
  color?: string;
}

/** The tag on a tool card. It says what happened to the call, not only the raw state. */
export function toolStatus(tool: ToolPart): ToolStatus {
  switch (tool.state) {
    case 'input-streaming':
      return { text: 'Preparing', color: 'processing' };
    case 'input-available':
      return { text: 'Running', color: 'processing' };
    case 'approval-requested':
      return tool.approval?.isAutomatic ? { text: 'Being checked', color: 'processing' } : { text: 'Needs your approval', color: 'warning' };
    case 'approval-responded':
      return tool.approval?.sent ? { text: 'Answer sent', color: 'processing' } : { text: 'Sending your answer…', color: 'processing' };
    case 'output-available':
      return { text: 'Done', color: 'success' };
    case 'output-denied':
      return { text: 'Denied' };
    case 'output-error':
      // an expired or stopped call never ran; "Failed" would read as "it ran and broke"
      if (tool.endReason === 'expired') return { text: 'Not run' };
      if (tool.endReason === 'stopped') return { text: 'Stopped' };
      if (tool.endReason === 'run-failed') return { text: 'Not finished', color: 'error' };
      return { text: 'Failed', color: 'error' };
  }
}
