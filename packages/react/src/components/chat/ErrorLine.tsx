import type { ReactNode } from 'react';
import { theme } from 'antd';
import { ExclamationCircleOutlined, WarningOutlined } from '@ant-design/icons';

/**
 * A line the user must read before they decide (an error before Retry, a warning before Approve). The words are
 * in the body colour, because antd's error and warning text on a fill are 1.7:1 to 4.0:1; the icon carries the tone.
 */
export function ErrorLine({ children, testId, tone = 'error' }: { children: ReactNode; testId?: string; tone?: 'error' | 'warning' }) {
  const { token } = theme.useToken();
  const Icon = tone === 'warning' ? WarningOutlined : ExclamationCircleOutlined;
  return (
    <span data-testid={testId} style={{ color: token.colorText, display: 'inline-flex', gap: 6, alignItems: 'baseline' }}>
      <Icon style={{ color: tone === 'warning' ? token.colorWarning : token.colorError }} aria-hidden />
      <span>{children}</span>
    </span>
  );
}
