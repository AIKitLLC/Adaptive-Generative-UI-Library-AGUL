import type { ChatError, ChatMessage, ChatStatus } from '@aikitstudio/agul-chat';
import { humanizeToolName } from './tool-label.js';

/** Cap live-region announcements so multi-MB replies never force Blink to shape a 5 MB single-line text node. */
const MAX_ANNOUNCEMENT_CHARS = 512;

const busy = (status: ChatStatus) => status === 'submitted' || status === 'streaming';

function boundedMessageText(message: ChatMessage, maxChars: number): string {
  let out = '';
  let started = false;
  let truncated = false;
  const parts = message.parts;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    if (part.type !== 'text' || !part.text) continue;
    let chunk = part.text;
    if (!started) {
      chunk = chunk.trimStart();
      if (!chunk) continue;
      started = true;
    }
    const need = maxChars + 1 - out.length;
    if (chunk.length >= need) {
      out += chunk.slice(0, need);
      truncated = true;
      break;
    }
    out += chunk;
  }
  if (!out) return '';
  if (truncated || out.length > maxChars) {
    return `${out.slice(0, maxChars).trimEnd()}…`;
  }
  return out.trimEnd();
}

/**
 * What a screen reader hears when a run ends: once, as a whole, instead of every streamed token. Returns
 * undefined while the run goes on or when nothing ended.
 */
export function runAnnouncement(before: ChatStatus, now: ChatStatus, messages: ChatMessage[], error?: ChatError): string | undefined {
  if (!busy(before) || busy(now)) return undefined;
  if (now === 'error') {
    const msg = error?.message ?? 'something went wrong';
    const bounded = msg.length > MAX_ANNOUNCEMENT_CHARS ? `${msg.slice(0, MAX_ANNOUNCEMENT_CHARS).trimEnd()}…` : msg;
    return `The reply failed: ${bounded}`;
  }
  const last = messages.at(-1);
  if (!last || last.role !== 'assistant') return undefined;
  if (last.stopped) return 'Stopped. The reply may be cut short.';
  const waiting = last.parts.find((part) => part.type === 'tool' && part.state === 'approval-requested' && !part.approval?.isAutomatic);
  if (waiting && waiting.type === 'tool') return `The agent needs your approval to run ${waiting.title ?? humanizeToolName(waiting.toolName)}.`;
  const text = boundedMessageText(last, MAX_ANNOUNCEMENT_CHARS);
  return text || 'The agent finished without a text reply.';
}
