import React, { type ReactNode } from 'react';
import { ChatColorsContext, useChatColors } from './chat-colors.js';

interface MutedProps {
  children: ReactNode;
  italic?: boolean;
  small?: boolean;
  testId?: string;
}

function MutedSpan({ children, italic, small, testId, color }: MutedProps & { color: string }) {
  return (
    <span
      data-testid={testId}
      style={{
        color,
        fontSize: small ? 12 : undefined,
        fontStyle: italic ? 'italic' : undefined,
      }}
    >
      {children}
    </span>
  );
}

function StandaloneMuted(props: MutedProps) {
  const { muted } = useChatColors();
  return <MutedSpan {...props} color={muted} />;
}

/** Secondary text that stays readable on a bubble fill (antd's description grey is about 3.3:1 there). */
export const Muted = React.memo(function Muted(props: MutedProps) {
  const ctx = React.useContext(ChatColorsContext);
  if (ctx) return <MutedSpan {...props} color={ctx.muted} />;
  return <StandaloneMuted {...props} />;
});
