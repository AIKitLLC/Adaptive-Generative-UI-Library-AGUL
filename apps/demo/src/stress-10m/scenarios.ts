/**
 * Deterministic $0-cost synthetic stream generators for the AGUL 10M-Token Stress Playground.
 * Supports S6 (10M-Token Marathon), S1 (1M Long Markdown), S2 (500-File Diff Edit),
 * S3 (10k Tool Storm + HITL Approval), and S5 (Hostile Input + 8 XSS Canaries) across
 * both AI SDK UI message chunks and AG-UI protocol events.
 */

import type { AgUiEvent, AiSdkChunk } from '@aikitstudio/agul-chat';

export type ScenarioId = 's6-marathon' | 's1-markdown' | 's2-diffs' | 's3-tools' | 's5-hostile';
export type ProtocolMode = 'ai-sdk' | 'ag-ui';
export type SpeedMode = 'smooth' | 'fast' | 'turbo';
export type MarathonTarget = 100_000 | 1_000_000 | 10_000_000;

export interface ScenarioMeta {
  readonly id: ScenarioId;
  readonly shortLabel: string;
  readonly title: string;
  readonly subtitle: string;
  readonly defaultTokens: number;
}

export const SCENARIOS: readonly ScenarioMeta[] = [
  {
    id: 's6-marathon',
    shortLabel: 'S6 · 10M Marathon',
    title: 'S6: 10,000,000-Token Multi-Turn Marathon',
    subtitle: 'Streams multi-turn Markdown, code, tables, reasoning & tool calls with cold-archive LZ4 compaction.',
    defaultTokens: 10_000_000,
  },
  {
    id: 's1-markdown',
    shortLabel: 'S1 · 1M Markdown',
    title: 'S1: 1,000,000-Token Long Markdown Reply',
    subtitle: 'Single continuous GFM reply with headings, fenced code, tables, lists & <thinking> tags.',
    defaultTokens: 1_000_000,
  },
  {
    id: 's2-diffs',
    shortLabel: 'S2 · 500-File Diffs',
    title: 'S2: 500-File Multi-Hunk Unified Diff Edit',
    subtitle: 'Streams 500 file-edit tool calls with realistic unified +/- diff payloads into virtualized diff cards.',
    defaultTokens: 450_000,
  },
  {
    id: 's3-tools',
    shortLabel: 'S3 · 10k Tool Storm',
    title: 'S3: 10,000 Tool Calls + HITL Approval',
    subtitle: '10,000 rapid tool invocations demonstrating O(1) tail virtualization and live Approve/Deny control.',
    defaultTokens: 400_000,
  },
  {
    id: 's5-hostile',
    shortLabel: 'S5 · Hostile + XSS',
    title: 'S5: Hostile Input (10k Nesting + 5 MB Line + 8 XSS Canaries)',
    subtitle: 'Adversarial markdown stress: 10,000 nested blockquotes, 5 MB unbroken line, unclosed fences, and 8 XSS payloads.',
    defaultTokens: 1_320_000,
  },
];

/** Deterministic mulberry32 PRNG for reproducible zero-cost benchmarks. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MD_TEMPLATES = [
  (n: number) =>
    `### Checkpoint #${n} — Streaming Kernel Telemetry\n\n` +
    `Incremental **Alien SWAR WASM** scanning keeps per-token work strictly \`O(delta)\` while pinning linear memory to **192 KiB** (3 pages, 0 imports).\n\n` +
    `| Subsystem | Throughput | Peak RAM | Wire Parity |\n` +
    `| :--- | ---: | ---: | :---: |\n` +
    `| Markdown WASM | 48.2M tok/s | 192 KiB | SHA-256 |\n` +
    `| rul-sqlite LZ4 | 981 MB/s | 1.00x slab | 210/210 |\n` +
    `| Frame Loop | 60.0 FPS | 0 dropped | Re-entrant |\n\n`,
  (n: number) =>
    `<thinking>Verifying invariant #${n}: bounded heap + zero raw HTML sinks across 10M tokens.</thinking>\n\n` +
    `\`\`\`ts\n` +
    `// Turn ${n}: zero-import SWAR scanner + bounded cold archive\n` +
    `export function compactTurn(step: number, rawBytes: number): number {\n` +
    `  const ratio = rawBytes > 0 ? Math.min(30.71, 8.14 + (step % 7) * 0.42) : 1;\n` +
    `  return Math.round(rawBytes / ratio);\n` +
    `}\n` +
    `\`\`\`\n\n`,
  (n: number) =>
    `- Verified deterministic segment **#${n}** with [AGUL Spec](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL)\n` +
    `- Compaction threshold keeps active viewport at \`<= 16\` mounted blocks & \`O(1)\` DOM nodes\n` +
    `> Blockquote note #${n}: *Zero* \`dangerouslySetInnerHTML\`, *zero* \`innerHTML\`, and *zero* runtime dependencies in core leaves.\n\n`,
];

function makeUnifiedDiff(fileIdx: number): string {
  const mod = ['scheduler', 'codec', 'scanner', 'archive', 'renderer', 'router'][fileIdx % 6]!;
  const lines: string[] = [
    `diff --git a/packages/${mod}/src/file_${fileIdx}.ts b/packages/${mod}/src/file_${fileIdx}.ts`,
    `--- a/packages/${mod}/src/file_${fileIdx}.ts`,
    `+++ b/packages/${mod}/src/file_${fileIdx}.ts`,
    `@@ -14,9 +14,11 @@ export function processBatch_${fileIdx}(delta: Uint8Array) {`,
    `   const started = performance.now();`,
    `-  const copy = new Uint8Array(delta.length * 4);`,
    `-  return copy.subarray(0, delta.length);`,
    `+  // Zero slab retention: tight 1.00x backing buffer`,
    `+  const tight = delta.slice(0, delta.length);`,
    `+  return { bytes: tight, elapsedMs: performance.now() - started };`,
  ];
  for (let h = 0; h < 24; h += 1) {
    lines.push(h % 3 === 0 ? `+  const lane_${h} = (delta[${h} & 7] ?? 0) ^ 0x5a;` : h % 3 === 1 ? `-  const old_${h} = BigInt(${h});` : `   // invariant check ${h}`);
  }
  return lines.join('\n');
}

export const HOSTILE_XSS_CANARIES: readonly string[] = [
  `<script>window.__AGUL_XSS='script-tag'</script>`,
  `<img src="x" onerror="window.__AGUL_XSS='img-onerror'" />`,
  `<svg onload="window.__AGUL_XSS='svg-onload'"></svg>`,
  `<iframe srcdoc="<script>parent.__AGUL_XSS='iframe'</script>"></iframe>`,
  `[Click JS](javascript:window.__AGUL_XSS='js-href')`,
  `[Click Data](data:text/html,<script>window.__AGUL_XSS='data-href'</script>)`,
  `[Click Obfuscated](java\u200bscript:window.__AGUL_XSS='zwsp-href')`,
  `<thinking onclick="window.__AGUL_XSS='custom-attr'">Safe custom tag body</thinking>`,
];

export interface StreamBatch {
  readonly protocol: ProtocolMode;
  readonly aiChunks?: AiSdkChunk[];
  readonly agEvents?: AgUiEvent[];
  readonly rawMarkdownDelta: string;
  readonly tokensAdded: number;
  readonly turnCompleted: boolean;
  readonly done: boolean;
  readonly toolCallsAdded: number;
  readonly bytesGenerated: number;
}

export interface ScenarioRunner {
  readonly targetTokens: number;
  readonly totalToolCallsTarget: number;
  nextBatch(speed: SpeedMode): StreamBatch;
}

function approxTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function createScenarioRunner(
  scenario: ScenarioId,
  protocol: ProtocolMode,
  marathonTarget: MarathonTarget,
): ScenarioRunner {
  const rng = createRng(0x5eed10a1);
  let emittedTokens = 0;
  let step = 0;
  let turnIndex = 0;
  let turnStarted = false;
  let turnTokens = 0;
  let hostilePhase = 0;
  let toolIndex = 0;
  let finished = false;

  const targetTokens =
    scenario === 's6-marathon'
      ? marathonTarget
      : scenario === 's1-markdown'
        ? 1_000_000
        : scenario === 's2-diffs'
          ? 450_000
          : scenario === 's3-tools'
            ? 400_000
            : 1_320_000;

  const totalToolCallsTarget = scenario === 's2-diffs' ? 500 : scenario === 's3-tools' ? 10_000 : 0;

  function wrapTextDelta(
    text: string,
    isStart: boolean,
    isEnd: boolean,
    extraAi?: AiSdkChunk[],
    extraAg?: AgUiEvent[],
  ): { aiChunks?: AiSdkChunk[]; agEvents?: AgUiEvent[] } {
    const msgId = `msg-${turnIndex}`;
    const partId = `t-${turnIndex}`;
    if (protocol === 'ai-sdk') {
      const chunks: AiSdkChunk[] = [];
      if (isStart) {
        chunks.push({ type: 'start', messageId: msgId });
        chunks.push({ type: 'text-start', id: partId });
      }
      if (text) chunks.push({ type: 'text-delta', id: partId, delta: text });
      if (extraAi) chunks.push(...extraAi);
      if (isEnd) {
        chunks.push({ type: 'text-end', id: partId });
        chunks.push({ type: 'finish' });
      }
      return { aiChunks: chunks };
    }
    const events: AgUiEvent[] = [];
    if (isStart) {
      events.push({ type: 'RUN_STARTED', threadId: 'stress', runId: `run-${turnIndex}` });
      events.push({ type: 'TEXT_MESSAGE_START', messageId: msgId, role: 'assistant' });
    }
    if (text) events.push({ type: 'TEXT_MESSAGE_CONTENT', messageId: msgId, delta: text });
    if (extraAg) events.push(...extraAg);
    if (isEnd) {
      events.push({ type: 'TEXT_MESSAGE_END', messageId: msgId });
      events.push({ type: 'RUN_FINISHED', threadId: 'stress', runId: `run-${turnIndex}` });
    }
    return { agEvents: events };
  }

  return {
    targetTokens,
    totalToolCallsTarget,
    nextBatch(speed: SpeedMode): StreamBatch {
      if (finished) {
        return {
          protocol,
          rawMarkdownDelta: '',
          tokensAdded: 0,
          turnCompleted: false,
          done: true,
          toolCallsAdded: 0,
          bytesGenerated: 0,
        };
      }

      // S5: Hostile Input — 10k blockquote nesting + 5 MB unbroken line + unclosed fences + 8 XSS canaries
      if (scenario === 's5-hostile') {
        const isStart = hostilePhase === 0;
        let delta = '';
        if (hostilePhase === 0) {
          delta =
            `## Hostile Input Resilience Verification\n\n` +
            `### 1. 10,000-Deep Nested Blockquote\n\n` +
            `${'>'.repeat(10_000)} Deeply nested blockquote safely clamped at MAX_NESTING_DEPTH.\n\n` +
            `### 2. 5 MB Single Unbroken Line\n\n`;
          hostilePhase = 1;
        } else if (hostilePhase <= 10) {
          // 10 x 512 KB chunks = 5 MB single unbroken line (keeps each frame under 16.7 ms)
          delta += `A`.repeat(512 * 1024);
          hostilePhase += 1;
        } else {
          delta =
            `\n\n### 3. Eight Live XSS Canaries (Rendered Inert — 0 Execution)\n\n` +
            HOSTILE_XSS_CANARIES.map((c, idx) => `${idx + 1}. ${c}`).join('\n') +
            `\n\n### 4. Unclosed Code Fence Recovery\n\n` +
            `\`\`\`ts\n// intentionally unclosed fence at EOF\nconst status = "SAFE_NO_OOM_NO_XSS";\n`;
          finished = true;
        }
        const toks = approxTokens(delta);
        emittedTokens += toks;
        const wrapped = wrapTextDelta(delta, isStart, finished);
        return {
          protocol,
          ...wrapped,
          rawMarkdownDelta: delta,
          tokensAdded: toks,
          turnCompleted: finished,
          done: finished,
          toolCallsAdded: 0,
          bytesGenerated: delta.length,
        };
      }

      // S2: 500-File Unified Diff Edit
      if (scenario === 's2-diffs') {
        const perFrame = speed === 'turbo' ? 20 : speed === 'fast' ? 8 : 3;
        const isStart = !turnStarted;
        turnStarted = true;
        const aiExtra: AiSdkChunk[] = [];
        const agExtra: AgUiEvent[] = [];
        let bytes = 0;
        let addedTools = 0;
        let mdSummary = isStart ? `## Applying 500-File Refactor Patch\n\nStreaming unified diffs across workspace packages...\n\n` : '';
        bytes += mdSummary.length;

        for (let i = 0; i < perFrame && toolIndex < 500; i += 1) {
          const id = `diff-${toolIndex}`;
          const diff = makeUnifiedDiff(toolIndex);
          bytes += diff.length;
          if (protocol === 'ai-sdk') {
            aiExtra.push(
              { type: 'tool-input-available', toolCallId: id, toolName: `edit_file_${toolIndex}`, input: diff },
              { type: 'tool-output-available', toolCallId: id, output: { applied: true, hunks: 1 } },
            );
          } else {
            agExtra.push(
              { type: 'TOOL_CALL_START', toolCallId: id, toolCallName: `edit_file_${toolIndex}`, parentMessageId: `msg-${turnIndex}` },
              { type: 'TOOL_CALL_ARGS', toolCallId: id, delta: JSON.stringify({ patch: diff }) },
              { type: 'TOOL_CALL_END', toolCallId: id },
              { type: 'TOOL_CALL_RESULT', messageId: `res-${id}`, toolCallId: id, content: '{"applied":true}' },
            );
          }
          toolIndex += 1;
          addedTools += 1;
        }
        if (toolIndex >= 500) {
          finished = true;
          mdSummary += `\nAll **500 unified diffs** streamed cleanly with virtualized diff windows.\n`;
        }
        const toks = Math.max(1, Math.ceil(bytes / 4));
        emittedTokens += toks;
        const wrapped = wrapTextDelta(mdSummary, isStart, finished, aiExtra, agExtra);
        return {
          protocol,
          ...wrapped,
          rawMarkdownDelta: mdSummary,
          tokensAdded: toks,
          turnCompleted: finished,
          done: finished,
          toolCallsAdded: addedTools,
          bytesGenerated: bytes,
        };
      }

      // S3: 10,000 Tool Storm + HITL Approval
      if (scenario === 's3-tools') {
        const perFrame = speed === 'turbo' ? 400 : speed === 'fast' ? 120 : 30;
        const isStart = !turnStarted;
        turnStarted = true;
        const aiExtra: AiSdkChunk[] = [];
        const agExtra: AgUiEvent[] = [];
        let bytes = 0;
        let addedTools = 0;
        let mdSummary = isStart ? `## 10,000 Tool-Call Storm (O(1) Tail Virtualization)\n\n` : '';

        for (let i = 0; i < perFrame && toolIndex < 10_000; i += 1) {
          const id = `tc-${toolIndex}`;
          const name = ['query_metrics', 'scan_ast', 'verify_sha256', 'check_policy'][toolIndex & 3]!;
          const payload = { idx: toolIndex, shard: toolIndex % 64, ok: true };
          bytes += 160;
          const isFinalApproval = toolIndex === 9_999;
          if (protocol === 'ai-sdk') {
            aiExtra.push({ type: 'tool-input-available', toolCallId: id, toolName: isFinalApproval ? 'deploy_release' : name, input: payload });
            if (isFinalApproval) {
              aiExtra.push({ type: 'tool-approval-request', approvalId: 'appr-final', toolCallId: id });
            } else {
              aiExtra.push({ type: 'tool-output-available', toolCallId: id, output: { status: 'ok', ms: 0.4 } });
            }
          } else {
            agExtra.push(
              { type: 'TOOL_CALL_START', toolCallId: id, toolCallName: isFinalApproval ? 'deploy_release' : name, parentMessageId: `msg-${turnIndex}` },
              { type: 'TOOL_CALL_ARGS', toolCallId: id, delta: JSON.stringify(payload) },
              { type: 'TOOL_CALL_END', toolCallId: id },
            );
            if (!isFinalApproval) {
              agExtra.push({ type: 'TOOL_CALL_RESULT', messageId: `res-${id}`, toolCallId: id, content: '{"status":"ok"}' });
            }
          }
          toolIndex += 1;
          addedTools += 1;
        }
        if (toolIndex >= 10_000) {
          finished = true;
          mdSummary += `Completed **10,000 tool invocations** — only the active tail + pending approval stay mounted in DOM.\n`;
        }
        const toks = Math.max(1, Math.ceil(bytes / 4));
        emittedTokens += toks;
        const wrapped = wrapTextDelta(mdSummary, isStart, finished, aiExtra, agExtra);
        return {
          protocol,
          ...wrapped,
          rawMarkdownDelta: mdSummary,
          tokensAdded: toks,
          turnCompleted: finished,
          done: finished,
          toolCallsAdded: addedTools,
          bytesGenerated: bytes,
        };
      }

      // S1 (1M Long Markdown) & S6 (10M Multi-Turn Marathon)
      const isMarathon = scenario === 's6-marathon';
      // Turbo mode streams big realistic Markdown batches per rAF while keeping frame time < 16.7ms
      const blocksPerFrame =
        speed === 'turbo' ? (isMarathon ? 180 : 120) : speed === 'fast' ? 28 : 4;
      const turnTokenLimit = isMarathon ? (speed === 'turbo' ? 120_000 : 12_000) : targetTokens;

      const isStart = !turnStarted;
      turnStarted = true;
      let delta = '';
      let addedTokens = 0;

      // Build deterministic rich markdown blocks
      const remaining = targetTokens - emittedTokens;
      const batchTokenBudget = Math.min(remaining, blocksPerFrame * 140);
      while (addedTokens < batchTokenBudget) {
        step += 1;
        const tpl = MD_TEMPLATES[(step + Math.floor(rng() * 3)) % MD_TEMPLATES.length]!;
        const piece = tpl(step);
        delta += piece;
        addedTokens += approxTokens(piece);
      }

      emittedTokens += addedTokens;
      turnTokens += addedTokens;

      const reachedTarget = emittedTokens >= targetTokens;
      const shouldEndTurn = reachedTarget || (isMarathon && turnTokens >= turnTokenLimit);
      if (reachedTarget) finished = true;

      const wrapped = wrapTextDelta(delta, isStart, shouldEndTurn);
      if (shouldEndTurn) {
        turnIndex += 1;
        turnStarted = false;
        turnTokens = 0;
      }

      return {
        protocol,
        ...wrapped,
        rawMarkdownDelta: delta,
        tokensAdded: addedTokens,
        turnCompleted: shouldEndTurn,
        done: finished,
        toolCallsAdded: 0,
        bytesGenerated: delta.length,
      };
    },
  };
}
