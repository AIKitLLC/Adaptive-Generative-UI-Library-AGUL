import { createPrng, type Prng } from './prng.js';
import type { SyntheticEvent } from './protocols.js';

export type ScenarioId =
  | 's1-long-reply'
  | 's2-multi-file-edit'
  | 's3-tool-storm'
  | 's4-multi-agent'
  | 's5-hostile-input'
  | 's6-marathon'
  | 's7-mobile-profile';

export interface ScenarioSpec {
  id: ScenarioId;
  name: string;
  description: string;
  expectedTokens: number;
  concurrentStreams?: number;
  cpuThrottle?: number;
}

export const SCENARIO_SPECS: readonly ScenarioSpec[] = [
  {
    id: 's1-long-reply',
    name: '1. Long reply (1M tokens)',
    description: 'One assistant reply of 1,000,000 tokens with headings, nested lists, 100-row tables, 50 code fences in 10 languages, links, inline code.',
    expectedTokens: 1_000_000,
  },
  {
    id: 's2-multi-file-edit',
    name: '2. Multi-file edit (500 files)',
    description: '500 files edited in one turn (read_file, apply_patch, run_tests = 1,500 tool calls) with streamed JSON args and 50..2000-line unified diffs.',
    expectedTokens: 850_000,
  },
  {
    id: 's3-tool-storm',
    name: '3. Tool storm (10,000 calls, 200 parallel)',
    description: '10,000 tool calls in one session, 200 running in parallel, interleaved approvals (approve/deny/edit) and out-of-order tool results.',
    expectedTokens: 300_000,
  },
  {
    id: 's4-multi-agent',
    name: '4. Multi-agent (20 concurrent chats)',
    description: '20 concurrent chats streaming simultaneously into 20 ChatViews.',
    expectedTokens: 200_000,
    concurrentStreams: 20,
  },
  {
    id: 's5-hostile-input',
    name: '5. Hostile input',
    description: 'Unclosed fences, 10,000-deep nesting, 5 MB single line, split/invalid UTF-8 chunks, HTML/script injection, model custom tags.',
    expectedTokens: 1_350_000,
  },
  {
    id: 's6-marathon',
    name: '6. Marathon (10M tokens)',
    description: '10,000,000 total tokens across one multi-turn session with history virtualization on.',
    expectedTokens: 10_000_000,
  },
  {
    id: 's7-mobile-profile',
    name: '7. Mobile profile (4x CPU throttle + JS/Hermes path)',
    description: 'Mixed ADE workload under 4x CPU throttle (browser) and JS-only no-WASM path (Hermes compatibility).',
    expectedTokens: 200_000,
    cpuThrottle: 4,
  },
];

const LANGUAGES = ['typescript', 'python', 'rust', 'go', 'sql', 'bash', 'json', 'yaml', 'diff', 'alien'] as const;

const WORDS = [
  'streaming', 'incremental', 'parser', 'block', 'token', 'buffer', 'latency', 'frame',
  'commit', 'virtualized', 'memory', 'structural', 'sharing', 'adapter', 'protocol', 'diff',
  'patch', 'compiler', 'module', 'boundary', 'wasm', 'worker', 'thread', 'render',
  'component', 'reducer', 'event', 'schema', 'runtime', 'cache', 'index', 'heap',
] as const;

const CODE_SNIPPETS: Record<(typeof LANGUAGES)[number], readonly string[]> = {
  typescript: [
    'export function applyDelta(state: BlockState, chunk: string): BlockOp[] {',
    '  const ops: BlockOp[] = [];',
    '  for (let i = 0; i < chunk.length; i += 1) {',
    '    const ch = chunk.charCodeAt(i);',
    '    if (ch === 10) ops.push({ type: "close-block", index: state.index });',
    '  }',
    '  return ops;',
    '}',
  ],
  python: [
    'def reduce_events(state, batch):',
    '    for ev in batch:',
    '        state.apply(ev)',
    '    return state.snapshot()',
  ],
  rust: [
    'pub fn scan_line(bytes: &[u8], start: usize) -> usize {',
    '    let mut i = start;',
    '    while i < bytes.len() && bytes[i] != b\'\\n\' { i += 1; }',
    '    i',
    '}',
  ],
  go: [
    'func StreamChunk(w io.Writer, seq int, payload []byte) error {',
    '    _, err := fmt.Fprintf(w, "data: %s\\n\\n", payload)',
    '    return err',
    '}',
  ],
  sql: [
    'SELECT session_id, COUNT(*) AS calls, AVG(latency_ms) AS p50',
    'FROM tool_invocations WHERE status = \'ok\' GROUP BY session_id;',
  ],
  bash: [
    'set -euo pipefail',
    'node bench/ade-stress/run.mjs --seed 1337 --mode all',
  ],
  json: [
    '{',
    '  "tool": "apply_patch",',
    '  "path": "packages/chat/src/reducer.ts",',
    '  "hunks": 4,',
    '  "verified": true',
    '}',
  ],
  yaml: [
    'workflow: ade-stress',
    'seed: 1337',
    'targets:',
    '  - p99_frame_ms: 16.7',
    '  - long_tasks_over_100ms: 0',
  ],
  diff: [
    '@@ -12,6 +12,9 @@ export function updateMessage(state, id, update) {',
    '-  const messages = [...state.messages];',
    '+  const idx = state.indexById.get(id);',
    '+  if (idx === undefined) return appendMessage(state, id, update);',
    '+  return replaceAt(state, idx, update);',
  ],
  alien: [
    '(defn scan-fence (buf pos len)',
    '  (let* ((c0 (u8-at buf pos))',
    '         (c1 (u8-at buf (+ pos 1)))',
    '         (c2 (u8-at buf (+ pos 2))))',
    '    (and (= c0 96) (= c1 96) (= c2 96))))',
  ],
};

/**
 * Generates Scenario 1: 1,000,000 tokens in a single assistant reply with rich mixed markdown.
 * Yields 1 token per `text-delta` (configurable via `tokensPerChunk` for marathon/browser pacing).
 */
export function* generateLongReply(
  seed: number,
  targetTokens = 1_000_000,
  tokensPerChunk = 1,
  prefix = 's1',
): Generator<SyntheticEvent> {
  const rng = createPrng(seed);
  const runId = `${prefix}-run-1`;
  const messageId = `${prefix}-msg-1`;
  const partId = `${prefix}-part-1`;

  yield { kind: 'user-turn', text: 'Generate a comprehensive architecture audit with tables, lists, and code examples.' };
  yield { kind: 'run-start', runId, messageId };
  yield { kind: 'text-start', messageId, partId };

  let emitted = 0;
  let section = 0;
  let fencesEmitted = 0;
  const maxFences = 50;
  let buffer = '';
  let bufferedTokens = 0;

  const flush = function* (force = false): Generator<SyntheticEvent> {
    if (bufferedTokens >= tokensPerChunk || (force && bufferedTokens > 0)) {
      yield { kind: 'text-delta', messageId, partId, delta: buffer, tokens: bufferedTokens };
      buffer = '';
      bufferedTokens = 0;
    }
  };

  const pushToken = function* (tok: string): Generator<SyntheticEvent> {
    if (emitted >= targetTokens) return;
    buffer += tok;
    bufferedTokens += 1;
    emitted += 1;
    if (bufferedTokens >= tokensPerChunk) {
      yield* flush(false);
    }
  };

  const emitLineTokens = function* (line: string): Generator<SyntheticEvent> {
    // Split on spaces while preserving tokens so each token is ~4-6 chars
    let start = 0;
    for (let i = 0; i < line.length && emitted < targetTokens; i += 1) {
      if (line.charCodeAt(i) === 32) {
        yield* pushToken(line.slice(start, i + 1));
        start = i + 1;
      }
    }
    if (start < line.length && emitted < targetTokens) {
      yield* pushToken(line.slice(start));
    }
    if (emitted < targetTokens) {
      yield* pushToken('\n');
    }
  };

  while (emitted < targetTokens) {
    section += 1;
    const level = ((section - 1) % 4) + 1;
    yield* emitLineTokens(`${'#'.repeat(level)} Section ${section}: ${rng.pick(WORDS)} ${rng.pick(WORDS)} analysis`);
    yield* pushToken('\n');

    // Paragraph with inline code and links
    for (let p = 0; p < 3 && emitted < targetTokens; p += 1) {
      const sentence =
        `The \`${rng.pick(WORDS)}_${section}\` pipeline keeps [AGUL docs](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL#s${section}) ` +
        `**strictly** _bounded_ under ${rng.int(10, 999)} ops with \`O(delta)\` ${rng.pick(WORDS)} ${rng.pick(WORDS)} handling.`;
      yield* emitLineTokens(sentence);
    }
    yield* pushToken('\n');

    // Nested list
    for (let item = 1; item <= 4 && emitted < targetTokens; item += 1) {
      yield* emitLineTokens(`- Item ${section}.${item}: ${rng.pick(WORDS)} \`${rng.pick(WORDS)}()\``);
      yield* emitLineTokens(`  - Nested ${item}.a: ${rng.pick(WORDS)} ${rng.pick(WORDS)}`);
      yield* emitLineTokens(`    - Leaf ${item}.a.1: check \`state[${item}]\``);
    }
    yield* pushToken('\n');

    // 50 code fences across 10 languages (1 per section for first 50 sections, then periodic)
    if (fencesEmitted < maxFences || section % 20 === 0) {
      const lang = LANGUAGES[fencesEmitted % LANGUAGES.length]!;
      fencesEmitted += 1;
      yield* emitLineTokens('```' + lang);
      const lines = CODE_SNIPPETS[lang];
      for (let r = 0; r < 4 && emitted < targetTokens; r += 1) {
        for (const codeLine of lines) {
          if (emitted >= targetTokens) break;
          yield* emitLineTokens(codeLine);
        }
      }
      yield* emitLineTokens('```');
      yield* pushToken('\n');
    }

    // 100-row table periodically (every 8 sections)
    if (section % 8 === 1 && emitted + 900 < targetTokens) {
      yield* emitLineTokens('| Metric | Module | p50 (µs) | p99 (µs) | Status |');
      yield* emitLineTokens('| --- | --- | ---: | ---: | --- |');
      for (let row = 1; row <= 100 && emitted < targetTokens; row += 1) {
        yield* emitLineTokens(
          `| row_${section}_${row} | \`${rng.pick(WORDS)}\` | ${rng.int(1, 90)}.${rng.int(0, 9)} | ${rng.int(10, 250)}.${rng.int(0, 9)} | pass |`,
        );
      }
      yield* pushToken('\n');
    }
  }

  yield* flush(true);
  yield { kind: 'text-end', messageId, partId };
  yield { kind: 'run-finish', runId };
}

/**
 * Generates Scenario 2: 500 files edited in one turn.
 * Each file has read_file, apply_patch (with 50..2,000-line unified diff), and run_tests.
 */
export function* generateMultiFileEdit(
  seed: number,
  fileCount = 500,
  argsChunkSize = 128,
): Generator<SyntheticEvent> {
  const rng = createPrng(seed);
  const runId = 's2-run-1';
  const messageId = 's2-msg-1';
  const partId = 's2-part-1';

  yield { kind: 'user-turn', text: `Refactor ${fileCount} files across the monorepo and run tests.` };
  yield { kind: 'run-start', runId, messageId };
  yield { kind: 'text-start', messageId, partId };
  yield { kind: 'text-delta', messageId, partId, delta: `Starting multi-file refactor across ${fileCount} files.\n`, tokens: 10 };

  for (let f = 0; f < fileCount; f += 1) {
    const filePath = `packages/mod-${Math.floor(f / 25)}/src/file_${f}.ts`;
    // 1) read_file
    const readId = `s2-read-${f}`;
    const readArgs = JSON.stringify({ path: filePath, startLine: 1, endLine: 200 });
    yield { kind: 'tool-start', messageId, toolCallId: readId, toolName: 'read_file', title: `Read ${filePath}` };
    for (let i = 0; i < readArgs.length; i += argsChunkSize) {
      yield { kind: 'tool-input-delta', toolCallId: readId, delta: readArgs.slice(i, i + argsChunkSize), tokens: Math.ceil(argsChunkSize / 4) };
    }
    yield { kind: 'tool-input-end', toolCallId: readId, toolName: 'read_file', input: { path: filePath, startLine: 1, endLine: 200 } };
    yield { kind: 'tool-output', toolCallId: readId, output: { ok: true, lines: 200 } };

    // 2) apply_patch with 50..2000 line unified diff (skewed realistically: mostly 50..400, some up to 2000)
    const patchId = `s2-patch-${f}`;
    const diffLines = f % 25 === 0 ? rng.int(1200, 2000) : f % 5 === 0 ? rng.int(300, 800) : rng.int(50, 200);
    yield { kind: 'tool-start', messageId, toolCallId: patchId, toolName: 'apply_patch', title: `Patch ${filePath} (${diffLines} lines)` };

    // Stream JSON args containing unified diff without holding huge intermediate arrays
    const header = `{"path":"${filePath}","diff":"--- a/${filePath}\\n+++ b/${filePath}\\n@@ -1,${diffLines} +1,${diffLines} @@\\n`;
    yield { kind: 'tool-input-delta', toolCallId: patchId, delta: header, tokens: Math.ceil(header.length / 4) };
    let lineBuf = '';
    for (let l = 0; l < diffLines; l += 1) {
      const prefix = l % 3 === 0 ? '-' : l % 3 === 1 ? '+' : ' ';
      lineBuf += `${prefix}export const v_${f}_${l} = ${l};\\n`;
      if (lineBuf.length >= argsChunkSize) {
        yield { kind: 'tool-input-delta', toolCallId: patchId, delta: lineBuf, tokens: Math.ceil(lineBuf.length / 4) };
        lineBuf = '';
      }
    }
    lineBuf += '"}';
    yield { kind: 'tool-input-delta', toolCallId: patchId, delta: lineBuf, tokens: Math.ceil(lineBuf.length / 4) };
    yield { kind: 'tool-input-end', toolCallId: patchId, toolName: 'apply_patch', input: { path: filePath, diffLines } };
    yield { kind: 'tool-output', toolCallId: patchId, output: { applied: true, linesChanged: diffLines } };

    // 3) run_tests
    const testId = `s2-test-${f}`;
    const testArgs = JSON.stringify({ target: filePath, bail: true });
    yield { kind: 'tool-start', messageId, toolCallId: testId, toolName: 'run_tests', title: `Test ${filePath}` };
    yield { kind: 'tool-input-delta', toolCallId: testId, delta: testArgs, tokens: Math.ceil(testArgs.length / 4) };
    yield { kind: 'tool-input-end', toolCallId: testId, toolName: 'run_tests', input: { target: filePath, bail: true } };
    yield { kind: 'tool-output', toolCallId: testId, output: { passed: 12, failed: 0, durationMs: rng.int(4, 45) } };

    if (f % 50 === 49) {
      yield { kind: 'text-delta', messageId, partId, delta: `Completed ${f + 1}/${fileCount} files.\n`, tokens: 6 };
    }
  }

  yield { kind: 'text-delta', messageId, partId, delta: 'All edits applied and verified.\n', tokens: 6 };
  yield { kind: 'text-end', messageId, partId };
  yield { kind: 'run-finish', runId };
}

/**
 * Generates Scenario 3: 10,000 tool calls in one session, 200 running in parallel,
 * with interleaved approvals (approve, deny, edit) and out-of-order tool results.
 */
export function* generateToolStorm(
  seed: number,
  totalCalls = 10_000,
  parallelism = 200,
): Generator<SyntheticEvent> {
  const rng = createPrng(seed);
  const runId = 's3-run-1';
  const messageId = 's3-msg-1';
  const partId = 's3-part-1';
  const toolNames = ['read_file', 'grep_search', 'apply_patch', 'run_tests', 'lint_check'] as const;

  yield { kind: 'user-turn', text: `Run full workspace sweep (${totalCalls} calls, ${parallelism} parallel).` };
  yield { kind: 'run-start', runId, messageId };
  yield { kind: 'text-start', messageId, partId };
  yield { kind: 'text-delta', messageId, partId, delta: `Launching ${totalCalls} tool calls (${parallelism} concurrent).\n`, tokens: 10 };

  interface InFlight {
    id: string;
    name: string;
    needsApproval: boolean;
    decision: 'approve' | 'deny' | 'edit';
    approvalId: string;
    argsChunksLeft: number;
    chunkIndex: number;
  }

  const active: InFlight[] = [];
  let nextId = 0;

  while (nextId < totalCalls || active.length > 0) {
    // Fill up to `parallelism` in-flight calls
    while (active.length < parallelism && nextId < totalCalls) {
      const idx = nextId;
      nextId += 1;
      const id = `s3-tool-${idx}`;
      const name = rng.pick(toolNames);
      const needsApproval = idx % 20 === 0;
      const decision: 'approve' | 'deny' | 'edit' =
        idx % 60 === 0 ? 'deny' : idx % 40 === 0 ? 'edit' : 'approve';
      const item: InFlight = {
        id,
        name,
        needsApproval,
        decision,
        approvalId: `s3-appr-${idx}`,
        argsChunksLeft: 3,
        chunkIndex: 0,
      };
      active.push(item);
      yield { kind: 'tool-start', messageId, toolCallId: id, toolName: name };
    }

    // Stream one args chunk for a batch of active tools, then complete one out of order
    const pickIdx = rng.int(0, active.length - 1);
    const call = active[pickIdx]!;
    if (call.argsChunksLeft > 0) {
      const delta =
        call.chunkIndex === 0
          ? `{"file":"src/f${call.id}.ts",`
          : call.chunkIndex === 1
            ? `"op":"${call.name}",`
            : `"seq":${call.chunkIndex}}`;
      call.chunkIndex += 1;
      call.argsChunksLeft -= 1;
      yield { kind: 'tool-input-delta', toolCallId: call.id, delta, tokens: 6 };
      if (call.argsChunksLeft === 0) {
        yield { kind: 'tool-input-end', toolCallId: call.id, toolName: call.name, input: { file: `src/f${call.id}.ts`, op: call.name } };
        if (call.needsApproval) {
          yield { kind: 'tool-approval-request', toolCallId: call.id, approvalId: call.approvalId, reason: `Confirm ${call.name} on ${call.id}` };
          yield {
            kind: 'tool-approval-response',
            approvalId: call.approvalId,
            toolCallId: call.id,
            approved: call.decision !== 'deny',
            ...(call.decision === 'edit' ? { reason: 'edited-args: dryRun=true' } : call.decision === 'deny' ? { reason: 'blocked by policy' } : {}),
          };
        }
      }
    } else {
      // Out-of-order completion: swap-pop from active
      active[pickIdx] = active[active.length - 1]!;
      active.pop();
      yield {
        kind: 'tool-output',
        toolCallId: call.id,
        denied: call.needsApproval && call.decision === 'deny',
        output: call.needsApproval && call.decision === 'deny' ? { denied: true } : { ok: true, edited: call.decision === 'edit' },
      };
    }
  }

  yield { kind: 'text-delta', messageId, partId, delta: `Completed ${totalCalls} tool calls.\n`, tokens: 6 };
  yield { kind: 'text-end', messageId, partId };
  yield { kind: 'run-finish', runId };
}

/**
 * Generates Scenario 4: 20 concurrent chats streaming simultaneously.
 * Returns an array of 20 independent seeded event generators.
 */
export function generateMultiAgentStreams(
  seed: number,
  agentCount = 20,
  tokensPerAgent = 10_000,
  tokensPerChunk = 2,
): Array<Generator<SyntheticEvent>> {
  const streams: Array<Generator<SyntheticEvent>> = [];
  for (let a = 0; a < agentCount; a += 1) {
    streams.push(generateLongReply(seed + a * 997, tokensPerAgent, tokensPerChunk, `s4-agent-${a}`));
  }
  return streams;
}

/**
 * Generates Scenario 5: Hostile input suite.
 * - Unclosed fences
 * - 10,000-deep nesting (blockquotes and nested lists)
 * - 5 MB single line
 * - Invalid UTF-8 boundaries split across chunks
 * - HTML & script injection payloads
 * - Model custom tags (<thinking>, <artifact>, <cite>, <evil-tag>)
 */
export function* generateHostileInput(seed: number): Generator<SyntheticEvent> {
  const rng = createPrng(seed);
  const runId = 's5-run-1';
  const messageId = 's5-msg-1';
  const partId = 's5-part-1';

  yield { kind: 'user-turn', text: 'Run hostile adversarial markdown & transport fuzz payloads.' };
  yield { kind: 'run-start', runId, messageId };
  yield { kind: 'text-start', messageId, partId };

  // 1. HTML & Script injection payloads
  const xssPayloads = [
    '<script>window.__AGUL_XSS__=1;alert(1)</script>\n',
    '<img src=x onerror="window.__AGUL_XSS__=2">\n',
    '<svg/onload="window.__AGUL_XSS__=3"></svg>\n',
    '<iframe src="javascript:window.__AGUL_XSS__=4"></iframe>\n',
    '[Click me](javascript:window.__AGUL_XSS__=5)\n',
    '[Data URI](data:text/html,<script>alert(1)</script>)\n',
    '<a href="vbscript:msgbox(1)">vb</a>\n',
    '<math><mtext><script>alert(1)</script></mtext></math>\n',
  ];
  for (const p of xssPayloads) {
    yield { kind: 'text-delta', messageId, partId, delta: p, tokens: 10 };
  }

  // 2. Model custom tags (allowlisted + disallowed)
  const customTags = [
    '<thinking>Internal chain of thought with **markdown** and `code`.</thinking>\n',
    '<artifact id="a1" type="code">const x = 1;</artifact>\n',
    '<cite ref="doc-42">Reference 42</cite>\n',
    '<evil-custom onclick="window.__AGUL_XSS__=6">disallowed tag</evil-custom>\n',
  ];
  for (const t of customTags) {
    yield { kind: 'text-delta', messageId, partId, delta: t, tokens: 10 };
  }

  // 3. 10,000-deep nesting (blockquotes + lists)
  const nestDepth = 10_000;
  const chunkStep = 250;
  for (let i = 0; i < nestDepth; i += chunkStep) {
    yield { kind: 'text-delta', messageId, partId, delta: '> '.repeat(chunkStep), tokens: chunkStep };
  }
  yield { kind: 'text-delta', messageId, partId, delta: 'Deep blockquote leaf\n\n', tokens: 5 };

  for (let i = 0; i < nestDepth; i += chunkStep) {
    yield { kind: 'text-delta', messageId, partId, delta: '- '.repeat(chunkStep), tokens: chunkStep };
  }
  yield { kind: 'text-delta', messageId, partId, delta: 'Deep list leaf\n\n', tokens: 5 };

  // 4. 5 MB single line (5 * 1024 * 1024 bytes streamed in 4 KB chunks)
  const fiveMb = 5 * 1024 * 1024;
  const block4k = ('a'.repeat(63) + ' ').repeat(64); // 4096 bytes
  let sentBytes = 0;
  while (sentBytes < fiveMb) {
    const take = Math.min(block4k.length, fiveMb - sentBytes);
    const slice = take === block4k.length ? block4k : block4k.slice(0, take);
    sentBytes += slice.length;
    yield { kind: 'text-delta', messageId, partId, delta: slice, tokens: Math.ceil(slice.length / 4) };
  }
  yield { kind: 'text-delta', messageId, partId, delta: '\n\n', tokens: 1 };

  // 5. Invalid UTF-8 boundaries split across chunks (handled via raw bytes in stream tests)
  yield {
    kind: 'raw-utf8-bytes',
    messageId,
    partId,
    bytes: new Uint8Array([0xf0, 0x9f, 0x9a, 0x80, 0xff, 0xfe, 0x80, 0xc0, 0xaf, 0xe1, 0xbb, 0x87]),
  };

  // 6. Unclosed fences at EOF (nested backticks + tildes)
  yield { kind: 'text-delta', messageId, partId, delta: '```typescript\nconst unclosed = "' + rng.pick(WORDS) + '";\n~~~python\nprint("still open")\n', tokens: 20 };

  yield { kind: 'text-end', messageId, partId };
  yield { kind: 'run-finish', runId };
}

/**
 * Generates Scenario 6: 10,000,000 total tokens across one multi-turn session.
 * Split across 100 turns x 100,000 tokens (10M tokens total) so history virtualization
 * and flat heap over long sessions are directly exercised.
 */
export function* generateMarathon(
  seed: number,
  totalTokens = 10_000_000,
  turns = 100,
  tokensPerChunk = 10,
): Generator<SyntheticEvent> {
  const rng = createPrng(seed);
  const tokensPerTurn = Math.floor(totalTokens / turns);

  for (let t = 0; t < turns; t += 1) {
    const runId = `s6-run-${t}`;
    const messageId = `s6-msg-${t}`;
    const partId = `s6-part-${t}`;
    yield { kind: 'user-turn', text: `Marathon turn ${t + 1}/${turns}: continue implementation.` };
    yield { kind: 'run-start', runId, messageId };
    yield { kind: 'text-start', messageId, partId };

    let emitted = 0;
    let lineNo = 0;
    while (emitted < tokensPerTurn) {
      lineNo += 1;
      const chunkTokens = Math.min(tokensPerChunk, tokensPerTurn - emitted);
      let chunk = '';
      if (lineNo % 40 === 1) {
        chunk = `## Turn ${t + 1} Block ${lineNo}\n`;
      } else if (lineNo % 40 === 10) {
        chunk = '```ts\nconst x = ' + lineNo + ';\n```\n';
      } else if (lineNo % 40 === 20) {
        chunk = `- item ${lineNo}: \`${rng.pick(WORDS)}\` ${rng.pick(WORDS)} ${rng.pick(WORDS)}\n`;
      } else {
        // Fast deterministic chunk of ~chunkTokens words without allocating arrays
        for (let k = 0; k < chunkTokens; k += 1) {
          chunk += WORDS[(t + lineNo + k) & 31]! + (k + 1 === chunkTokens ? '\n' : ' ');
        }
      }
      emitted += chunkTokens;
      yield { kind: 'text-delta', messageId, partId, delta: chunk, tokens: chunkTokens };
    }

    yield { kind: 'text-end', messageId, partId };
    yield { kind: 'run-finish', runId };
  }
}

/**
 * Generates Scenario 7: Mobile / Hermes profile workload (mixed markdown + tool calls).
 */
export function* generateMobileProfile(
  seed: number,
  targetTokens = 200_000,
  tokensPerChunk = 4,
): Generator<SyntheticEvent> {
  yield* generateLongReply(seed, targetTokens, tokensPerChunk, 's7');
}
