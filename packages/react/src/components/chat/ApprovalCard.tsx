import { Button, Space, Tag, Typography } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import type { ToolPart } from '@aikitstudio/agul-chat';

/**
 * Asks the user to approve one tool call. It shows why the server asks; the arguments are on the tool card
 * around it, so nobody approves blind. Nothing is approved without a press here.
 */
export function ApprovalCard({ tool, onAnswer }: { tool: ToolPart; onAnswer: (approved: boolean) => void }) {
  const approval = tool.approval!;
  if (tool.state !== 'approval-requested') {
    if (approval.approved === undefined) return null;
    return (
      <Tag data-testid="agul-chat-approval-answer" color={approval.approved ? 'green' : 'default'}>
        {approval.approved ? 'You approved this' : 'You denied this'}
      </Tag>
    );
  }
  return (
    <div data-testid="agul-chat-approval" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Typography.Text strong>{approval.requestReason ?? 'This action needs your approval'}</Typography.Text>
      <Space>
        <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => onAnswer(true)} data-testid="agul-chat-approve">
          Approve
        </Button>
        <Button size="small" icon={<CloseOutlined />} onClick={() => onAnswer(false)} data-testid="agul-chat-deny">
          Deny
        </Button>
      </Space>
    </div>
  );
}
