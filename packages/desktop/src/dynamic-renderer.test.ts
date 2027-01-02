import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { emitAlienTouchDynamicApp, emitSwiftUiDynamicApp } from './dynamic-renderer';
import { emitAlienTouchDesktop, planDesktopApp, type DesktopAppSpecV2 } from './index';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(HERE, '..');
const ABI_HEADER = resolve(PKG_ROOT, 'native/agul_leaf_abi.h');

function buildReferenceAdeSpec(): DesktopAppSpecV2 {
  const v1 = planDesktopApp({
    id: 'alien-ade',
    title: 'Alien Harness ADE',
    capabilities: ['chat', 'codegraph', 'approvals'],
  });
  return {
    ...v1,
    specVersion: 2,
    actions: ['chat.send', 'approval.approve', 'approval.deny', 'diff.apply'],
    components: [
      {
        id: 'workspace-root',
        kind: 'split',
        children: [
          {
            id: 'sidebar-files',
            kind: 'file-tree',
            stateBinding: '/workspace/files',
            virtualize: { enabled: true, rowHeight: 24, overscan: 8 },
          },
          {
            id: 'center-stack',
            kind: 'stack',
            children: [
              {
                id: 'chat-feed',
                kind: 'virtual-list',
                stateBinding: '/session/messages',
                virtualize: { enabled: true, rowHeight: 64, overscan: 8 },
                children: [
                  { id: 'msg-md', kind: 'markdown', stateBinding: '/session/active/markdown' },
                  { id: 'msg-diff', kind: 'code-diff', stateBinding: '/session/active/diff' },
                  { id: 'msg-tool', kind: 'tool-call-card', stateBinding: '/session/active/tool' },
                ],
              },
              {
                id: 'approval-box',
                kind: 'approval-card',
                stateBinding: '/approvals/pending',
                actionId: 'approval.approve',
                when: {
                  op: 'and',
                  args: [
                    { op: 'exists', path: '/approvals/pending' },
                    { op: 'gt', path: '/approvals/count', value: 0 },
                  ],
                },
              },
              {
                id: 'send-btn',
                kind: 'button',
                actionId: 'chat.send',
                props: { label: 'Send' },
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('@aikitstudio/agul-desktop/dynamic-renderer (Issue #188)', () => {
  it('keeps v1 emitAlienTouchDesktop backwards-compatible and emits valid importable AM_PROFILE_UI_V1 dynamic app', () => {
    const spec = buildReferenceAdeSpec();

    // v1 untouched
    const v1Out = emitAlienTouchDesktop(spec);
    expect(v1Out).toContain('(module agul_desktop.alien_ade');

    // v2 dynamic app
    const aln = emitAlienTouchDynamicApp(spec);
    expect(aln).toContain('(module agul_dynamic_alien_ade');
    expect(aln).toContain('(export\n    app-title app-target transport-command spec-version');
    expect(aln).toContain('(def spec-version () -> i64 2)');
    expect(aln).toContain('(def node-count () -> i64 9)');
    expect(aln).toContain('(def fallback-kind-for ((kind str)) -> str');
    // Strictly 7-bit ASCII
    for (let i = 0; i < aln.length; i += 1) {
      expect(aln.charCodeAt(i)).toBeLessThan(128);
    }

    // Live Alien --caps none check + real (import agul_dynamic_alien_ade :as app) execution + byte-for-byte parity
    const alienCheck = spawnSync('alien', ['--version'], { encoding: 'utf8' });
    const alienRunCheck = spawnSync('alien-run', ['--version'], { encoding: 'utf8' });
    if (alienCheck.status === 0 && alienRunCheck.status === 0) {
      const dir = mkdtempSync(join(tmpdir(), 'agul-dyn-aln-'));
      try {
        const modFile = join(dir, 'agul_dynamic_alien_ade.aln');
        writeFileSync(modFile, aln, 'utf8');
        const chk = spawnSync('alien', ['--check-only', '--strict-types', '--caps', 'none', '--file', modFile], {
          encoding: 'utf8',
        });
        expect(chk.stderr).toBe('');
        expect(chk.status).toBe(0);

        const caller = join(dir, 'caller.aln');
        writeFileSync(
          caller,
          `(import agul_dynamic_alien_ade :as app)\n` +
            `(def xa-cli-main () -> i64 !io\n` +
            `  (if (and (fx= (app/spec-version) 2)\n` +
            `           (fx= (app/node-count) 9)\n` +
            `           (equal (app/node-kind-by-idx 3) "virtual-list")\n` +
            `           (equal (app/node-action-by-idx 8) "chat.send")\n` +
            `           (equal (app/node-when-op-by-idx 7) "and")\n` +
            `           (equal (app/node-when-path-by-idx 7) "")\n` +
            `           (equal (app/fallback-kind-for "markdown") "markdown")\n` +
            `           (equal (app/fallback-kind-for "webview") "callout"))\n` +
            `    0 1))\n`,
          'utf8',
        );
        const runRes = spawnSync('alien-run', ['--no-cache', '--strict-types', '--lib-dir', dir, caller], {
          encoding: 'utf8',
        });
        expect(runRes.status).toBe(0);

        // Byte-for-byte parity between Pure-Alien dynamic_emitter.aln and TS emitAlienTouchDynamicApp
        // Including non-ASCII UTF-8 strings (Latin é, CJK 日本語, emoji 🚀) and when predicates!
        const utf8Title = 'Café 日本語 🚀 ~tilde';
        const smallSpec: DesktopAppSpecV2 = {
          ...spec,
          id: 'Parity-App',
          title: utf8Title,
          target: 'alien-touch-macos',
          panes: [
            { id: 'files', title: 'Files ~126', kind: 'file-tree', region: 'left', minWidth: 220, minHeight: 120, closable: true },
          ],
          layout: { type: 'leaf', paneId: 'files' },
          keybindings: [{ id: 'k1', chord: 'Mod+K', action: 'palette.toggle', scope: 'global' }],
          menuBar: [],
          statusBar: [],
          actions: ['chat.send'],
          components: [
            {
              id: 'root',
              kind: 'stack',
              children: [
                {
                  id: 'btn',
                  kind: 'button',
                  actionId: 'chat.send',
                  when: { op: 'not-empty', path: '/composer/text' },
                },
              ],
            },
          ],
        };
        const tsEmitted = emitAlienTouchDynamicApp(smallSpec);
        expect(tsEmitted).toContain('~tilde');
        const parityDriver = join(dir, 'parity.aln');
        writeFileSync(
          parityDriver,
          `(import desktop_ir :as dir)\n` +
            `(import surface_planner :as sp)\n` +
            `(import component_ir :as cir)\n` +
            `(import dynamic_emitter :as de)\n` +
            `(def xa-cli-main () -> i64 !io\n` +
            `  (let ((out (de/emit-alientouch-dynamic-app "Parity-App" "${utf8Title}" "alien-touch-macos"\n` +
            `               "${smallSpec.transport.command}"\n` +
            `               (list (sp/make-desktoppane "files" "Files ~126" 'file-tree 0 220 120))\n` +
            `               (list (dir/make-keybind 'global "Mod+K" "palette.toggle"))\n` +
            `               (list (cir/make-componentnode "root" "stack" -1 1 "" "" "" "" nil 0 0)\n` +
            `                     (cir/make-componentnode "btn" "button" 0 2 "" "chat.send" "not-empty" "/composer/text" nil 0 0))\n` +
            `               (list "chat.send"))))\n` +
            `    (progn (print out) 0)))\n`,
          'utf8',
        );
        const alienDir = resolve(PKG_ROOT, 'alien');
        const parityRes = spawnSync(
          'alien-run',
          ['--no-cache', '--strict-types', '--lib-dir', alienDir, parityDriver],
          { encoding: 'utf8' },
        );
        expect(parityRes.status).toBe(0);
        // `print` appends one trailing newline beyond the module's own trailing newline
        expect(parityRes.stdout.slice(0, -1)).toBe(tsEmitted);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    // Fail-closed on invalid spec / unknown kind / proto binding
    expect(() =>
      emitAlienTouchDynamicApp({
        ...spec,
        components: [{ id: 'x', kind: 'webview' as never }],
      }),
    ).toThrow(/unknown-kind/);
    expect(() =>
      emitAlienTouchDynamicApp({
        ...spec,
        components: [{ id: 'x', kind: 'markdown', stateBinding: '/__proto__/bad' }],
      }),
    ).toThrow(/unsafe-state-binding/);
  });

  it('emits zero-WebView SwiftUI (macOS >= 14) AGULDynamicView and compiles cleanly when swiftc is available', () => {
    const spec = buildReferenceAdeSpec();
    const swift = emitSwiftUiDynamicApp(spec);

    expect(swift).toContain('import SwiftUI');
    expect(swift).toContain('@available(macOS 14.0, *)');
    expect(swift).toContain('public enum AgulDesignTokens');
    expect(swift).toContain('public struct AGULDynamicView: View');
    expect(swift).toContain('public indirect enum AgulWhenPredicate');
    expect(swift).toContain('public static func evalWhen(');
    expect(swift).toContain('.and([.exists(path: "/approvals/pending"), .gt(path: "/approvals/count", value: .number(0))])');
    expect(swift).toContain('public struct AgulCustomComponentRegistry');
    expect(swift).toContain('public struct AgulFallbackNodeView: View');
    expect(swift).toContain('public enum AgulGeneratedAppSpec');
    expect(swift).not.toContain('WKWebView');
    expect(swift).not.toContain('WebKit');

    // P0 Swift code injection regression: malformed virtualize.rowHeight (even with enabled: false) MUST throw
    expect(() =>
      emitSwiftUiDynamicApp({
        ...spec,
        components: [
          {
            id: 'inject-node',
            kind: 'virtual-list',
            virtualize: { enabled: false, rowHeight: '44); fatalError("pwned")' as unknown as number },
          },
        ],
      }),
    ).toThrow(/invalid-virtualize/);
    expect(() =>
      emitSwiftUiDynamicApp({
        ...spec,
        components: [
          {
            id: 'inject-node-on',
            kind: 'virtual-list',
            virtualize: { enabled: true, rowHeight: '44, children: [])//injected' as unknown as number },
          },
        ],
      }),
    ).toThrow(/invalid-virtualize/);

    const swiftcCheck = spawnSync('swiftc', ['--version'], { encoding: 'utf8' });
    if (swiftcCheck.status === 0 && process.platform === 'darwin') {
      const dir = mkdtempSync(join(tmpdir(), 'agul-swift-check-'));
      try {
        const swiftFile = join(dir, 'AGULDynamicView.swift');
        writeFileSync(swiftFile, swift, 'utf8');
        const res = spawnSync('swiftc', ['-swift-version', '6', '-typecheck', '-parse-as-library', swiftFile], {
          encoding: 'utf8',
        });
        expect(res.stderr).toBe('');
        expect(res.status).toBe(0);

        // Hostile control-char + NUL + DEL + U+2028/U+2029 + interpolation escape test under Swift 6
        const hostileTitle = 'Evil\x00\x07\x1b\x7f\u2028\u2029\\(1+1)"quote\n\r\t';
        const hostileSwift = emitSwiftUiDynamicApp({
          ...spec,
          title: hostileTitle,
          components: [{ id: 'h1', kind: 'callout', props: { title: hostileTitle } }],
        });
        expect(hostileSwift).toContain('\\u{0}\\u{7}\\u{1B}\\u{7F}\\u{2028}\\u{2029}\\\\(1+1)\\"quote\\n\\r\\t');
        const hostileFile = join(dir, 'HostileAGULDynamicView.swift');
        writeFileSync(hostileFile, hostileSwift, 'utf8');
        const hostileRes = spawnSync(
          'swiftc',
          ['-swift-version', '6', '-typecheck', '-parse-as-library', hostileFile],
          { encoding: 'utf8' },
        );
        expect(hostileRes.stderr).toBe('');
        expect(hostileRes.status).toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('ships a clean C11-valid Pure-Alien leaf C-ABI header matching packages/markdown/alien/markdown_scanner.aln', () => {
    const header = readFileSync(ABI_HEADER, 'utf8');
    expect(header).toContain('md_state_init');
    expect(header).toContain('md_scan_chunk');
    expect(header).toContain('AGUL_MD_MAX_LINE_BYTES');
    expect(header).toContain('AGUL_MD_MAX_NEST_DEPTH');
    expect(header).not.toContain(`/${'Users/'}`);

    const ccCheck = spawnSync('cc', ['--version'], { encoding: 'utf8' });
    if (ccCheck.status === 0) {
      const dir = mkdtempSync(join(tmpdir(), 'agul-c-abi-'));
      try {
        const cFile = join(dir, 'abi_smoke.c');
        writeFileSync(
          cFile,
          `#include "${ABI_HEADER}"\n` +
            `int main(void) {\n` +
            `  AgulMdScannerState st = {0, 0, 0, 0, 0};\n` +
            `  AgulMdLineRecord rec = {1 | (4 << 8), AGUL_MD_KIND_HEADING | (2 << 8), 0, 10};\n` +
            `  if (agul_md_record_flags(rec) != AGUL_MD_FLAG_COMPLETE) return 1;\n` +
            `  if (agul_md_record_strip_off(rec) != 4) return 2;\n` +
            `  if (agul_md_record_kind(rec) != AGUL_MD_KIND_HEADING) return 3;\n` +
            `  if (agul_md_record_meta(rec) != 2) return 4;\n` +
            `  (void)st;\n` +
            `  return 0;\n` +
            `}\n`,
          'utf8',
        );
        const binFile = join(dir, 'abi_smoke');
        execFileSync('cc', ['-std=c11', '-Wall', '-Wextra', '-Werror', cFile, '-o', binFile]);
        execFileSync(binFile);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});
