/**
 * Mock agents for the sample "Agent Chat" spec (public/examples/agent-chat.json): one speaks AG-UI, one the AI SDK
 * UI message stream. Both ask for approval before a "delete", so the demo and the e2e tests show tool calls and
 * approvals end to end. Nothing is stored, so nothing is really deleted.
 */

export const AGENT_PREFIX = '/mock/agent';

type Json = Record<string, unknown>;

const encoder = new TextEncoder();

function sse(events: unknown[], headers: Record<string, string> = {}): Response {
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
  return new Response(encoder.encode(body), {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', ...headers },
  });
}

/** Words that turn "delete" around, as in "never mind, don't delete record 7". */
const NEGATED = /\b(?:don'?t|do not|never|not|no|stop|cancel)\b[^.!?]*\bdelete\b/i;

/**
 * The record number a message asks to delete, or undefined when it asks for something else or says not to.
 * The approval card stays the real safety net; this only keeps the demo from asking about a "don't".
 */
export function deleteTarget(text: string): number | undefined {
  if (NEGATED.test(text)) return undefined;
  const match = /\bdelete\b\D*(\d+)/i.exec(text);
  return match ? Number(match[1]) : undefined;
}

/** A tool call id that is new each run, as real agents mint them; the record number stays at the end. */
const callId = (run: string, target: number) => `call-${run}-${target}`;
const recordOf = (toolCallId: string) => /-(\d+)$/.exec(toolCallId)?.[1] ?? '?';
const outcome = (record: string, approved: boolean) => (approved ? `Done, record ${record} is deleted.` : `OK, record ${record} stays.`);

const words = (text: string) => text.match(/\S+\s*/g) ?? [text];

function answer(question: string): string {
  return `You said: "${question}". Ask me to delete a record (try "Delete record 7") to see an approval.`;
}

/** Text of a message in either request shape: AG-UI `content`, or AI SDK `parts`. */
function messageText(message: Json | undefined): string {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  const parts = Array.isArray(message.parts) ? (message.parts as Json[]) : [];
  return parts.map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : '')).join('');
}

const lastUser = (messages: Json[]) => [...messages].reverse().find((message) => message.role === 'user');

// AG-UI: RunAgentInput in, events out. An approval is an interrupt on RUN_FINISHED; the answer comes back in
// `resume` on the next run.
function agUi(input: Json): Response {
  const threadId = String(input.threadId ?? 'thread');
  const runId = String(input.runId ?? 'run');
  const run = { threadId, runId };
  const resume = Array.isArray(input.resume) ? (input.resume as Json[]) : [];

  if (resume.length > 0) {
    const events: unknown[] = [{ type: 'RUN_STARTED', ...run }];
    const said: string[] = [];
    for (const entry of resume) {
      const interruptId = String(entry.interruptId ?? '');
      const toolCallId = interruptId.replace(/^ask-/, '');
      const approved = (entry.payload as Json | undefined)?.approved === true && entry.status === 'resolved';
      const record = recordOf(toolCallId);
      events.push({
        type: 'TOOL_CALL_RESULT',
        messageId: `result-${toolCallId}`,
        toolCallId,
        content: approved ? `Record ${record} deleted` : `Record ${record} kept: you said no`,
      });
      said.push(outcome(record, approved));
    }
    // a real agent confirms in words, not only inside the tool card
    const messageId = `msg-${runId}`;
    events.push(
      { type: 'TEXT_MESSAGE_START', messageId, role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId, delta: said.join(' ') },
      { type: 'TEXT_MESSAGE_END', messageId },
      { type: 'RUN_FINISHED', ...run },
    );
    return sse(events);
  }

  const question = messageText(lastUser((input.messages as Json[] | undefined) ?? []));
  const target = deleteTarget(question);
  if (target !== undefined) {
    const toolCallId = callId(runId, target);
    return sse([
      { type: 'RUN_STARTED', ...run },
      { type: 'TOOL_CALL_START', toolCallId, toolCallName: 'delete_record' },
      { type: 'TOOL_CALL_ARGS', toolCallId, delta: JSON.stringify({ id: target }) },
      { type: 'TOOL_CALL_END', toolCallId },
      {
        type: 'RUN_FINISHED',
        ...run,
        outcome: { type: 'interrupt', interrupts: [{ id: `ask-${toolCallId}`, reason: 'tool_approval', toolCallId, message: `Delete record ${target}? This cannot be undone.` }] },
      },
    ]);
  }

  const messageId = `msg-${runId}`;
  return sse([
    { type: 'RUN_STARTED', ...run },
    { type: 'TEXT_MESSAGE_START', messageId, role: 'assistant' },
    ...words(answer(question)).map((delta) => ({ type: 'TEXT_MESSAGE_CONTENT', messageId, delta })),
    { type: 'TEXT_MESSAGE_END', messageId },
    { type: 'RUN_FINISHED', ...run },
  ]);
}

// AI SDK: `{ id, messages }` with UIMessage parts in, a UI message stream out. The answer to an approval comes
// back inside the tool part, in state `approval-responded`.
const AI_SDK_HEADERS = { 'x-vercel-ai-ui-message-stream': 'v1' };

function aiSdk(input: Json): Response {
  const messages = (input.messages as Json[] | undefined) ?? [];
  const last = messages.at(-1);
  const answered = ((last?.role === 'assistant' ? last.parts : []) as Json[] | undefined ?? []).filter((part) => part.state === 'approval-responded');

  if (answered.length > 0) {
    const messageId = String(last!.id ?? 'assistant');
    const events: unknown[] = [{ type: 'start', messageId }];
    const said: string[] = [];
    for (const part of answered) {
      const toolCallId = String(part.toolCallId);
      const record = String((part.input as Json | undefined)?.id ?? '?');
      const approved = (part.approval as Json | undefined)?.approved === true;
      if (approved) events.push({ type: 'tool-output-available', toolCallId, output: `Record ${record} deleted` });
      else events.push({ type: 'tool-output-denied', toolCallId });
      said.push(outcome(record, approved));
    }
    events.push(
      { type: 'text-start', id: 'outcome' },
      { type: 'text-delta', id: 'outcome', delta: said.join(' ') },
      { type: 'text-end', id: 'outcome' },
      { type: 'finish' },
    );
    return sse(events, AI_SDK_HEADERS);
  }

  const question = messageText(lastUser(messages));
  const target = deleteTarget(question);
  const messageId = `msg-${messages.length}`;
  if (target !== undefined) {
    const toolCallId = callId(String(messages.length), target);
    return sse(
      [
        { type: 'start', messageId },
        { type: 'tool-input-available', toolCallId, toolName: 'delete_record', title: 'Delete a record', input: { id: target } },
        { type: 'tool-approval-request', approvalId: `ask-${toolCallId}`, toolCallId, reason: `Delete record ${target}? This cannot be undone.` },
        { type: 'finish' },
      ],
      AI_SDK_HEADERS,
    );
  }

  return sse(
    [
      { type: 'start', messageId },
      { type: 'text-start', id: 'text-1' },
      ...words(answer(question)).map((delta) => ({ type: 'text-delta', id: 'text-1', delta })),
      { type: 'text-end', id: 'text-1' },
      { type: 'finish' },
    ],
    AI_SDK_HEADERS,
  );
}

export async function handleAgentMock(request: Request): Promise<Response> {
  // the static demo serves the app under a base path, so the prefix may not start the pathname
  const { pathname } = new URL(request.url);
  const path = pathname.slice(pathname.indexOf(AGENT_PREFIX) + AGENT_PREFIX.length).replace(/\/+$/, '');
  if (request.method !== 'POST' || (path !== '/ag-ui' && path !== '/ai-sdk')) {
    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
  }
  let input: Json;
  try {
    input = (await request.json()) as Json;
  } catch {
    return new Response(JSON.stringify({ message: 'The body must be JSON' }), { status: 400, headers: { 'content-type': 'application/json' } });
  }
  return path === '/ag-ui' ? agUi(input) : aiSdk(input);
}
