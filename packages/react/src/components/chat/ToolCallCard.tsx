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

const json = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

/**
 * Virtualized `<pre>` for large tool arguments/diffs (50..2,000+ lines):
 * mounts only the visible scroll window so large unified diffs never bloat the DOM.
 */
const VirtualizedPre = React.memo(function VirtualizedPre({ value, testId }: { value: string; testId: string }) {
  const [scrollTop, setScrollTop] = React.useState(0);
  const lines = React.useMemo(() => (value.length > LARGE_PAYLOAD_THRESHOLD ? value.split('\n') : null), [value]);

  if (!lines || lines.length <= DIFF_WINDOW_LINES) {
    return (
      <pre data-testid={testId} style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12, maxHeight: 240, overflow: 'auto' }}>
        {value}
      </pre>
    );
  }

  const totalHeight = lines.length * DIFF_LINE_HEIGHT;
  const startLine = Math.max(0, Math.floor(scrollTop / DIFF_LINE_HEIGHT) - 10);
  const endLine = Math.min(lines.length, startLine + DIFF_WINDOW_LINES);
  const topPad = startLine * DIFF_LINE_HEIGHT;
  const bottomPad = Math.max(0, totalHeight - endLine * DIFF_LINE_HEIGHT);

  return (
    <div
      data-testid={testId}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      style={{ maxHeight: 240, overflow: 'auto', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, lineHeight: `${DIFF_LINE_HEIGHT}px` }}
    >
      <div style={{ paddingTop: topPad, paddingBottom: bottomPad }}>
        {lines.slice(startLine, endLine).map((line, i) => (
          <div
            key={startLine + i}
            style={{
              whiteSpace: 'pre',
              background:
                line.startsWith('+') && !line.startsWith('+++')
                  ? 'rgba(46, 160, 67, 0.14)'
                  : line.startsWith('-') && !line.startsWith('---')
                    ? 'rgba(248, 81, 73, 0.14)'
                    : undefined,
            }}
          >
            {line || ' '}
          </div>
        ))}
      </div>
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
              label: <Muted small>Arguments</Muted>,
              forceRender: !inputIsLarge,
              children: argsText ? <VirtualizedPre value={argsText} testId="agul-chat-tool-input" /> : null,
            },
          ]
        : []),
      ...(hasOutput
        ? [
            {
              key: 'output',
              label: <Muted small>Result</Muted>,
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
      styles={{ body: { display: 'flex', flexDirection: 'column', gap: 8 } }}
    >
      {summary && <Muted small testId="agul-chat-tool-summary">{summary}</Muted>}
      {details.length > 0 && (
        <Collapse
          size="small"
          ghost
          activeKey={openKeys}
          onChange={(keys) => setOpenKeys(Array.isArray(keys) ? keys.map(String) : [String(keys)])}
          items={details}
        />
      )}
      {tool.approval && <ApprovalCard tool={tool} onAnswer={handleAnswer} />}
      {tool.state === 'output-error' && !quietEnd && <ErrorLine testId="agul-chat-tool-error">{tool.errorText ?? 'The tool failed'}</ErrorLine>}
      {tool.state === 'output-error' && tool.endReason === 'stopped' && <Muted>{tool.errorText ?? 'Stopped before it finished'}</Muted>}
    </Card>
  );
});
