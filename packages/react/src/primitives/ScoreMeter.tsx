import React from 'react';
import { readScore, type AgulScoreBand, type SchemaObject } from '@aikitstudio/agul-core';
import { cssVar } from './tokens.js';

export interface ScoreMeterClassNames {
  dial?: string;
  value?: string;
  band?: string;
}

export interface ScoreMeterProps {
  schema: SchemaObject;
  value?: unknown;
  /** Accessible label for the meter (defaults to `schema.title` or `'Score'`). */
  ariaLabel?: string;
  size?: number;
  className?: string;
  classNames?: ScoreMeterClassNames;
  style?: React.CSSProperties;
}

function bandColors(tone: AgulScoreBand['tone']): { color: string; background: string } {
  switch (tone) {
    case 'positive':
      return { color: cssVar('--agul-positive'), background: cssVar('--agul-positive-bg') };
    case 'attention':
      return { color: cssVar('--agul-attention'), background: cssVar('--agul-attention-bg') };
    case 'neutral':
      return { color: cssVar('--agul-neutral'), background: cssVar('--agul-neutral-bg') };
    default:
      return { color: cssVar('--agul-text'), background: cssVar('--agul-surface') };
  }
}

const WRAP_STYLE: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: cssVar('--agul-gap'),
  color: cssVar('--agul-text'),
};

/** Zero-`antd` accessible score dial (`role="meter"`) styled via `--agul-*` CSS variables and host class names. */
export function ScoreMeter({
  schema,
  value,
  ariaLabel,
  size = 88,
  className,
  classNames,
  style,
}: ScoreMeterProps) {
  const score = readScore(schema, value);
  if (!score) {
    return (
      <span data-testid="agul-score-empty" className={className} style={style}>
        -
      </span>
    );
  }

  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - score.percent / 100);
  const toneStyle = score.band ? bandColors(score.band.tone) : undefined;

  return (
    <div
      data-testid="agul-score"
      role="meter"
      aria-label={ariaLabel ?? schema.title ?? 'Score'}
      aria-valuenow={score.value}
      aria-valuemin={score.min}
      aria-valuemax={score.max}
      aria-valuetext={score.band ? `${score.value} (${score.band.label})` : String(score.value)}
      className={className}
      style={style ? { ...WRAP_STYLE, ...style } : WRAP_STYLE}
    >
      <div className={classNames?.dial} style={{ position: 'relative', width: size, height: size, display: 'grid', placeItems: 'center' }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={cssVar('--agul-border')} strokeWidth={stroke} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={toneStyle?.color ?? cssVar('--agul-accent')}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <span
          className={classNames?.value}
          style={{ position: 'absolute', fontWeight: 700, fontSize: cssVar('--agul-font-size'), color: cssVar('--agul-text') }}
        >
          {score.value}
        </span>
      </div>
      {score.band && (
        <span
          data-tone={score.band.tone ?? 'default'}
          className={classNames?.band}
          style={{
            display: 'inline-block',
            padding: '2px 10px',
            borderRadius: 999,
            fontSize: cssVar('--agul-font-size-sm'),
            fontWeight: 600,
            color: toneStyle!.color,
            background: toneStyle!.background,
          }}
        >
          {score.band.label}
        </span>
      )}
    </div>
  );
}
