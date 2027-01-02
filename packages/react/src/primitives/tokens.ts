/**
 * Host-overridable CSS custom property tokens for `@aikitstudio/agul-react/primitives`.
 * Zero `antd` dependency — hosts using Tailwind, Radix, or custom CSS override `--agul-*`
 * on `:root` or any ancestor container, or spread `createAgulThemeVars('dark')` onto a wrapper.
 */
export const AGUL_TOKEN_DEFAULTS = {
  '--agul-bg': '#ffffff',
  '--agul-surface': '#f8fafc',
  '--agul-border': '#cbd5e1',
  '--agul-text': '#0f172a',
  '--agul-text-muted': '#475569',
  '--agul-accent': '#1668dc',
  '--agul-accent-soft': '#e8f0fe',
  '--agul-positive': '#15803d',
  '--agul-positive-bg': '#dcfce7',
  '--agul-neutral': '#1d4ed8',
  '--agul-neutral-bg': '#dbeafe',
  '--agul-attention': '#92400e',
  '--agul-attention-bg': '#fef3c7',
  '--agul-danger': '#b91c1c',
  '--agul-danger-bg': '#fee2e2',
  '--agul-radius': '10px',
  '--agul-gap': '12px',
  '--agul-pad': '12px',
  '--agul-font-size': '14px',
  '--agul-font-size-sm': '12px',
  '--agul-md-code-bg': '#f1f5f9',
  '--agul-md-comment': '#475569',
  '--agul-md-keyword': '#b91c1c',
  '--agul-md-diff-hunk': '#0550ae',
  '--agul-md-diff-add': 'rgba(22, 163, 74, 0.16)',
  '--agul-md-diff-del': 'rgba(220, 38, 38, 0.16)',
  '--agul-md-border': '#cbd5e1',
  '--agul-md-muted': '#475569',
  '--agul-md-btn-bg': '#e2e8f0',
  '--agul-md-btn-text': '#0f172a',
} as const;

export type AgulTokenName = keyof typeof AGUL_TOKEN_DEFAULTS;

export function cssVar(name: AgulTokenName): string {
  return `var(${name}, ${AGUL_TOKEN_DEFAULTS[name]})`;
}
