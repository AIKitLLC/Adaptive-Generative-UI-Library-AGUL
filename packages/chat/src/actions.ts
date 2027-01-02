import type { JsonPatchOp } from '@aikitstudio/agul-patch';
import type { ChatRole, ServerApprovalFields } from './model.js';

/**
 * What a transport tells the reducer. Protocol-neutral: an AG-UI, AI SDK or plain-text adapter each turn
 * their own events into these. Ids come from the caller so the reducer stays pure.
 */
export type ChatAction =
  /** A new user message also expires every approval still asked for: the user moved on from it. */
  | { type: 'user-message'; id: string; text: string }
  | { type: 'run-start'; runId?: string }
  | { type: 'run-finish' }
  /**
   * The run failed. Open text is closed, and tool calls still open in this turn end as `output-error`:
   * an approval still requested is expired, because the run that asked for it is gone.
   */
  /**
   * `notSent`: the request never reached the server (an HTTP error or no connection), so answers the user gave
   * stay answered and unsent, ready to send again, instead of ending as failed calls.
   */
  | { type: 'run-error'; message: string; code?: string; messageId?: string; notSent?: boolean }
  /** The user stopped the reply (AI SDK `abort`). Like a failure, but the state goes back to `ready`. */
  | { type: 'run-abort'; reason?: string }
  | { type: 'message-start'; messageId: string; role?: ChatRole }
  | { type: 'text-delta'; messageId: string; partId: string; delta: string }
  | { type: 'text-end'; messageId: string; partId: string }
  | { type: 'reasoning-delta'; messageId: string; partId: string; delta: string }
  | { type: 'reasoning-end'; messageId: string; partId: string }
  | { type: 'tool-start'; messageId: string; toolCallId: string; toolName: string; title?: string }
  | { type: 'tool-input-delta'; toolCallId: string; delta: string }
  /** Arguments are complete: either given parsed, or parsed from the streamed text. */
  | { type: 'tool-input'; toolCallId: string; input?: unknown }
  /**
   * `reason` is why the server asks; it is shown to the user and never answers anything. With `messageId`, an
   * approval for a call this state has no part for (from a reload, an earlier session, a subagent) still shows,
   * as a new tool part in that message, so the user is not left with an agent silently waiting on them.
   */
  | {
      type: 'tool-approval-request';
      toolCallId: string;
      approvalId: string;
      reason?: string;
      expiresAt?: string;
      messageId?: string;
      toolName?: string;
      /** Kept on the approval and sent back with the answer, so a server that signs its requests accepts it. */
      server?: ServerApprovalFields;
    }
  /**
   * The answer to an approval: the user's, given in this UI, or the server's record of an answer it already
   * has. A transport never makes one up, and it only counts while the approval is requested.
   */
  /** `at` (ms since epoch) is when the user answered; an answer after the approval's `expiresAt` does not count. */
  | { type: 'tool-approval-response'; approvalId: string; approved: boolean; reason?: string; at?: number }
  /** These answers reached the server. */
  | { type: 'tool-approval-sent'; approvalIds: string[] }
  | { type: 'tool-output'; toolCallId: string; output: unknown }
  /** The call failed. `input` is set when the arguments themselves were invalid. */
  | { type: 'tool-error'; toolCallId: string; errorText: string; input?: unknown }
  | { type: 'tool-denied'; toolCallId: string }
  | { type: 'data'; messageId: string; name: string; id?: string; data: unknown }
  | {
      type: 'file-part';
      messageId: string;
      id: string;
      name: string;
      mediaType: string;
      url?: string;
      sizeBytes?: number;
    }
  | {
      type: 'source-part';
      messageId: string;
      id: string;
      sourceType: 'url' | 'document';
      url?: string;
      title?: string;
      mediaType?: string;
    }
  | { type: 'state-snapshot'; state: unknown }
  | { type: 'state-delta'; delta: readonly JsonPatchOp[] }
  | { type: 'reset' };
