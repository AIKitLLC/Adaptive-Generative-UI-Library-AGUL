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

/** Zero-`antd` one-tap answer cards styled via `--agul-*` CSS variables and host class names. */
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

  const toggle = (choice: ChoiceValue) => {
    if (disabled) return;
    if (!multiple) {
      onChange?.(choice);
      return;
    }
    const next = selected.has(choice) ? [...selected].filter((item) => item !== choice) : [...selected, choice];
    onChange?.(next);
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={className}
      style={style ? { ...GRID_STYLE, ...style } : GRID_STYLE}
    >
      {choices.map((choice) => {
        const active = selected.has(choice.value);
        const cardClass = [classNames?.card, active ? classNames?.cardActive : undefined].filter(Boolean).join(' ') || undefined;
        return (
          <button
            key={String(choice.value)}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            data-testid={`agul-choice-${choice.value}`}
            data-selected={active || undefined}
            className={cardClass}
            onClick={() => toggle(choice.value)}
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
