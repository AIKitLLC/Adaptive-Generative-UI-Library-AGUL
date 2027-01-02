import React from 'react';
import { ensurePrimitiveStyles } from './styles.js';

export type ThoughtStepStatus = 'pending' | 'running' | 'done' | 'error';

export interface ThoughtStep {
  id: string;
  title: string;
  detail?: string;
  status?: ThoughtStepStatus;
}

export interface ThoughtChainClassNames {
  header?: string;
  body?: string;
  step?: string;
  detail?: string;
}

export interface ThoughtChainProps {
  text?: string;
  steps?: readonly ThoughtStep[];
  streaming?: boolean;
  title?: string;
  defaultOpen?: boolean;
  testId?: string;
  className?: string;
  classNames?: ThoughtChainClassNames;
  style?: React.CSSProperties;
}

const cx = (a: string, b?: string) => (b ? `${a} ${b}` : a);
const GLYPH: Record<ThoughtStepStatus, string> = { pending: '○', running: '●', done: '✓', error: '✕' };

/** Zero-`antd` collapsible reasoning / multi-step agent timeline respecting `prefers-reduced-motion`. */
export const ThoughtChain = React.memo(function ThoughtChain({
  text,
  steps,
  streaming = false,
  title,
  defaultOpen = false,
  testId = 'agul-thought-chain',
  className,
  classNames,
  style,
}: ThoughtChainProps) {
  const [open, setOpen] = React.useState(defaultOpen);
  const contentId = React.useId();
  React.useEffect(ensurePrimitiveStyles, []);

  if (!text && (!steps || steps.length === 0)) return null;
  const heading = title ?? (streaming ? 'Thinking…' : 'Reasoning');

  return (
    <div data-testid={testId} data-streaming={streaming ? 'true' : undefined} className={cx('agul-tc', className)} style={style}>
      <button type="button" aria-expanded={open} aria-controls={contentId} className={cx('agul-tc-h', classNames?.header)} onClick={() => setOpen((v) => !v)}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {streaming && <span aria-hidden="true" className="agul-tc-dot" />}
          <span>{heading}</span>
        </span>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div id={contentId} className={cx('agul-tc-b', classNames?.body)}>
          {steps && steps.length > 0 ? (
            <ol className="agul-tc-ol">
              {steps.map((step) => (
                <li key={step.id} className={cx('agul-tc-li', classNames?.step)}>
                  <span aria-hidden="true" style={{ fontWeight: 700, flexShrink: 0 }}>{GLYPH[step.status ?? 'pending']}</span>
                  <div>
                    <div style={{ fontWeight: 500 }}>{step.title}</div>
                    {step.detail && <div className={classNames?.detail}>{step.detail}</div>}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            text
          )}
        </div>
      )}
    </div>
  );
});
