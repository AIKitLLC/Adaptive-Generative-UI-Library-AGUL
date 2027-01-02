import React from 'react';
import type { AgulChoice } from '@aikitstudio/agul-core';
import { cssVar } from './tokens.js';

export type ChoiceValue = string | number;

export interface ChoiceCardsClassNames {
  card?: string;
  cardActive?: string;
  label?: string;
  description?: string;
  icon?: string;
}

export interface ChoiceCardsProps {
  choices: AgulChoice[];
  multiple?: boolean;
  value?: ChoiceValue | ChoiceValue[];
  onChange?: (value: ChoiceValue | ChoiceValue[]) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  classNames?: ChoiceCardsClassNames;
  style?: React.CSSProperties;
}

const GRID_STYLE: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
  gap: cssVar('--agul-gap'),
};

const LABEL_STYLE: React.CSSProperties = { fontWeight: 600 };
const ICON_STYLE: React.CSSProperties = { marginRight: 8 };
const DESC_STYLE: React.CSSProperties = {
  color: cssVar('--agul-text-muted'),
  fontSize: cssVar('--agul-font-size-sm'),
  marginTop: 4,
};

/**
 * Zero-`antd` one-tap answer cards styled via `--agul-*` CSS variables and host class names.
 * Uses `role="radiogroup"`/`role="radio"` with roving arrow-key navigation when `multiple` is false,
 * and `role="group"`/`aria-pressed` with arrow-key focus movement when `multiple` is true.
 */
export function ChoiceCards({
  choices,
  multiple = false,
  value,
  onChange,
  disabled,
  ariaLabel,
  className,
  classNames,
  style,
}: ChoiceCardsProps) {
  const selected = new Set<ChoiceValue>(Array.isArray(value) ? value : value === undefined ? [] : [value]);
  const btnRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const activeIdx = choices.findIndex((c) => selected.has(c.value));
  const rovingIdx = activeIdx >= 0 ? activeIdx : 0;

  const toggle = (choice: ChoiceValue) => {
    if (disabled) return;
    if (!multiple) {
      onChange?.(choice);
      return;
    }
    const next = selected.has(choice) ? [...selected].filter((item) => item !== choice) : [...selected, choice];
    onChange?.(next);
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || choices.length === 0) return;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIdx = (index + 1) % choices.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIdx = (index - 1 + choices.length) % choices.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = choices.length - 1;
    }
    if (nextIdx === null) return;
    event.preventDefault();
    btnRefs.current[nextIdx]?.focus();
    if (!multiple) {
      onChange?.(choices[nextIdx]!.value);
    }
  };

  return (
    <div
      role={multiple ? 'group' : 'radiogroup'}
      aria-label={ariaLabel}
      className={className}
      style={style ? { ...GRID_STYLE, ...style } : GRID_STYLE}
    >
      {choices.map((choice, index) => {
        const active = selected.has(choice.value);
        const cardClass = [classNames?.card, active ? classNames?.cardActive : undefined].filter(Boolean).join(' ') || undefined;
        return (
          <button
            key={String(choice.value)}
            ref={(el) => {
              btnRefs.current[index] = el;
            }}
            type="button"
            role={multiple ? undefined : 'radio'}
            aria-checked={multiple ? undefined : active}
            aria-pressed={multiple ? active : undefined}
            tabIndex={multiple ? 0 : index === rovingIdx ? 0 : -1}
            disabled={disabled}
            data-testid={`agul-choice-${choice.value}`}
            data-selected={active || undefined}
            className={cardClass}
            onClick={() => toggle(choice.value)}
            onKeyDown={(e) => handleKeyDown(index, e)}
            style={{
              textAlign: 'left',
              cursor: disabled ? 'not-allowed' : 'pointer',
              padding: cssVar('--agul-pad'),
              borderRadius: cssVar('--agul-radius'),
              border: `${active ? 2 : 1}px solid ${active ? cssVar('--agul-accent') : cssVar('--agul-border')}`,
              background: active ? cssVar('--agul-accent-soft') : cssVar('--agul-bg'),
              color: cssVar('--agul-text'),
              opacity: disabled ? 0.6 : 1,
            }}
          >
            <div className={classNames?.label} style={LABEL_STYLE}>
              {choice.icon && (
                <span className={classNames?.icon} style={ICON_STYLE}>
                  {choice.icon}
                </span>
              )}
              {choice.label}
            </div>
            {choice.description && (
              <div className={classNames?.description} style={DESC_STYLE}>
                {choice.description}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
