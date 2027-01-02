import React from 'react';
import { readXp, type SchemaObject } from '@aikitstudio/agul-core';
import { cssVar } from './tokens.js';
import { ensurePrimitiveStyles } from './styles.js';

export interface ProgressXpClassNames {
  track?: string;
  fill?: string;
  label?: string;
}

export interface ProgressXpProps {
  schema: SchemaObject;
  value?: unknown;
  /** Accessible label for the progressbar (defaults to `schema.title` or `'Progress'`). */
  ariaLabel?: string;
  className?: string;
  classNames?: ProgressXpClassNames;
  style?: React.CSSProperties;
}

const TRACK_STYLE: React.CSSProperties = {
  height: 8,
  width: '100%',
  borderRadius: 999,
  background: cssVar('--agul-border'),
  overflow: 'hidden',
};

const LABEL_STYLE: React.CSSProperties = {
  marginTop: 6,
  fontSize: cssVar('--agul-font-size-sm'),
  color: cssVar('--agul-text-muted'),
};

/** Zero-`antd` accessible XP progress bar (`role="progressbar"`) styled via `--agul-*` CSS variables and host class names. */
export function ProgressXp({
  schema,
  value,
  ariaLabel,
  className,
  classNames,
  style,
}: ProgressXpProps) {
  React.useEffect(() => {
    ensurePrimitiveStyles();
  }, []);

  const xp = readXp(schema, value);
  if (!xp) return null;

  const complete = xp.percent >= 100;
  const fillClass = ['agul-xp-fill', classNames?.fill].filter(Boolean).join(' ');

  return (
    <div data-testid="agul-xp" className={className} style={style}>
      <div
        role="progressbar"
        aria-label={ariaLabel ?? schema.title ?? 'Progress'}
        aria-valuenow={xp.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className={classNames?.track}
        style={TRACK_STYLE}
      >
        <div
          className={fillClass}
          style={{
            width: `${xp.percent}%`,
            height: '100%',
            borderRadius: 999,
            background: complete ? cssVar('--agul-positive') : cssVar('--agul-accent'),
          }}
        />
      </div>
      {(xp.level || xp.next) && (
        <div className={classNames?.label} style={LABEL_STYLE}>
          {xp.level?.label}
          {xp.next && ` → ${xp.next.label} (${xp.next.at}%)`}
        </div>
      )}
    </div>
  );
}
