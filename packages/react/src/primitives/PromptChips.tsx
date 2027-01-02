import React from 'react';
import { ensurePrimitiveStyles } from './styles.js';

export interface PromptSuggestion {
  label: string;
  prompt?: string;
  description?: string;
}

export interface PromptChipsClassNames {
  title?: string;
  list?: string;
  chip?: string;
  description?: string;
}

export interface PromptChipsProps {
  suggestions: readonly PromptSuggestion[];
  onSelect: (prompt: string, suggestion: PromptSuggestion) => void;
  title?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  classNames?: PromptChipsClassNames;
  style?: React.CSSProperties;
}

const cx = (a: string, b?: string) => (b ? `${a} ${b}` : a);

/** Zero-`antd` starter & follow-up prompt suggestion chips styled via `--agul-*` CSS variables. */
export const PromptChips = React.memo(function PromptChips({
  suggestions,
  onSelect,
  title,
  disabled,
  ariaLabel = 'Suggested prompts',
  className,
  classNames,
  style,
}: PromptChipsProps) {
  React.useEffect(ensurePrimitiveStyles, []);
  if (suggestions.length === 0) return null;
  return (
    <div data-testid="agul-prompt-chips" role="group" aria-label={ariaLabel} className={cx('agul-chips', className)} style={style}>
      {title && <div className={cx('agul-chips-t', classNames?.title)}>{title}</div>}
      <div className={cx('agul-chips-l', classNames?.list)}>
        {suggestions.map((item, idx) => (
          <button
            key={`${item.label}-${idx}`}
            type="button"
            disabled={disabled}
            data-testid={`agul-prompt-chip-${idx}`}
            className={cx('agul-chip', classNames?.chip)}
            onClick={() => onSelect(item.prompt ?? item.label, item)}
          >
            <span>{item.label}</span>
            {item.description && <span className={cx('agul-chip-d', classNames?.description)}>{item.description}</span>}
          </button>
        ))}
      </div>
    </div>
  );
});
