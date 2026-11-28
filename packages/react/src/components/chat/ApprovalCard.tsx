import { Button, Space, Tag, Typography } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import type { ToolPart } from '@aikitstudio/agul-chat';
import { Muted } from './Muted.js';
import { useExpired } from './use-expired.js';

/**
 * Asks the user to approve one tool call. It shows why the server asks; the arguments are on the tool card
 * around it, so nobody approves blind. Nothing is approved without a press here, and the two buttons weigh the
 * same: the server flagged this step for a human, so the card must not lean toward yes.
 */
export function ApprovalCard({ tool, onAnswer }: { tool: ToolPart; onAnswer: (approved: boolean) => void }) {
  const approval = tool.approval!;
  const timedOut = useExpired(approval.expiresAt);

  if (tool.endReason === 'expired' || (tool.state === 'approval-requested' && timedOut)) {
    return <Muted testId="agul-chat-approval-expired">This request expired, so nothing was done</Muted>;
  }
  if (tool.state === 'approval-requested' && approval.isAutomatic) {
    return <Muted testId="agul-chat-approval-automatic">The agent checks this step itself; nothing is needed from you</Muted>;
  }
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
      <Space wrap>
        <Button icon={<CloseOutlined />} onClick={() => onAnswer(false)} data-testid="agul-chat-deny">
          Deny
        </Button>
        <Button icon={<CheckOutlined />} onClick={() => onAnswer(true)} data-testid="agul-chat-approve">
          Approve
        </Button>
      </Space>
    </div>
  );
}
