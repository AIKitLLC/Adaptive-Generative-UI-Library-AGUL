/**
 * Unified Pure-Alien Light/Dark/High-Contrast Design Tokens & Multi-Target Emitters
 * (`packages/desktop/src/design-tokens.ts`).
 *
 * Bit-for-bit integer fixed-point WCAG 2.2 parity with `packages/desktop/alien/design_tokens.aln`
 * (zero floating-point drift across x86_64, arm64, Wasm32, Swift, and JS).
 * Zero external runtime dependencies; zero `antd`.
 */

export type DesignTokenMode = 'light' | 'dark' | 'high-contrast';

export type SemanticColorRole =
  | 'bg'
  | 'surface'
  | 'surfaceElevated'
  | 'border'
  | 'divider'
  | 'fg'
  | 'fgMuted'
  | 'accent'
  | 'accentSoft'
  | 'danger'
  | 'warning'
  | 'success'
  | 'info';

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export type SemanticColorPalette = Readonly<Record<SemanticColorRole, string>>;

export interface DesignTokenScales {
  readonly spacing: Readonly<{ xs: number; sm: number; md: number; lg: number; xl: number }>;
  readonly radii: Readonly<{ sm: number; md: number; lg: number; pill: number }>;
  readonly typography: Readonly<{
    fontFamilySans: string;
    fontFamilyMono: string;
    sizeXs: number;
    sizeSm: number;
    sizeMd: number;
    sizeLg: number;
    sizeXl: number;
  }>;
  readonly motion: Readonly<{ fastMs: number; normalMs: number; slowMs: number }>;
}

export interface WcagPairSpec {
  readonly fg: SemanticColorRole;
  readonly bg: SemanticColorRole;
  readonly minRatioX100: number;
  readonly category: 'text' | 'ui';
}

export interface WcagPairResult extends WcagPairSpec {
  readonly mode: DesignTokenMode;
  readonly fgHex: string;
  readonly bgHex: string;
  readonly ratioX100: number;
  readonly pass: boolean;
}

export interface WcagAuditResult {
  readonly ok: boolean;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly WcagPairResult[];
}

export const DESIGN_TOKEN_MODES: readonly DesignTokenMode[] = ['light', 'dark', 'high-contrast'];

export const DESIGN_TOKEN_SCALES: DesignTokenScales = {
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  radii: { sm: 6, md: 10, lg: 14, pill: 9999 },
  typography: {
    fontFamilySans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif',
    fontFamilyMono: '"SF Mono", ui-monospace, Menlo, Consolas, monospace',
    sizeXs: 11,
    sizeSm: 12,
    sizeMd: 14,
    sizeLg: 16,
    sizeXl: 20,
  },
  motion: { fastMs: 120, normalMs: 200, slowMs: 320 },
};

/** Canonical semantic token palettes matching `packages/desktop/alien/design_tokens.aln` 1:1. */
export const DESIGN_TOKEN_PALETTES: Readonly<Record<DesignTokenMode, SemanticColorPalette>> = {
  light: {
    bg: '#ffffff',
    surface: '#f8fafc',
    surfaceElevated: '#f1f5f9',
    border: '#64748b',
    divider: '#718096',
    fg: '#0f172a',
    fgMuted: '#475569',
    accent: '#1668dc',
    accentSoft: '#e8f0fe',
    danger: '#b91c1c',
    warning: '#92400e',
    success: '#15803d',
    info: '#1d4ed8',
  },
  dark: {
    bg: '#0f172a',
    surface: '#1e293b',
    surfaceElevated: '#273449',
    border: '#94a3b8',
    divider: '#8496ad',
    fg: '#f8fafc',
    fgMuted: '#cbd5e1',
    accent: '#60a5fa',
    accentSoft: '#1e3a5f',
    danger: '#fca5a5',
    warning: '#fcd34d',
    success: '#4ade80',
    info: '#93c5fd',
  },
  'high-contrast': {
    bg: '#000000',
    surface: '#111111',
    surfaceElevated: '#1a1a1a',
    border: '#ffffff',
    divider: '#d1d5db',
    fg: '#ffffff',
    fgMuted: '#e5e7eb',
    accent: '#7dd3fc',
    accentSoft: '#082f49',
    danger: '#fecaca',
    warning: '#fde047',
    success: '#86efac',
    info: '#93c5fd',
  },
};

/** 20 semantic pairs checked per mode (60 pairs across light/dark/high-contrast). */
export const WCAG_SEMANTIC_PAIRS: readonly WcagPairSpec[] = [
  { fg: 'fg', bg: 'bg', minRatioX100: 450, category: 'text' },
  { fg: 'fg', bg: 'surface', minRatioX100: 450, category: 'text' },
  { fg: 'fg', bg: 'surfaceElevated', minRatioX100: 450, category: 'text' },
  { fg: 'fgMuted', bg: 'bg', minRatioX100: 450, category: 'text' },
  { fg: 'fgMuted', bg: 'surface', minRatioX100: 450, category: 'text' },
  { fg: 'fgMuted', bg: 'surfaceElevated', minRatioX100: 450, category: 'text' },
  { fg: 'accent', bg: 'bg', minRatioX100: 450, category: 'text' },
  { fg: 'accent', bg: 'surface', minRatioX100: 450, category: 'text' },
  { fg: 'accent', bg: 'accentSoft', minRatioX100: 450, category: 'text' },
  { fg: 'fg', bg: 'accentSoft', minRatioX100: 450, category: 'text' },
  { fg: 'danger', bg: 'bg', minRatioX100: 450, category: 'text' },
  { fg: 'danger', bg: 'surface', minRatioX100: 450, category: 'text' },
  { fg: 'warning', bg: 'bg', minRatioX100: 450, category: 'text' },
  { fg: 'warning', bg: 'surface', minRatioX100: 450, category: 'text' },
  { fg: 'success', bg: 'bg', minRatioX100: 450, category: 'text' },
  { fg: 'info', bg: 'bg', minRatioX100: 450, category: 'text' },
  { fg: 'border', bg: 'bg', minRatioX100: 300, category: 'ui' },
  { fg: 'border', bg: 'surface', minRatioX100: 300, category: 'ui' },
  { fg: 'divider', bg: 'bg', minRatioX100: 300, category: 'ui' },
  { fg: 'divider', bg: 'surface', minRatioX100: 300, category: 'ui' },
];

const ROLE_META: readonly (readonly [SemanticColorRole, string, string, string])[] = [
  ['bg', 'color-bg', '--agul-bg', 'bg'],
  ['surface', 'color-surface', '--agul-surface', 'surface'],
  ['surfaceElevated', 'color-surface-elevated', '--agul-surface-elevated', 'surfaceElevated'],
  ['border', 'color-border', '--agul-border', 'border'],
  ['divider', 'color-divider', '--agul-divider', 'divider'],
  ['fg', 'color-fg', '--agul-text', 'fg'],
  ['fgMuted', 'color-fg-muted', '--agul-text-muted', 'fgMuted'],
  ['accent', 'color-accent', '--agul-accent', 'accent'],
  ['accentSoft', 'color-accent-soft', '--agul-accent-soft', 'accentSoft'],
  ['danger', 'color-danger', '--agul-danger', 'danger'],
  ['warning', 'color-warning', '--agul-attention', 'warning'],
  ['success', 'color-success', '--agul-positive', 'success'],
  ['info', 'color-info', '--agul-neutral', 'info'],
];

const HEX_RE = /^#([0-9a-fA-F]{6})$/;

function clampInt(v: number, lo: number, hi: number): number {
  const n = Math.trunc(v);
  return n < lo ? lo : n > hi ? hi : n;
}

/** Parse a strict `#rrggbb` hex string into an 8-bit RGB triplet; throws on malformed input. */
export function parseHexRgb(hex: string): RgbColor {
  const m = HEX_RE.exec(hex);
  if (!m) {
    throw new RangeError(`Invalid #rrggbb hex color: ${JSON.stringify(hex)}`);
  }
  const n = parseInt(m[1]!, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Format an RGB color as canonical lowercase `#rrggbb`. */
export function rgbToHex(col: RgbColor): string {
  const r = clampInt(col.r, 0, 255).toString(16).padStart(2, '0');
  const g = clampInt(col.g, 0, 255).toString(16).padStart(2, '0');
  const b = clampInt(col.b, 0, 255).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

/**
 * Precomputed exact 256-entry WCAG 2.2 sRGB->linear lookup table (0..255 -> 0..100000),
 * encoded as exact integer second-differences (offset by `'B'`, range `-1..6`) and unpacked
 * into an immutable `Int32Array(256)` — bit-exact with `alien/design_tokens.aln`
 * (max error <= 0.5 / 100000 vs IEEE-754 across all 256 channel values, zero float drift).
 */
const SRGB_LUT_D2 =
  'CABCABCACBDCEDCECDECDECEDDDECEDEDDDEDEDDEEDDEEDDFCFDEDFDDFDEDFDEEEEDFDEFDEEEFDEEFDFDFEEEEFDFEFDFEEFEEEFEFEEFEEFEFEFEEFFEFEFEFEFFEFEFFEFFEFFFEFEGEFFEGEFFEGEFFFFFFEGEGEFGEFFGEFFGEGEGEGFFFFGEGFFFFFGFFFGFFFGFFFGFFGEHEGGEGGEHEGFGFGFGFFGGFFGFGGFFGGFGFGGFFHFFGG';

const SRGB_LUT: Int32Array = (() => {
  const lut = new Int32Array(256);
  let delta = 30;
  let val = 30;
  lut[1] = 30;
  for (let i = 0; i < SRGB_LUT_D2.length; i++) {
    delta += SRGB_LUT_D2.charCodeAt(i) - 66;
    val += delta;
    lut[i + 2] = val;
  }
  return lut;
})();

/** Deterministic exact WCAG 2.2 sRGB channel (0..255) -> linear luminance (0..100000). */
export function srgbChannelLinear100k(c: number): number {
  return SRGB_LUT[clampInt(c, 0, 255)]!;
}

/** Deterministic WCAG 2.2 relative luminance scaled by 100000 (bit-exact with `design_tokens.aln`). */
export function relativeLuminance100k(col: RgbColor | string): number {
  const rgb = typeof col === 'string' ? parseHexRgb(col) : col;
  const lr = srgbChannelLinear100k(rgb.r);
  const lg = srgbChannelLinear100k(rgb.g);
  const lb = srgbChannelLinear100k(rgb.b);
  return Math.trunc((2126 * lr + 7152 * lg + 722 * lb + 5000) / 10_000);
}

/** Deterministic WCAG 2.2 contrast ratio scaled by 100 (`450` = 4.50:1, `2100` = 21.00:1). */
export function contrastRatioX100(a: RgbColor | string, b: RgbColor | string): number {
  const la = relativeLuminance100k(a);
  const lb = relativeLuminance100k(b);
  const hi = (la >= lb ? la : lb) + 5000;
  const lo = (la <= lb ? la : lb) + 5000;
  return Math.trunc((hi * 100) / lo);
}

/** Resolve motion duration in ms, collapsing cleanly to 0 when `prefersReducedMotion` is true. */
export function resolveMotionMs(
  tier: 'fast' | 'normal' | 'slow',
  prefersReducedMotion = false,
  scales: DesignTokenScales = DESIGN_TOKEN_SCALES,
): number {
  if (prefersReducedMotion) return 0;
  if (tier === 'fast') return scales.motion.fastMs;
  if (tier === 'slow') return scales.motion.slowMs;
  return scales.motion.normalMs;
}

/** Audit a single semantic palette against all 20 WCAG 2.2 AA pairs. */
export function verifyPaletteWcag(
  palette: SemanticColorPalette,
  mode: DesignTokenMode = 'light',
): WcagAuditResult {
  const results: WcagPairResult[] = WCAG_SEMANTIC_PAIRS.map((pair) => {
    const fgHex = palette[pair.fg];
    const bgHex = palette[pair.bg];
    const ratioX100 = contrastRatioX100(fgHex, bgHex);
    return {
      ...pair,
      mode,
      fgHex,
      bgHex,
      ratioX100,
      pass: ratioX100 >= pair.minRatioX100,
    };
  });
  const failed = results.filter((r) => !r.pass).length;
  return {
    ok: failed === 0,
    total: results.length,
    passed: results.length - failed,
    failed,
    results,
  };
}

/** Audit all 3 canonical modes (light, dark, high-contrast) across 60 semantic WCAG 2.2 pairs. */
export function verifyAllPalettesWcag(
  palettes: Readonly<Record<DesignTokenMode, SemanticColorPalette>> = DESIGN_TOKEN_PALETTES,
): WcagAuditResult {
  const results: WcagPairResult[] = [];
  for (const mode of DESIGN_TOKEN_MODES) {
    results.push(...verifyPaletteWcag(palettes[mode], mode).results);
  }
  const failed = results.filter((r) => !r.pass).length;
  return {
    ok: failed === 0,
    total: results.length,
    passed: results.length - failed,
    failed,
    results,
  };
}

/** Emit Pure-Alien AlienTouch `ui_tokens.aln` (`AM_PROFILE_UI_V1`), bit-exact with `design_tokens.aln`. */
export function emitAlienTouchTokens(
  mode: DesignTokenMode = 'light',
  palettes: Readonly<Record<DesignTokenMode, SemanticColorPalette>> = DESIGN_TOKEN_PALETTES,
): string {
  const palette = palettes[mode];
  const audit = verifyPaletteWcag(palette, mode);
  if (!audit.ok) {
    throw new Error(`WCAG 2.2 contrast audit failed for ${mode}: ${audit.failed}/${audit.total} pairs failed`);
  }
  const lines = [
    `;;; ui_tokens.aln -- AM_PROFILE_UI_V1 (${mode})`,
    '(module ui_tokens',
    '  (export',
    '    color-bg color-surface color-surface-elevated color-border color-divider',
    '    color-fg color-fg-muted color-accent color-accent-soft',
    '    color-danger color-warning color-success color-info)',
  ];
  for (const [role, alnName] of ROLE_META) {
    lines.push(`  (def ${alnName} () -> str "${rgbToHex(parseHexRgb(palette[role]))}")`);
  }
  lines.push(')');
  return `${lines.join('\n')}\n`;
}

function swiftRgbArgs(hex: string): string {
  const { r, g, b } = parseHexRgb(hex);
  const f = (n: number) => (n / 255).toFixed(4);
  return `red: ${f(r)}, green: ${f(g)}, blue: ${f(b)}, alpha: 1.0`;
}

/**
 * Emit native SwiftUI design tokens for `macOS >= 14` using dynamic `NSAppearance`
 * resolution across Light, Dark, and High-Contrast system appearances + reduced-motion helper.
 */
export function emitSwiftUiTokens(
  palettes: Readonly<Record<DesignTokenMode, SemanticColorPalette>> = DESIGN_TOKEN_PALETTES,
  scales: DesignTokenScales = DESIGN_TOKEN_SCALES,
): string {
  const audit = verifyAllPalettesWcag(palettes);
  if (!audit.ok) {
    throw new Error(`WCAG 2.2 contrast audit failed: ${audit.failed}/${audit.total} pairs failed`);
  }
  const lines = [
    '// Generated by @aikitstudio/agul-desktop (SSOT: packages/desktop/alien/design_tokens.aln)',
    'import AppKit',
    'import SwiftUI',
    '',
    '@available(macOS 14.0, *)',
    'public enum AgulDesignTokens {',
    '    private static func dynamicColor(light: NSColor, dark: NSColor, highContrast: NSColor) -> Color {',
    '        Color(nsColor: NSColor(name: nil) { appearance in',
    '            let best = appearance.bestMatch(from: [',
    '                .accessibilityHighContrastDarkAqua,',
    '                .accessibilityHighContrastAqua,',
    '                .darkAqua,',
    '                .aqua,',
    '            ])',
    '            switch best {',
    '            case .accessibilityHighContrastDarkAqua, .accessibilityHighContrastAqua:',
    '                return highContrast',
    '            case .darkAqua:',
    '                return dark',
    '            default:',
    '                return light',
    '            }',
    '        })',
    '    }',
    '',
    '    public enum Colors {',
  ];
  for (const [role, , , swiftName] of ROLE_META) {
    lines.push(
      `        public static let ${swiftName} = AgulDesignTokens.dynamicColor(` +
        `light: NSColor(srgbRed: ${swiftRgbArgs(palettes.light[role]).slice(5)}), ` +
        `dark: NSColor(srgbRed: ${swiftRgbArgs(palettes.dark[role]).slice(5)}), ` +
        `highContrast: NSColor(srgbRed: ${swiftRgbArgs(palettes['high-contrast'][role]).slice(5)}))`,
    );
  }
  lines.push('    }');
  lines.push('');
  lines.push('    public enum Spacing {');
  lines.push(`        public static let xs: CGFloat = ${scales.spacing.xs}`);
  lines.push(`        public static let sm: CGFloat = ${scales.spacing.sm}`);
  lines.push(`        public static let md: CGFloat = ${scales.spacing.md}`);
  lines.push(`        public static let lg: CGFloat = ${scales.spacing.lg}`);
  lines.push(`        public static let xl: CGFloat = ${scales.spacing.xl}`);
  lines.push('    }');
  lines.push('');
  lines.push('    public enum Radii {');
  lines.push(`        public static let sm: CGFloat = ${scales.radii.sm}`);
  lines.push(`        public static let md: CGFloat = ${scales.radii.md}`);
  lines.push(`        public static let lg: CGFloat = ${scales.radii.lg}`);
  lines.push('    }');
  lines.push('');
  lines.push('    public enum Typography {');
  lines.push(`        public static let xs = Font.system(size: ${scales.typography.sizeXs})`);
  lines.push(`        public static let sm = Font.system(size: ${scales.typography.sizeSm})`);
  lines.push(`        public static let md = Font.system(size: ${scales.typography.sizeMd})`);
  lines.push(`        public static let lg = Font.system(size: ${scales.typography.sizeLg}, weight: .semibold)`);
  lines.push(`        public static let xl = Font.system(size: ${scales.typography.sizeXl}, weight: .bold)`);
  lines.push(`        public static let mono = Font.system(size: ${scales.typography.sizeSm}, design: .monospaced)`);
  lines.push('    }');
  lines.push('');
  lines.push('    public enum Motion {');
  lines.push(`        public static let fastSeconds: Double = ${(scales.motion.fastMs / 1000).toFixed(3)}`);
  lines.push(`        public static let normalSeconds: Double = ${(scales.motion.normalMs / 1000).toFixed(3)}`);
  lines.push(`        public static let slowSeconds: Double = ${(scales.motion.slowMs / 1000).toFixed(3)}`);
  lines.push('        public static func duration(_ base: Double, reduceMotion: Bool) -> Double {');
  lines.push('            reduceMotion ? 0.0 : base');
  lines.push('        }');
  lines.push('    }');
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

/** Return the `--agul-*` CSS custom property map for a single mode (zero `antd`). */
export function getAgulCssVarMap(
  mode: DesignTokenMode = 'light',
  palettes: Readonly<Record<DesignTokenMode, SemanticColorPalette>> = DESIGN_TOKEN_PALETTES,
  scales: DesignTokenScales = DESIGN_TOKEN_SCALES,
): Record<string, string> {
  const palette = palettes[mode];
  const out: Record<string, string> = {};
  for (const [role, , cssName] of ROLE_META) {
    out[cssName] = rgbToHex(parseHexRgb(palette[role]));
  }
  out['--agul-radius'] = `${scales.radii.md}px`;
  out['--agul-gap'] = `${scales.spacing.md}px`;
  out['--agul-pad'] = `${scales.spacing.md}px`;
  out['--agul-font-size'] = `${scales.typography.sizeMd}px`;
  out['--agul-font-size-sm'] = `${scales.typography.sizeSm}px`;
  out['--agul-motion-fast'] = `${scales.motion.fastMs}ms`;
  out['--agul-motion-normal'] = `${scales.motion.normalMs}ms`;
  out['--agul-motion-slow'] = `${scales.motion.slowMs}ms`;
  return out;
}

/** Emit single-mode CSS block bit-exact with `design_tokens.aln`'s `emit-css-vars`. */
export function emitCssThemeBlock(
  mode: DesignTokenMode = 'light',
  palettes: Readonly<Record<DesignTokenMode, SemanticColorPalette>> = DESIGN_TOKEN_PALETTES,
): string {
  const palette = palettes[mode];
  const audit = verifyPaletteWcag(palette, mode);
  if (!audit.ok) {
    throw new Error(`WCAG 2.2 contrast audit failed for ${mode}: ${audit.failed}/${audit.total} pairs failed`);
  }
  const lines = [`[data-agul-theme="${mode}"] {`];
  for (const [role, , cssName] of ROLE_META) {
    lines.push(`  ${cssName}: ${rgbToHex(parseHexRgb(palette[role]))};`);
  }
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

/**
 * Emit complete Web CSS stylesheet (`:root` + Light/Dark/High-Contrast selectors +
 * `@media (prefers-color-scheme: dark)`, `@media (prefers-contrast: more)`,
 * and `@media (prefers-reduced-motion: reduce)`). Zero `antd`.
 */
export function emitWebCssTokens(
  palettes: Readonly<Record<DesignTokenMode, SemanticColorPalette>> = DESIGN_TOKEN_PALETTES,
  scales: DesignTokenScales = DESIGN_TOKEN_SCALES,
): string {
  const audit = verifyAllPalettesWcag(palettes);
  if (!audit.ok) {
    throw new Error(`WCAG 2.2 contrast audit failed: ${audit.failed}/${audit.total} pairs failed`);
  }
  const fmtVars = (map: Record<string, string>, indent = '  ') =>
    Object.entries(map).map(([k, v]) => `${indent}${k}: ${v};`).join('\n');

  const lines = [
    '/* Generated by @aikitstudio/agul-desktop (SSOT: packages/desktop/alien/design_tokens.aln) */',
    ':root, [data-agul-theme="light"] {',
    fmtVars(getAgulCssVarMap('light', palettes, scales)),
    '}',
    '',
    '[data-agul-theme="dark"] {',
    fmtVars(getAgulCssVarMap('dark', palettes, scales)),
    '}',
    '',
    '[data-agul-theme="high-contrast"] {',
    fmtVars(getAgulCssVarMap('high-contrast', palettes, scales)),
    '}',
    '',
    '@media (prefers-color-scheme: dark) {',
    '  :root:not([data-agul-theme]) {',
    fmtVars(getAgulCssVarMap('dark', palettes, scales), '    '),
    '  }',
    '}',
    '',
    '@media (prefers-contrast: more) {',
    '  :root:not([data-agul-theme]) {',
    fmtVars(getAgulCssVarMap('high-contrast', palettes, scales), '    '),
    '  }',
    '}',
    '',
    '@media (prefers-reduced-motion: reduce) {',
    '  :root {',
    '    --agul-motion-fast: 0ms;',
    '    --agul-motion-normal: 0ms;',
    '    --agul-motion-slow: 0ms;',
    '  }',
    '}',
  ];
  return `${lines.join('\n')}\n`;
}
