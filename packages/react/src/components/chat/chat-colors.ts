import React, { type ReactNode } from 'react';
import { theme } from 'antd';

export type BubbleKind = 'mine' | 'theirs' | 'error';

export interface ChatColors {
  bubble: Record<BubbleKind, string>;
  /** Status text inside bubbles (stopped, reasoning, labels). Description grey is under 4.5:1 on a fill. */
  muted: string;
}

export const ChatColorsContext = React.createContext<ChatColors | null>(null);

/**
 * Bubble and status colours from the antd theme, so dark mode and brand themes recolour the chat. Fixed hex
 * values made replies about 1.1:1 against light text under the dark algorithm.
 */
export function useChatColors(): ChatColors {
  const { token } = theme.useToken();
  const mine = token.colorPrimaryBg;
  const theirs = token.colorFillTertiary;
  const error = token.colorErrorBg;
  const muted = token.colorTextSecondary;
  return React.useMemo(
    () => ({
      bubble: { mine, theirs, error },
      muted,
    }),
    [mine, theirs, error, muted],
  );
}

/** Provides memoized theme colours once per ChatView so streaming bubbles skip `theme.useToken()`. */
export const ChatColorsProvider = React.memo(function ChatColorsProvider({ children }: { children: ReactNode }) {
  const colors = useChatColors();
  return React.createElement(ChatColorsContext.Provider, { value: colors }, children);
});
