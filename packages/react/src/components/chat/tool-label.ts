import type { ToolPart } from '@aikitstudio/agul-chat';

const humanizedCache = new Map<string, string>();
const MAX_HUMANIZE_CACHE = 256;

/**
 * A tool name people can read: `delete_user_records` and `deleteUserRecords` become "Delete user records".
 * The raw name stays available to developers on the card's `title` attribute.
 */
export function humanizeToolName(name: string): string {
  const cached = humanizedCache.get(name);
  if (cached !== undefined) return cached;
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_\-.:/]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
  const result =
    words.length === 0
      ? 'Tool call'
      : [words[0]!.charAt(0).toUpperCase() + words[0]!.slice(1), ...words.slice(1)].join(' ');
  if (humanizedCache.size < MAX_HUMANIZE_CACHE) {
    humanizedCache.set(name, result);
  }
  return result;
}

const short = (value: unknown) => {
  const text =
    typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean' || value === null
        ? String(value)
        : JSON.stringify(value);
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
};

/** One line with the first few simple arguments ("id: 7, table: users"), so the folded card still says what it does. */
export function argumentSummary(input: unknown, max = 3): string | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== 'object') return short(input);
  const rec = input as Record<string, unknown>;
  let out = '';
  let count = 0;
  for (const key in rec) {
    if (!Object.hasOwn(rec, key)) continue;
    const value = rec[key];
    if (value !== null && typeof value === 'object') continue;
    if (count === max) return `${out}, …`;
    if (count > 0) out += ', ';
    out += `${key}: ${short(value)}`;
    count += 1;
  }
  return count === 0 ? undefined : out;
}

export interface ToolStatus {
  text: string;
  color?: string;
}

const STATUS_PREPARING: ToolStatus = Object.freeze({ text: 'Preparing', color: 'processing' });
const STATUS_RUNNING: ToolStatus = Object.freeze({ text: 'Running', color: 'processing' });
const STATUS_BEING_CHECKED: ToolStatus = Object.freeze({ text: 'Being checked', color: 'processing' });
const STATUS_NEEDS_APPROVAL: ToolStatus = Object.freeze({ text: 'Needs your approval', color: 'warning' });
const STATUS_ANSWER_SENT: ToolStatus = Object.freeze({ text: 'Answer sent', color: 'processing' });
const STATUS_SENDING_ANSWER: ToolStatus = Object.freeze({ text: 'Sending your answer…', color: 'processing' });
const STATUS_DONE: ToolStatus = Object.freeze({ text: 'Done', color: 'success' });
const STATUS_DENIED: ToolStatus = Object.freeze({ text: 'Denied' });
const STATUS_NOT_RUN: ToolStatus = Object.freeze({ text: 'Not run' });
const STATUS_STOPPED: ToolStatus = Object.freeze({ text: 'Stopped' });
const STATUS_NOT_FINISHED: ToolStatus = Object.freeze({ text: 'Not finished', color: 'error' });
const STATUS_FAILED: ToolStatus = Object.freeze({ text: 'Failed', color: 'error' });

/** The tag on a tool card. It says what happened to the call, not only the raw state. */
export function toolStatus(tool: ToolPart): ToolStatus {
  switch (tool.state) {
    case 'input-streaming':
      return STATUS_PREPARING;
    case 'input-available':
      return STATUS_RUNNING;
    case 'approval-requested':
      return tool.approval?.isAutomatic ? STATUS_BEING_CHECKED : STATUS_NEEDS_APPROVAL;
    case 'approval-responded':
      return tool.approval?.sent ? STATUS_ANSWER_SENT : STATUS_SENDING_ANSWER;
    case 'output-available':
      return STATUS_DONE;
    case 'output-denied':
      return STATUS_DENIED;
    case 'output-error':
      // an expired or stopped call never ran; "Failed" would read as "it ran and broke"
      if (tool.endReason === 'expired') return STATUS_NOT_RUN;
      if (tool.endReason === 'stopped') return STATUS_STOPPED;
      if (tool.endReason === 'run-failed') return STATUS_NOT_FINISHED;
      return STATUS_FAILED;
  }
}
