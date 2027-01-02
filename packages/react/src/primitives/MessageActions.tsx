import React from 'react';
import { ensurePrimitiveStyles } from './styles.js';

export type MessageFeedback = 'up' | 'down';

export interface MessageActionsClassNames {
  button?: string;
  buttonActive?: string;
  branch?: string;
}

export interface MessageActionsProps {
  copyText?: string;
  onCopy?: (text: string) => void;
  onRegenerate?: () => void;
  feedback?: MessageFeedback | null;
  onFeedback?: (value: MessageFeedback) => void;
  branchIndex?: number;
  branchCount?: number;
  onBranchChange?: (nextIndex: number) => void;
  ariaLabel?: string;
  className?: string;
  classNames?: MessageActionsClassNames;
  style?: React.CSSProperties;
}

const cx = (...parts: Array<string | undefined | false>) => parts.filter(Boolean).join(' ');

/** Zero-`antd` accessible per-message action bar: Copy, Regenerate, Thumbs feedback, and `< 1 / N >` branch picker. */
export const MessageActions = React.memo(function MessageActions({
  copyText,
  onCopy,
  onRegenerate,
  feedback,
  onFeedback,
  branchIndex = 0,
  branchCount = 0,
  onBranchChange,
  ariaLabel = 'Message actions',
  className,
  classNames,
  style,
}: MessageActionsProps) {
  const [copied, setCopied] = React.useState(false);
  const [localFb, setLocalFb] = React.useState<MessageFeedback | null>(null);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => {
    ensurePrimitiveStyles();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const activeFb = feedback !== undefined ? feedback : localFb;
  const showBranches = branchCount > 1 && !!onBranchChange;
  const showCopy = !!copyText;
  if (!showCopy && !onRegenerate && !onFeedback && !showBranches) return null;

  const doCopy = () => {
    if (!copyText) return;
    try {
      void navigator.clipboard?.writeText(copyText)?.catch?.(() => {});
    } catch {
      // ignore
    }
    onCopy?.(copyText);
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1800);
  };

  const doFb = (next: MessageFeedback) => {
    setLocalFb(next);
    onFeedback?.(next);
  };

  return (
    <div role="toolbar" aria-label={ariaLabel} data-testid="agul-message-actions" className={cx('agul-ma', className)} style={style}>
      {showBranches && (
        <span className={cx('agul-ma-br', classNames?.branch)} data-testid="agul-branch-picker">
          <button type="button" aria-label="Previous version" disabled={branchIndex <= 0} className="agul-ma-b" onClick={() => onBranchChange(Math.max(0, branchIndex - 1))}>‹</button>
          <span>{branchIndex + 1} / {branchCount}</span>
          <button type="button" aria-label="Next version" disabled={branchIndex >= branchCount - 1} className="agul-ma-b" onClick={() => onBranchChange(Math.min(branchCount - 1, branchIndex + 1))}>›</button>
        </span>
      )}
      {showCopy && (
        <button type="button" aria-label={copied ? 'Copied message' : 'Copy message'} data-testid="agul-action-copy" className={cx('agul-ma-b', classNames?.button)} onClick={doCopy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      )}
      {onRegenerate && (
        <button type="button" aria-label="Regenerate response" data-testid="agul-action-regenerate" className={cx('agul-ma-b', classNames?.button)} onClick={onRegenerate}>
          Regenerate
        </button>
      )}
      {onFeedback && (
        <>
          <button type="button" aria-label="Helpful response" aria-pressed={activeFb === 'up'} data-testid="agul-action-thumb-up" className={cx('agul-ma-b', classNames?.button, activeFb === 'up' && 'agul-ma-ba', activeFb === 'up' && classNames?.buttonActive)} onClick={() => doFb('up')}>
            Helpful
          </button>
          <button type="button" aria-label="Unhelpful response" aria-pressed={activeFb === 'down'} data-testid="agul-action-thumb-down" className={cx('agul-ma-b', classNames?.button, activeFb === 'down' && 'agul-ma-ba', activeFb === 'down' && classNames?.buttonActive)} onClick={() => doFb('down')}>
            Not helpful
          </button>
        </>
      )}
      <span role="status" aria-live="polite" className="agul-sr">{copied ? 'Copied to clipboard' : ''}</span>
    </div>
  );
});
