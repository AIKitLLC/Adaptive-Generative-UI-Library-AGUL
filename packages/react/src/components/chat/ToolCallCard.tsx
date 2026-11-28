import { Card, Collapse, Tag } from 'antd';
import { ToolOutlined } from '@ant-design/icons';
import type { ToolPart } from '@aikitstudio/agul-chat';
import { ApprovalCard } from './ApprovalCard.js';
import { ErrorLine } from './ErrorLine.js';
import { Muted } from './Muted.js';
import { argumentSummary, humanizeToolName, toolStatus } from './tool-label.js';

const json = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

const pre = (value: string, testId: string) => (
  <pre data-testid={testId} style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12, maxHeight: 240, overflow: 'auto' }}>
    {value}
  </pre>
);

/**
 * One tool call of a reply: a readable name, what happened to it, a one-line summary of its arguments, and the
 * raw arguments and result folded away. Raw JSON open by default told non-developers nothing and filled phones.
 */
export function ToolCallCard({ tool, onAnswer }: { tool: ToolPart; onAnswer: (approvalId: string, approved: boolean) => void }) {
  const status = toolStatus(tool);
  const args = tool.input !== undefined ? json(tool.input) : tool.inputText;
  const summary = argumentSummary(tool.input);
  const details = [
    ...(args ? [{ key: 'input', label: <Muted small>Arguments</Muted>, forceRender: true, children: pre(args, 'agul-chat-tool-input') }] : []),
    // a denied call can still carry the agent's own words about it (AG-UI sends them as a result)
    ...((tool.state === 'output-available' || tool.state === 'output-denied') && tool.output !== undefined
      ? [{ key: 'output', label: <Muted small>Result</Muted>, forceRender: true, children: pre(json(tool.output), 'agul-chat-tool-output') }]
      : []),
  ];
  // an expired call says so on its approval card; a stopped one is not a failure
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
      {details.length > 0 && <Collapse size="small" ghost items={details} />}
      {tool.approval && <ApprovalCard tool={tool} onAnswer={(approved) => onAnswer(tool.approval!.id, approved)} />}
      {tool.state === 'output-error' && !quietEnd && <ErrorLine testId="agul-chat-tool-error">{tool.errorText ?? 'The tool failed'}</ErrorLine>}
      {tool.state === 'output-error' && tool.endReason === 'stopped' && <Muted>{tool.errorText ?? 'Stopped before it finished'}</Muted>}
    </Card>
  );
}
