import { theme } from 'antd';

export type BubbleKind = 'mine' | 'theirs' | 'error';

export interface ChatColors {
  bubble: Record<BubbleKind, string>;
  /** Status text inside bubbles (stopped, reasoning, labels). Description grey is under 4.5:1 on a fill. */
  muted: string;
}

/**
 * Bubble and status colours from the antd theme, so dark mode and brand themes recolour the chat. Fixed hex
 * values made replies about 1.1:1 against light text under the dark algorithm.
 */
export function useChatColors(): ChatColors {
  const { token } = theme.useToken();
  return {
    bubble: { mine: token.colorPrimaryBg, theirs: token.colorFillTertiary, error: token.colorErrorBg },
    muted: token.colorTextSecondary,
  };
}
