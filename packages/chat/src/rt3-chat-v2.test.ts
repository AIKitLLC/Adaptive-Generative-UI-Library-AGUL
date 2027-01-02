import { describe, expect, it } from 'vite-plus/test';
import {
  chatReducer,
  compactEvents,
  createAgUiDecoder,
  createChatClient,
  createFilterToolCallsMiddleware,
  initialChatState,
  parsePartialJson,
  reduceChatBatch,
  type ChatAction,
  type ChatMessage,
  type DataPart,
  type FilePart,
  type SourcePart,
} from './index.js';
import {
  appendChild,
  createMessageTree,
  editMessageBranch,
  getActivePath,
  getBranchInfo,
  switchBranch,
} from './tree.js';

describe('RT-3 @aikitstudio/agul-chat v2 (AG-UI RFC 6902 state, parts, partial JSON, middleware, queue, tree)', () => {
  it('decodes and applies AG-UI STATE_SNAPSHOT, STATE_DELTA, ACTIVITY_SNAPSHOT & ACTIVITY_DELTA fail-closed', () => {
    const decode = createAgUiDecoder();
    const events = [
      { type: 'RUN_STARTED', runId: 'r1' },
      { type: 'STATE_SNAPSHOT', snapshot: { step: 1, items: ['a'], safe: { keep: true } } },
      {
        type: 'STATE_DELTA',
        delta: [
          { op: 'replace', path: '/step', value: 2 },
          { op: 'add', path: '/items/-', value: 'b' },
        ],
      },
      // Hostile prototype-pollution patch MUST fail closed without mutating agentState
      {
        type: 'STATE_DELTA',
        delta: [{ op: 'add', path: '/__proto__/polluted', value: true }],
      },
      { type: 'ACTIVITY_SNAPSHOT', messageId: 'act-1', activityType: 'plan', content: { done: 0, total: 3 } },
      {
        type: 'ACTIVITY_DELTA',
        messageId: 'act-1',
        activityType: 'plan',
        patch: [{ op: 'replace', path: '/done', value: 2 }],
      },
      { type: 'RUN_FINISHED' },
    ];

    const actions = events.flatMap((e) => decode(e));
    const state = reduceChatBatch(initialChatState, actions);
    expect(state.agentState).toEqual({ step: 2, items: ['a', 'b'], safe: { keep: true } });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const actPart = state.messages[0]!.parts.find((p): p is DataPart => p.type === 'data' && p.id === 'act-1');
    expect(actPart?.name).toBe('activity:plan');
    expect(actPart?.data).toEqual({ done: 2, total: 3 });
  });

  it('reduces typed FilePart and SourcePart cleanly with O(1) idempotent upsert', () => {
    let st = chatReducer(initialChatState, {
      type: 'file-part',
      messageId: 'm1',
      id: 'f1',
      name: 'report.pdf',
      mediaType: 'application/pdf',
      sizeBytes: 2048,
    });
    st = chatReducer(st, {
      type: 'source-part',
      messageId: 'm1',
      id: 's1',
      sourceType: 'url',
      url: 'https://aikit.studio/docs',
      title: 'AGUL Docs',
    });
    // Upsert updates existing part by id
    st = chatReducer(st, {
      type: 'source-part',
      messageId: 'm1',
      id: 's1',
      sourceType: 'url',
      url: 'https://aikit.studio/docs/v2',
      title: 'AGUL Docs v2',
    });

    expect(st.messages).toHaveLength(1);
    expect(st.messages[0]!.parts).toHaveLength(2);
    expect((st.messages[0]!.parts[0] as FilePart).name).toBe('report.pdf');
    expect((st.messages[0]!.parts[1] as SourcePart).title).toBe('AGUL Docs v2');
  });

  it('parses streaming partial JSON in O(N) with bounded depth & bytes', () => {
    expect(parsePartialJson('{"query":"hel')).toEqual({ query: 'hel' });
    expect(parsePartialJson('{"a":1,"b":[10,20')).toEqual({ a: 1, b: [10, 20] });
    expect(parsePartialJson('{"a":1,"incompl')).toEqual({ a: 1 });
    expect(parsePartialJson('{"a":1,"b":')).toEqual({ a: 1 });
    expect(parsePartialJson('{"query":"autonomous UI","active":tr')).toEqual({ query: 'autonomous UI' });
    expect(parsePartialJson('[1, 2, fa')).toEqual([1, 2]);
    expect(parsePartialJson('{"x": 1e-')).toEqual({});
    expect(parsePartialJson('{"a":"foo\\\\","b":')).toEqual({ a: 'foo\\' });
    expect(parsePartialJson('{"ok":true}')).toEqual({ ok: true });
    // Pathological backslash/quote input must stay strictly O(N) (zero regex backtracking)
    const hostile = '{"a":"' + '\\"'.repeat(10_000) + '","dangling';
    const t0 = performance.now();
    const parsedHostile = parsePartialJson(hostile) as { a?: string } | undefined;
    const elapsed = performance.now() - t0;
    expect(parsedHostile?.a?.length).toBe(10_000);
    expect(elapsed).toBeLessThan(100);
    // Bounded depth & byte cap
    expect(parsePartialJson('{"a":'.repeat(64), { maxDepth: 16 })).toBeUndefined();
    expect(parsePartialJson('{"a":"' + 'x'.repeat(200), { maxBytes: 64 })).toBeUndefined();
  });

  it('filters tool calls via ChatMiddleware, compacts streaming delta logs, and drains queuedMessages', async () => {
    const filter = createFilterToolCallsMiddleware({ disallowedTools: ['dangerous_shell'] });
    const events: ChatAction[] = [
      { type: 'text-delta', messageId: 'm1', partId: 'p1', delta: 'Hel' },
      { type: 'text-delta', messageId: 'm1', partId: 'p1', delta: 'lo!' },
      { type: 'tool-start', messageId: 'm1', toolCallId: 'tc-bad', toolName: 'dangerous_shell' },
      { type: 'tool-input-delta', toolCallId: 'tc-bad', delta: '{"cmd":' },
      { type: 'tool-input-delta', toolCallId: 'tc-bad', delta: '"rm"}' },
      { type: 'tool-output', toolCallId: 'tc-bad', output: 'blocked' },
      { type: 'tool-start', messageId: 'm1', toolCallId: 'tc-ok', toolName: 'read_file' },
      { type: 'tool-output', toolCallId: 'tc-ok', output: 'safe' },
    ];

    const compacted = compactEvents(events);
    expect(compacted.filter((e) => e.type === 'text-delta')).toEqual([
      { type: 'text-delta', messageId: 'm1', partId: 'p1', delta: 'Hello!' },
    ]);
    expect(compacted.filter((e) => e.type === 'tool-input-delta')).toEqual([
      { type: 'tool-input-delta', toolCallId: 'tc-bad', delta: '{"cmd":"rm"}' },
    ]);

    // Test middleware + queuedMessages on ChatClient
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });
    const sentPrompts: string[] = [];
    let callNum = 0;

    const client = createChatClient({
      url: 'https://example.test/chat',
      protocol: 'ag-ui',
      coalesceFrames: false,
      middleware: [filter],
      fetch: async (_url, init) => {
        callNum += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as { messages?: Array<{ content?: string }> };
        sentPrompts.push(body.messages?.at(-1)?.content ?? '');
        const enc = new TextEncoder();
        const myCall = callNum;
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: 'RUN_STARTED', runId: `r${myCall}` })}\n\n`));
            if (myCall === 1) await firstGate;
            controller.enqueue(
              enc.encode(
                `data: ${JSON.stringify({ type: 'TOOL_CALL_START', toolCallId: `bad-${myCall}`, toolCallName: 'dangerous_shell' })}\n\n` +
                  `data: ${JSON.stringify({ type: 'TOOL_CALL_START', toolCallId: `ok-${myCall}`, toolCallName: 'read_file' })}\n\n` +
                  `data: ${JSON.stringify({ type: 'TEXT_MESSAGE_CONTENT', messageId: `a${myCall}`, delta: `reply-${myCall}` })}\n\n` +
                  `data: ${JSON.stringify({ type: 'RUN_FINISHED' })}\n\n`,
              ),
            );
            controller.close();
          },
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      },
    });

    const p1 = client.send('first');
    // Queue two follow-ups while run 1 is still streaming, remove the extra one
    await client.queueMessage?.('second');
    await client.queueMessage?.('drop-me');
    expect(client.getQueuedMessages?.()).toEqual(['second', 'drop-me']);
    client.removeQueuedMessage?.(1);
    expect(client.getQueuedMessages?.()).toEqual(['second']);

    releaseFirst();
    await p1;

    expect(client.getQueuedMessages?.()).toEqual([]);
    expect(sentPrompts).toEqual(['first', 'second']);
    // Blocked tool was dropped by middleware; allowed tool survived
    const allParts = client.getState().messages.flatMap((m) => m.parts);
    expect(allParts.some((p) => p.type === 'tool' && p.toolName === 'dangerous_shell')).toBe(false);
    expect(allParts.some((p) => p.type === 'tool' && p.toolName === 'read_file')).toBe(true);
  });

  it('supports branching, inline edit, regenerate, and < 1 / N > branch switching via @aikitstudio/agul-chat/tree', () => {
    const mk = (id: string, role: 'user' | 'assistant', text: string): ChatMessage => ({
      id,
      role,
      parts: [{ type: 'text', id, text, done: true }],
    });

    let tree = createMessageTree([mk('u1', 'user', 'Hello'), mk('a1', 'assistant', 'Hi v1')]);
    expect(getActivePath(tree).map((m) => m.id)).toEqual(['u1', 'a1']);

    // Regenerate assistant reply -> sibling branch a2 under u1
    tree = editMessageBranch(tree, 'a1', mk('a2', 'assistant', 'Hi v2'));
    expect(getActivePath(tree).map((m) => m.id)).toEqual(['u1', 'a2']);
    expect(getBranchInfo(tree, 'a2')).toEqual({
      nodeId: 'a2',
      index: 1,
      count: 2,
      siblingIds: ['a1', 'a2'],
    });

    // Continue conversation on branch 2
    tree = appendChild(tree, 'a2', mk('u2', 'user', 'Follow-up'));
    expect(getActivePath(tree).map((m) => m.id)).toEqual(['u1', 'a2', 'u2']);

    // Switch back to branch 1 (< 1 / 2 >)
    tree = switchBranch(tree, 'a2', 0);
    expect(getActivePath(tree).map((m) => m.id)).toEqual(['u1', 'a1']);

    // Inline edit root user message u1 -> new root branch u1-edit
    tree = editMessageBranch(tree, 'u1', mk('u1-edit', 'user', 'Edited hello'));
    expect(getActivePath(tree).map((m) => m.id)).toEqual(['u1-edit']);
    expect(getBranchInfo(tree, 'u1-edit')).toEqual({
      nodeId: 'u1-edit',
      index: 1,
      count: 2,
      siblingIds: ['u1', 'u1-edit'],
    });

    // O(N) scaling check: 2,000-message linear tree constructs in single-digit ms
    const big = Array.from({ length: 2000 }, (_, i) => mk(`m${i}`, i % 2 === 0 ? 'user' : 'assistant', `msg ${i}`));
    const t0 = performance.now();
    const bigTree = createMessageTree(big);
    const elapsed = performance.now() - t0;
    expect(getActivePath(bigTree)).toHaveLength(2000);
    expect(elapsed).toBeLessThan(100);

    // Prototype-key safety: IDs like constructor / toString / __proto__ never collide with Object.prototype
    expect(getBranchInfo(tree, 'constructor')).toBeUndefined();
    expect(getBranchInfo(tree, 'toString')).toBeUndefined();
    expect(switchBranch(tree, 'constructor', 0)).toBe(tree);
    expect(() => appendChild(tree, 'constructor', mk('x', 'user', 'bad'))).toThrow();
    const protoTree = createMessageTree([mk('__proto__', 'user', 'safe')]);
    expect(getActivePath(protoTree).map((m) => m.id)).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).parentId).toBeUndefined();
  });
});
