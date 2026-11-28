import { Card, Tag, Typography } from 'antd';
import { ToolOutlined } from '@ant-design/icons';
import type { ToolPart, ToolState } from '@aikitstudio/agul-chat';
import { ApprovalCard } from './ApprovalCard.js';

const STATE_LABEL: Record<ToolState, { text: string; color?: string }> = {
  'input-streaming': { text: 'Preparing', color: 'processing' },
  'input-available': { text: 'Running', color: 'processing' },
  'approval-requested': { text: 'Needs your approval', color: 'warning' },
  'approval-responded': { text: 'Answered', color: 'processing' },
  'output-available': { text: 'Done', color: 'success' },
  'output-error': { text: 'Failed', color: 'error' },
  'output-denied': { text: 'Denied' },
};

const json = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

function Block({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Typography.Text>
      <pre data-testid={testId} style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12, maxHeight: 240, overflow: 'auto' }}>
        {value}
      </pre>
    </div>
  );
}

/** One tool call of a reply: what it is, its state, its arguments and its result or failure. */
export function ToolCallCard({ tool, onAnswer }: { tool: ToolPart; onAnswer: (approvalId: string, approved: boolean) => void }) {
  const label = STATE_LABEL[tool.state];
  const args = tool.input !== undefined ? json(tool.input) : tool.inputText;
  return (
    <Card
      size="small"
      data-testid="agul-chat-tool"
      data-state={tool.state}
      title={
        <span>
          <ToolOutlined /> {tool.title ?? tool.toolName}
        </span>
      }
      extra={<Tag color={label.color}>{label.text}</Tag>}
      styles={{ body: { display: 'flex', flexDirection: 'column', gap: 8 } }}
    >
      {args && <Block label="Arguments" value={args} testId="agul-chat-tool-input" />}
      {tool.approval && <ApprovalCard tool={tool} onAnswer={(approved) => onAnswer(tool.approval!.id, approved)} />}
      {tool.state === 'output-available' && tool.output !== undefined && <Block label="Result" value={json(tool.output)} testId="agul-chat-tool-output" />}
      {tool.state === 'output-error' && <Typography.Text type="danger">{tool.errorText ?? 'The tool failed'}</Typography.Text>}
    </Card>
  );
}
