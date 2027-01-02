import { describe, expect, it } from 'vite-plus/test';
import {
  contrastRatioX100,
  DESIGN_TOKEN_MODES,
  DESIGN_TOKEN_PALETTES,
  DESIGN_TOKEN_SCALES,
  emitAlienTouchTokens,
  emitCssThemeBlock,
  emitSwiftUiTokens,
  emitWebCssTokens,
  getAgulCssVarMap,
  parseHexRgb,
  relativeLuminance100k,
  resolveMotionMs,
  rgbToHex,
  srgbChannelLinear100k,
  verifyAllPalettesWcag,
  verifyPaletteWcag,
} from './design-tokens';

function exactIeeeWcagRatio(hexA: string, hexB: string): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  const la = 0.2126 * lin(a.r) + 0.7152 * lin(a.g) + 0.0722 * lin(a.b);
  const lb = 0.2126 * lin(b.r) + 0.7152 * lin(b.g) + 0.0722 * lin(b.b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe('design-tokens: deterministic integer fixed-point WCAG 2.2 engine', () => {
  it('matches Pure-Alien design_tokens.aln fixed-point checkpoints bit-for-bit', () => {
    expect(srgbChannelLinear100k(-5)).toBe(0);
    expect(srgbChannelLinear100k(0)).toBe(0);
    expect(srgbChannelLinear100k(1)).toBe(30);
    expect(srgbChannelLinear100k(10)).toBe(304);
    expect(srgbChannelLinear100k(11)).toBe(335);
    expect(srgbChannelLinear100k(128)).toBe(21586);
    expect(srgbChannelLinear100k(200)).toBe(57758);
    expect(srgbChannelLinear100k(255)).toBe(100000);
    expect(srgbChannelLinear100k(300)).toBe(100000);

    // Exact 256-entry WCAG 2.2 LUT verification: max error <= 0.5 / 100000 across ALL 0..255 values
    for (let c = 0; c <= 255; c += 1) {
      const s = c / 255;
      const exact = (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4) * 100_000;
      expect(Math.abs(srgbChannelLinear100k(c) - exact)).toBeLessThanOrEqual(0.5);
    }

    expect(relativeLuminance100k('#000000')).toBe(0);
    expect(relativeLuminance100k('#ffffff')).toBe(100000);
    expect(relativeLuminance100k('#ff0000')).toBe(21260);
    expect(relativeLuminance100k('#00ff00')).toBe(71520);
    expect(relativeLuminance100k('#0000ff')).toBe(7220);
    expect(relativeLuminance100k({ r: 100, g: 150, b: 200 })).toBe(28692);

    expect(contrastRatioX100('#000000', '#ffffff')).toBe(2100);
    expect(contrastRatioX100('#ffffff', '#000000')).toBe(2100);
    expect(contrastRatioX100('#ffffff', '#ffffff')).toBe(100);
  });

  it('passes all 60/60 WCAG 2.2 AA pairs across light, dark, and high-contrast (fixed-point & IEEE-754)', () => {
    const audit = verifyAllPalettesWcag();
    expect(audit.ok).toBe(true);
    expect(audit.total).toBe(60);
    expect(audit.passed).toBe(60);
    expect(audit.failed).toBe(0);

    for (const row of audit.results) {
      expect(row.pass).toBe(true);
      const ieee = exactIeeeWcagRatio(row.fgHex, row.bgHex);
      expect(ieee * 100).toBeGreaterThanOrEqual(row.minRatioX100);
    }

    // High-contrast primary text & accent also satisfy WCAG AAA (>= 7.00:1)
    const hc = DESIGN_TOKEN_PALETTES['high-contrast'];
    expect(contrastRatioX100(hc.fg, hc.bg)).toBeGreaterThanOrEqual(700);
    expect(contrastRatioX100(hc.fgMuted, hc.bg)).toBeGreaterThanOrEqual(700);
    expect(contrastRatioX100(hc.accent, hc.bg)).toBeGreaterThanOrEqual(700);
  });

  it('fails closed on palettes violating < 4.5:1 text or < 3:1 UI chrome', () => {
    const badPalette = { ...DESIGN_TOKEN_PALETTES.light, fg: '#cccccc', border: '#e5e7eb' };
    const audit = verifyPaletteWcag(badPalette, 'light');
    expect(audit.ok).toBe(false);
    expect(audit.failed).toBeGreaterThanOrEqual(6);

    expect(() => emitAlienTouchTokens('light', { ...DESIGN_TOKEN_PALETTES, light: badPalette })).toThrow(/WCAG 2\.2/);
    expect(() => emitSwiftUiTokens({ ...DESIGN_TOKEN_PALETTES, light: badPalette })).toThrow(/WCAG 2\.2/);
    expect(() => emitWebCssTokens({ ...DESIGN_TOKEN_PALETTES, light: badPalette })).toThrow(/WCAG 2\.2/);
  });

  it('rejects malformed hex colors fail-closed', () => {
    expect(() => parseHexRgb('#fff')).toThrow(RangeError);
    expect(() => parseHexRgb('javascript:alert(1)')).toThrow(RangeError);
    expect(() => parseHexRgb('#gggggg')).toThrow(RangeError);
    expect(rgbToHex({ r: -1, g: 10, b: 300 })).toBe('#000aff');
  });

  it('collapses motion durations to 0ms under prefers-reduced-motion', () => {
    expect(resolveMotionMs('fast', false)).toBe(DESIGN_TOKEN_SCALES.motion.fastMs);
    expect(resolveMotionMs('normal', false)).toBe(DESIGN_TOKEN_SCALES.motion.normalMs);
    expect(resolveMotionMs('slow', false)).toBe(DESIGN_TOKEN_SCALES.motion.slowMs);
    expect(resolveMotionMs('fast', true)).toBe(0);
    expect(resolveMotionMs('normal', true)).toBe(0);
    expect(resolveMotionMs('slow', true)).toBe(0);
  });
});

describe('design-tokens: deterministic multi-target emitters (AlienTouch + SwiftUI + CSS)', () => {
  it('emits deterministic AlienTouch ui_tokens.aln (AM_PROFILE_UI_V1) matching design_tokens.aln', () => {
    for (const mode of DESIGN_TOKEN_MODES) {
      const a = emitAlienTouchTokens(mode);
      const b = emitAlienTouchTokens(mode);
      expect(a).toBe(b);
      expect(a).toContain(`;;; ui_tokens.aln -- AM_PROFILE_UI_V1 (${mode})`);
      expect(a).toContain('(module ui_tokens');
      expect(a).toContain('(export');
      expect(a).toContain('color-bg color-surface color-surface-elevated color-border color-divider');
      expect(a).toContain(`(def color-bg () -> str "${DESIGN_TOKEN_PALETTES[mode].bg}")`);
      expect(a).toContain(`(def color-accent () -> str "${DESIGN_TOKEN_PALETTES[mode].accent}")`);
    }
  });

  it('emits deterministic SwiftUI macOS >= 14 dynamic NSAppearance tokens', () => {
    const swift = emitSwiftUiTokens();
    expect(swift).toBe(emitSwiftUiTokens());
    expect(swift).toContain('@available(macOS 14.0, *)');
    expect(swift).toContain('public enum AgulDesignTokens');
    expect(swift).toContain('.accessibilityHighContrastDarkAqua');
    expect(swift).toContain('.darkAqua');
    expect(swift).toContain('public static let surfaceElevated');
    expect(swift).toContain('reduceMotion ? 0.0 : base');
  });

  it('emits deterministic Web CSS custom properties matching @aikitstudio/agul-react/primitives with 0 antd', () => {
    const css = emitWebCssTokens();
    expect(css).toBe(emitWebCssTokens());
    expect(css).toContain(':root, [data-agul-theme="light"]');
    expect(css).toContain('[data-agul-theme="dark"]');
    expect(css).toContain('[data-agul-theme="high-contrast"]');
    expect(css).toContain('@media (prefers-color-scheme: dark)');
    expect(css).toContain('@media (prefers-contrast: more)');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('--agul-motion-normal: 0ms;');
    expect(css).not.toMatch(/\bantd\b|@ant-design/);

    // Verify exact CSS block parity with Pure-Alien emit-css-vars
    for (const mode of DESIGN_TOKEN_MODES) {
      const blk = emitCssThemeBlock(mode);
      expect(blk).toContain(`[data-agul-theme="${mode}"] {`);
      expect(blk).toContain(`--agul-bg: ${DESIGN_TOKEN_PALETTES[mode].bg};`);
      expect(blk).toContain(`--agul-text: ${DESIGN_TOKEN_PALETTES[mode].fg};`);
      const map = getAgulCssVarMap(mode);
      expect(map['--agul-bg']).toBe(DESIGN_TOKEN_PALETTES[mode].bg);
      expect(map['--agul-text']).toBe(DESIGN_TOKEN_PALETTES[mode].fg);
      expect(map['--agul-accent']).toBe(DESIGN_TOKEN_PALETTES[mode].accent);
      expect(map['--agul-danger']).toBe(DESIGN_TOKEN_PALETTES[mode].danger);
      expect(map['--agul-attention']).toBe(DESIGN_TOKEN_PALETTES[mode].warning);
      expect(map['--agul-positive']).toBe(DESIGN_TOKEN_PALETTES[mode].success);
      expect(map['--agul-neutral']).toBe(DESIGN_TOKEN_PALETTES[mode].info);
    }
  });
});
