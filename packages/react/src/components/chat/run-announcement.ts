import { messageText, type ChatError, type ChatMessage, type ChatStatus } from '@aikitstudio/agul-chat';
import { humanizeToolName } from './tool-label.js';

const busy = (status: ChatStatus) => status === 'submitted' || status === 'streaming';

/**
 * What a screen reader hears when a run ends: once, as a whole, instead of every streamed token. Returns
 * undefined while the run goes on or when nothing ended.
 */
export function runAnnouncement(before: ChatStatus, now: ChatStatus, messages: ChatMessage[], error?: ChatError): string | undefined {
  if (!busy(before) || busy(now)) return undefined;
  if (now === 'error') return `The reply failed: ${error?.message ?? 'something went wrong'}`;
  const last = messages.at(-1);
  if (!last || last.role !== 'assistant') return undefined;
  if (last.stopped) return 'Stopped. The reply may be cut short.';
  const waiting = last.parts.find((part) => part.type === 'tool' && part.state === 'approval-requested' && !part.approval?.isAutomatic);
  if (waiting && waiting.type === 'tool') return `The agent needs your approval to run ${waiting.title ?? humanizeToolName(waiting.toolName)}.`;
  const text = messageText(last).trim();
  return text || 'The agent finished without a text reply.';
}
