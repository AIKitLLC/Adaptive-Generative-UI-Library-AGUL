import React from 'react';
import { cssVar } from './tokens.js';

export type CalloutTone = 'info' | 'positive' | 'attention' | 'danger';

export interface CalloutClassNames {
  title?: string;
  body?: string;
}

export interface CalloutProps {
  tone?: CalloutTone;
  title?: string;
  children?: React.ReactNode;
  className?: string;
  classNames?: CalloutClassNames;
  style?: React.CSSProperties;
}

function toneStyles(tone: CalloutTone): { border: string; background: string; accent: string } {
  switch (tone) {
    case 'positive':
      return { border: cssVar('--agul-positive'), background: cssVar('--agul-positive-bg'), accent: cssVar('--agul-positive') };
    case 'attention':
      return { border: cssVar('--agul-attention'), background: cssVar('--agul-attention-bg'), accent: cssVar('--agul-attention') };
    case 'danger':
      return { border: cssVar('--agul-danger'), background: cssVar('--agul-danger-bg'), accent: cssVar('--agul-danger') };
    default:
      return { border: cssVar('--agul-neutral'), background: cssVar('--agul-neutral-bg'), accent: cssVar('--agul-neutral') };
  }
}

/** Zero-`antd` accessible semantic callout block styled via `--agul-*` CSS custom properties. */
export const Callout = React.memo(function Callout({
  tone = 'info',
  title,
  children,
  className,
  classNames,
  style,
}: CalloutProps) {
  const colors = toneStyles(tone);
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'note'}
      data-testid="agul-callout"
      data-tone={tone}
      className={className}
      style={{
        padding: cssVar('--agul-pad'),
        borderRadius: cssVar('--agul-radius'),
        border: `1px solid ${colors.border}`,
        borderLeftWidth: 4,
        background: colors.background,
        color: cssVar('--agul-text'),
        fontSize: cssVar('--agul-font-size'),
        ...style,
      }}
    >
      {title && (
        <div
          className={classNames?.title}
          style={{ fontWeight: 600, color: colors.accent, marginBottom: children ? 4 : 0 }}
        >
          {title}
        </div>
      )}
      {children && <div className={classNames?.body}>{children}</div>}
    </div>
  );
});
