import type { ReactNode } from 'react';
import { Typography } from 'antd';
import { useChatColors } from './chat-colors.js';

/** Secondary text that stays readable on a bubble fill (antd's description grey is about 3.3:1 there). */
export function Muted({ children, italic, small, testId }: { children: ReactNode; italic?: boolean; small?: boolean; testId?: string }) {
  const { muted } = useChatColors();
  return (
    <Typography.Text italic={italic} data-testid={testId} style={{ color: muted, fontSize: small ? 12 : undefined }}>
      {children}
    </Typography.Text>
  );
}
