import React from 'react';
import { readInfoCard, type AgulInfoCard } from '@aikitstudio/agul-core';
import { cssVar } from './tokens.js';

export interface InfoCardClassNames {
  heading?: string;
  list?: string;
  item?: string;
  title?: string;
  body?: string;
}

export interface InfoCardProps {
  /** Pre-parsed info card from `readInfoCard`. */
  card?: AgulInfoCard | null;
  /** Raw `{ title?, items }` payload or schema with `x-agul-info` (parsed via `readInfoCard` when `card` is omitted). */
  input?: unknown;
  /** Heading level for the optional card title (defaults to `3`). */
  headingLevel?: 2 | 3 | 4;
  className?: string;
  classNames?: InfoCardClassNames;
  style?: React.CSSProperties;
}

const SECTION_STYLE: React.CSSProperties = {
  background: cssVar('--agul-bg'),
  border: `1px solid ${cssVar('--agul-border')}`,
  borderRadius: cssVar('--agul-radius'),
  padding: cssVar('--agul-pad'),
  color: cssVar('--agul-text'),
  fontSize: cssVar('--agul-font-size'),
};

const HEADING_STYLE: React.CSSProperties = {
  margin: '0 0 10px 0',
  fontSize: '1em',
  fontWeight: 600,
  color: cssVar('--agul-text'),
};

const LIST_STYLE: React.CSSProperties = {
  margin: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: cssVar('--agul-gap'),
};

const ITEM_STYLE: React.CSSProperties = {
  padding: '8px 10px',
  borderRadius: `calc(${cssVar('--agul-radius')} - 2px)`,
  background: cssVar('--agul-surface'),
};

const TERM_STYLE: React.CSSProperties = {
  fontWeight: 600,
  color: cssVar('--agul-text'),
};

const DESC_STYLE: React.CSSProperties = {
  margin: '4px 0 0 0',
  color: cssVar('--agul-text-muted'),
  fontSize: cssVar('--agul-font-size-sm'),
  lineHeight: 1.5,
};

/**
 * Static, read-only info card (Issue #163): renders a title and short title/body rows as a
 * semantic `<section>` + `<dl>` with zero interactive controls and zero `antd` dependency.
 */
export function InfoCard({
  card,
  input,
  headingLevel = 3,
  className,
  classNames,
  style,
}: InfoCardProps) {
  const headingId = React.useId();
  const resolved = card !== undefined ? card : readInfoCard(input);
  if (!resolved || (!resolved.title && resolved.items.length === 0)) return null;

  const Heading = (`h${headingLevel}` as 'h2' | 'h3' | 'h4');

  return (
    <section
      data-testid="agul-info-card"
      aria-labelledby={resolved.title ? headingId : undefined}
      className={className}
      style={style ? { ...SECTION_STYLE, ...style } : SECTION_STYLE}
    >
      {resolved.title && (
        <Heading id={headingId} className={classNames?.heading} style={HEADING_STYLE}>
          {resolved.title}
        </Heading>
      )}
      {resolved.items.length > 0 && (
        <dl className={classNames?.list} style={LIST_STYLE}>
          {resolved.items.map((item, index) => (
            <div key={`${item.title}-${index}`} className={classNames?.item} style={ITEM_STYLE}>
              <dt className={classNames?.title} style={TERM_STYLE}>
                {item.title}
              </dt>
              {item.body && (
                <dd className={classNames?.body} style={DESC_STYLE}>
                  {item.body}
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
