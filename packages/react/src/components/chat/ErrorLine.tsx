import type { ReactNode } from 'react';
import { theme } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';

/**
 * A failure the user must read to decide what to do. The words are in the body colour, because antd's error
 * text on the error fill is about 3.0:1 (light) and 4.0:1 (dark); the red icon and the fill carry "error".
 */
export function ErrorLine({ children, testId }: { children: ReactNode; testId?: string }) {
  const { token } = theme.useToken();
  return (
    <span data-testid={testId} style={{ color: token.colorText, display: 'inline-flex', gap: 6, alignItems: 'baseline' }}>
      <ExclamationCircleOutlined style={{ color: token.colorError }} aria-hidden />
      <span>{children}</span>
    </span>
  );
}
