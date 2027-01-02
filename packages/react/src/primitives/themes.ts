import type React from 'react';
import { AGUL_TOKEN_DEFAULTS, type AgulTokenName } from './tokens.js';

export type AgulThemePreset = 'light' | 'dark' | 'high-contrast';

/** WCAG AA (>= 4.5:1) dark-mode CSS token preset for primitives & standalone MarkdownContent. */
export const AGUL_DARK_TOKENS: Record<AgulTokenName, string> = {
  ...AGUL_TOKEN_DEFAULTS,
  '--agul-bg': '#0f172a',
  '--agul-surface': '#1e293b',
  '--agul-border': '#475569',
  '--agul-text': '#f8fafc',
  '--agul-text-muted': '#cbd5e1',
  '--agul-accent': '#60a5fa',
  '--agul-accent-soft': '#1e3a5f',
  '--agul-positive': '#4ade80',
  '--agul-positive-bg': '#14532d',
  '--agul-neutral': '#93c5fd',
  '--agul-neutral-bg': '#1e3a8a',
  '--agul-attention': '#fcd34d',
  '--agul-attention-bg': '#78350f',
  '--agul-danger': '#fca5a5',
  '--agul-danger-bg': '#7f1d1d',
  '--agul-md-code-bg': '#1e293b',
  '--agul-md-comment': '#cbd5e1',
  '--agul-md-keyword': '#fca5a5',
  '--agul-md-diff-hunk': '#93c5fd',
  '--agul-md-diff-add': 'rgba(74, 222, 128, 0.2)',
  '--agul-md-diff-del': 'rgba(248, 113, 113, 0.2)',
  '--agul-md-border': '#475569',
  '--agul-md-muted': '#cbd5e1',
  '--agul-md-btn-bg': '#334155',
  '--agul-md-btn-text': '#f8fafc',
};

/** WCAG AAA (>= 7:1) high-contrast CSS token preset for primitives & standalone MarkdownContent. */
export const AGUL_HIGH_CONTRAST_TOKENS: Record<AgulTokenName, string> = {
  ...AGUL_TOKEN_DEFAULTS,
  '--agul-bg': '#000000',
  '--agul-surface': '#111111',
  '--agul-border': '#ffffff',
  '--agul-text': '#ffffff',
  '--agul-text-muted': '#e5e7eb',
  '--agul-accent': '#7dd3fc',
  '--agul-accent-soft': '#082f49',
  '--agul-positive': '#86efac',
  '--agul-positive-bg': '#052e16',
  '--agul-neutral': '#93c5fd',
  '--agul-neutral-bg': '#172554',
  '--agul-attention': '#fde047',
  '--agul-attention-bg': '#422006',
  '--agul-danger': '#fecaca',
  '--agul-danger-bg': '#450a0a',
  '--agul-md-code-bg': '#111111',
  '--agul-md-comment': '#e5e7eb',
  '--agul-md-keyword': '#fda4af',
  '--agul-md-diff-hunk': '#7dd3fc',
  '--agul-md-diff-add': 'rgba(134, 239, 172, 0.24)',
  '--agul-md-diff-del': 'rgba(254, 202, 202, 0.24)',
  '--agul-md-border': '#ffffff',
  '--agul-md-muted': '#e5e7eb',
  '--agul-md-btn-bg': '#1f2937',
  '--agul-md-btn-text': '#ffffff',
};

/** Returns a React `style` object setting `--agul-*` CSS custom properties for a theme preset and optional overrides. */
export function createAgulThemeVars(
  preset: AgulThemePreset = 'light',
  overrides?: Partial<Record<AgulTokenName, string>>,
): React.CSSProperties {
  const base =
    preset === 'dark'
      ? AGUL_DARK_TOKENS
      : preset === 'high-contrast'
        ? AGUL_HIGH_CONTRAST_TOKENS
        : AGUL_TOKEN_DEFAULTS;
  return { ...base, ...overrides } as React.CSSProperties;
}
