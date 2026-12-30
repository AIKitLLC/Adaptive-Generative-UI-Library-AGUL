import React from 'react';
import { Card, Collapse, Tag } from 'antd';
import { ToolOutlined } from '@ant-design/icons';
import type { ToolPart } from '@aikitstudio/agul-chat';
import { ApprovalCard } from './ApprovalCard.js';
import { ErrorLine } from './ErrorLine.js';
import { Muted } from './Muted.js';
import { argumentSummary, humanizeToolName, toolStatus } from './tool-label.js';

const LARGE_PAYLOAD_THRESHOLD = 2048;
const DIFF_WINDOW_LINES = 60;
const DIFF_LINE_HEIGHT = 18;

const TOOL_CARD_STYLES = { body: { display: 'flex', flexDirection: 'column' as const, gap: 8 } };
const PRE_STYLE: React.CSSProperties = {
  margin: 0,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  fontSize: 12,
  maxHeight: 240,
  overflow: 'auto',
};
const VIRT_PRE_STYLE: React.CSSProperties = {
  maxHeight: 240,
  overflow: 'auto',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 12,
  lineHeight: `${DIFF_LINE_HEIGHT}px`,
};
const DIFF_ADD_STYLE: React.CSSProperties = { whiteSpace: 'pre', background: 'rgba(46, 160, 67, 0.14)' };
const DIFF_DEL_STYLE: React.CSSProperties = { whiteSpace: 'pre', background: 'rgba(248, 81, 73, 0.14)' };
const DIFF_PLAIN_STYLE: React.CSSProperties = { whiteSpace: 'pre' };
const ARGUMENTS_LABEL = <Muted small>Arguments</Muted>;
const RESULT_LABEL = <Muted small>Result</Muted>;

const json = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

/**
 * Builds a compact newline-start index in a single pass without allocating N line substrings up front.
 * For a 2,000-line unified diff this stores 2,001 integer offsets (~8 KB) instead of 2,000 heap strings,
 * and `VirtualizedPre` slices only the ~60 visible lines in the viewport.
 */
function indexLineStarts(value: string): Int32Array {
  const offsets: number[] = [0];
  let pos = value.indexOf('\n');
  while (pos !== -1) {
    offsets.push(pos + 1);
    pos = value.indexOf('\n', pos + 1);
  }
  offsets.push(value.length + 1);
  return Int32Array.from(offsets);
}

/**
 * Virtualized `<pre>` for large tool arguments/diffs (50..2,000+ lines):
 * indexes newline offsets in a single O(N) pass, quantizes scroll updates to line boundaries
 * (18× fewer React re-renders during smooth scrolling), and slices only the visible window.
 */
const VirtualizedPre = React.memo(function VirtualizedPre({ value, testId }: { value: string; testId: string }) {
  const [startLine, setStartLine] = React.useState(0);
  const lineStarts = React.useMemo(
    () => (value.length > LARGE_PAYLOAD_THRESHOLD ? indexLineStarts(value) : null),
    [value],
  );
  const lineCount = lineStarts ? lineStarts.length - 1 : 0;

  const handleScroll = React.useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const next = Math.max(0, Math.floor(e.currentTarget.scrollTop / DIFF_LINE_HEIGHT) - 10);
    setStartLine((prev) => (prev === next ? prev : next));
  }, []);

  if (!lineStarts || lineCount <= DIFF_WINDOW_LINES) {
    return (
      <pre data-testid={testId} style={PRE_STYLE}>
        {value}
      </pre>
    );
  }

  const totalHeight = lineCount * DIFF_LINE_HEIGHT;
  const clampedStart = Math.min(startLine, Math.max(0, lineCount - 1));
  const endLine = Math.min(lineCount, clampedStart + DIFF_WINDOW_LINES);
  const topPad = clampedStart * DIFF_LINE_HEIGHT;
  const bottomPad = Math.max(0, totalHeight - endLine * DIFF_LINE_HEIGHT);

  const visibleNodes: React.ReactNode[] = [];
  for (let l = clampedStart; l < endLine; l += 1) {
    const s = lineStarts[l]!;
    let e = lineStarts[l + 1]! - 1;
    if (e > s && value.charCodeAt(e - 1) === 13) e -= 1;
    const len = e - s;
    let style = DIFF_PLAIN_STYLE;
    if (len > 0) {
      const c0 = value.charCodeAt(s);
      if (c0 === 43 /* + */ && !(len >= 3 && value.charCodeAt(s + 1) === 43 && value.charCodeAt(s + 2) === 43)) {
        style = DIFF_ADD_STYLE;
      } else if (c0 === 45 /* - */ && !(len >= 3 && value.charCodeAt(s + 1) === 45 && value.charCodeAt(s + 2) === 45)) {
        style = DIFF_DEL_STYLE;
      }
    }
    visibleNodes.push(
      <div key={l} style={style}>
        {len > 0 ? value.slice(s, e) : ' '}
      </div>,
    );
  }

  return (
    <div data-testid={testId} onScroll={handleScroll} style={VIRT_PRE_STYLE}>
      <div style={{ paddingTop: topPad, paddingBottom: bottomPad }}>{visibleNodes}</div>
    </div>
  );
});

/**
 * One tool call of a reply: memoized so completed tool cards never re-render while new tokens stream.
 * Small payloads stay eagerly rendered for screen-reader & test accessibility; large payloads/diffs
 * defer JSON formatting and mount virtualized line windows only when expanded.
 */
export const ToolCallCard = React.memo(function ToolCallCard({
  tool,
  onAnswer,
  compact,
}: {
  tool: ToolPart;
  onAnswer: (approvalId: string, approved: boolean) => void;
  compact?: boolean;
}) {
  const [openKeys, setOpenKeys] = React.useState<string[]>([]);
  const status = toolStatus(tool);
  const summary = React.useMemo(() => argumentSummary(tool.input), [tool.input]);

  const inputIsLarge = compact || tool.inputText.length > LARGE_PAYLOAD_THRESHOLD;
  const inputExpanded = openKeys.includes('input');
  const outputExpanded = openKeys.includes('output');

  const hasInput = tool.input !== undefined || tool.inputText.length > 0;
  const hasOutput = (tool.state === 'output-available' || tool.state === 'output-denied') && tool.output !== undefined;

  const argsText = React.useMemo(() => {
    if (!hasInput) return '';
    if (inputIsLarge && !inputExpanded) return '';
    return tool.input !== undefined ? json(tool.input) : tool.inputText;
  }, [hasInput, inputIsLarge, inputExpanded, tool.input, tool.inputText]);

  const outputText = React.useMemo(() => {
    if (!hasOutput) return '';
    if (compact && !outputExpanded) return '';
    return json(tool.output);
  }, [hasOutput, compact, outputExpanded, tool.output]);

  const details = React.useMemo(
    () => [
      ...(hasInput
        ? [
            {
              key: 'input',
              label: ARGUMENTS_LABEL,
              forceRender: !inputIsLarge,
              children: argsText ? <VirtualizedPre value={argsText} testId="agul-chat-tool-input" /> : null,
            },
          ]
        : []),
      ...(hasOutput
        ? [
            {
              key: 'output',
              label: RESULT_LABEL,
              forceRender: !compact,
              children: outputText ? <VirtualizedPre value={outputText} testId="agul-chat-tool-output" /> : null,
            },
          ]
        : []),
    ],
    [hasInput, hasOutput, inputIsLarge, compact, argsText, outputText],
  );

  const handleAnswer = React.useCallback(
    (approved: boolean) => {
      if (tool.approval) onAnswer(tool.approval.id, approved);
    },
    [onAnswer, tool.approval],
  );

  const handleCollapseChange = React.useCallback((keys: string | string[]) => {
    setOpenKeys(Array.isArray(keys) ? keys.map(String) : [String(keys)]);
  }, []);

  const quietEnd = tool.endReason === 'expired' || tool.endReason === 'stopped';
  return (
    <Card
      size="small"
      data-testid="agul-chat-tool"
      data-state={tool.state}
      title={
        <span title={tool.toolName} data-tool-name={tool.toolName}>
          <ToolOutlined /> {tool.title ?? humanizeToolName(tool.toolName)}
        </span>
      }
      extra={<Tag color={status.color}>{status.text}</Tag>}
      styles={TOOL_CARD_STYLES}
    >
      {summary && <Muted small testId="agul-chat-tool-summary">{summary}</Muted>}
      {details.length > 0 && (
        <Collapse
          size="small"
          ghost
          activeKey={openKeys}
          onChange={handleCollapseChange}
          items={details}
        />
      )}
      {tool.approval && <ApprovalCard tool={tool} onAnswer={handleAnswer} />}
      {tool.state === 'output-error' && !quietEnd && <ErrorLine testId="agul-chat-tool-error">{tool.errorText ?? 'The tool failed'}</ErrorLine>}
      {tool.state === 'output-error' && tool.endReason === 'stopped' && <Muted>{tool.errorText ?? 'Stopped before it finished'}</Muted>}
    </Card>
  );
});
