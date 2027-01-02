/**
 * Host-overridable CSS custom property tokens for `@aikitstudio/agul-react/primitives`.
 * Zero `antd` dependency — hosts using Tailwind, Radix, or custom CSS override `--agul-*`
 * on `:root` or any ancestor container, or pass `className` / `classNames` / `style` directly.
 */
export const AGUL_TOKEN_DEFAULTS = {
  '--agul-bg': '#ffffff',
  '--agul-surface': '#f8fafc',
  '--agul-border': '#e2e8f0',
  '--agul-text': '#0f172a',
  '--agul-text-muted': '#475569',
  '--agul-accent': '#1668dc',
  '--agul-accent-soft': '#e8f0fe',
  '--agul-positive': '#15803d',
  '--agul-positive-bg': '#dcfce7',
  '--agul-neutral': '#1d4ed8',
  '--agul-neutral-bg': '#dbeafe',
  '--agul-attention': '#b45309',
  '--agul-attention-bg': '#fef3c7',
  '--agul-radius': '10px',
  '--agul-gap': '12px',
  '--agul-pad': '12px',
  '--agul-font-size': '14px',
  '--agul-font-size-sm': '12px',
} as const;

export type AgulTokenName = keyof typeof AGUL_TOKEN_DEFAULTS;

export function cssVar(name: AgulTokenName): string {
  return `var(${name}, ${AGUL_TOKEN_DEFAULTS[name]})`;
}
