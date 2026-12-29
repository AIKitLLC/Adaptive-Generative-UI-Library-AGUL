import React from 'react';
import { Button, Space, Tag, Typography } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import type { ToolPart } from '@aikitstudio/agul-chat';
import { ErrorLine } from './ErrorLine.js';
import { Muted } from './Muted.js';
import { useExpired } from './use-expired.js';

const APPROVAL_WRAP_STYLE: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8 };

/**
 * Asks the user to approve one tool call. It shows why the server asks; the arguments are on the tool card
 * around it, so nobody approves blind. Nothing is approved without a press here, and the two buttons weigh the
 * same: the server flagged this step for a human, so the card must not lean toward yes.
 */
export const ApprovalCard = React.memo(function ApprovalCard({ tool, onAnswer }: { tool: ToolPart; onAnswer: (approved: boolean) => void }) {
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
    <div data-testid="agul-chat-approval" style={APPROVAL_WRAP_STYLE}>
      <Typography.Text strong>{approval.requestReason ?? 'This action needs your approval'}</Typography.Text>
      {/* an interrupt can name a call the stream never showed; say so rather than let the user approve blind */}
      {!tool.toolName && tool.input === undefined && !tool.inputText && (
        <ErrorLine tone="warning" testId="agul-chat-approval-unknown">
          The agent did not say which tool or what it will change
        </ErrorLine>
      )}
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
});
