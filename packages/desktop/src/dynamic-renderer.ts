/**
 * Native AlienTouch (AM_PROFILE_UI_V1) & SwiftUI (macOS >= 14) dynamic renderers
 * for `DesktopAppSpecV2` + `ComponentNodeSpec` + `design-tokens`.
 *
 * Subpath export: `@aikitstudio/agul-desktop/dynamic-renderer`
 * Zero WebView / zero Chromium / zero Node runtime in generated native outputs.
 */

import {
  classifyComponentKind,
  flattenComponentTree,
  validateDesktopSpecV2,
  type ComponentNodeSpec,
  type ComponentPropScalar,
  type DesktopAppSpecV2,
  type FlattenedComponentNode,
  type WhenPredicate,
} from './component-ir';
import { emitSwiftUiTokens } from './design-tokens';
import { normalizeChord } from './planner';
import type { DockRegion } from './types';

const UTF8_ENCODER = new TextEncoder();

/** Iterates UTF-8 bytes matching Pure-Alien `(byte s i)` byte-for-byte on ASCII, Latin, CJK & emoji. */
function escapeAlnStr(s: string): string {
  const bytes = UTF8_ENCODER.encode(s);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    if (b === 92 || b === 34) {
      out += '\\' + String.fromCharCode(b);
    } else if (b < 32 || b > 126) {
      out += ' ';
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

function escapeSwiftStr(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code === 92 /* \ */) {
      out += '\\\\';
    } else if (code === 34 /* " */) {
      out += '\\"';
    } else if (code === 10 /* \n */) {
      out += '\\n';
    } else if (code === 13 /* \r */) {
      out += '\\r';
    } else if (code === 9 /* \t */) {
      out += '\\t';
    } else if (code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029) {
      out += `\\u{${code.toString(16).toUpperCase()}}`;
    } else if (code >= 0xd800 && code <= 0xdfff) {
      // Preserve valid surrogate pairs; replace lone surrogates with U+FFFD for strict Swift 6 UTF-8 safety
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
        out += s[i]! + s[i + 1]!;
        i += 1;
      } else {
        out += '\\u{FFFD}';
      }
    } else {
      out += s[i]!;
    }
  }
  return out;
}

function safeModuleIdent(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const b = raw.charCodeAt(i);
    if (b >= 65 && b <= 90) out += String.fromCharCode(b + 32);
    else if ((b >= 97 && b <= 122) || (b >= 48 && b <= 57) || b === 95) out += raw[i]!;
    else out += '_';
  }
  let lo = 0;
  let hi = out.length;
  while (lo < hi && out.charCodeAt(lo) === 95) lo += 1;
  while (hi > lo && out.charCodeAt(hi - 1) === 95) hi -= 1;
  const trimmed = out.slice(lo, hi);
  return trimmed.length > 0 ? trimmed : 'agul_desktop_app';
}

function regionCode(r: DockRegion): number {
  switch (r) {
    case 'left': return 0;
    case 'center': return 1;
    case 'right': return 2;
    case 'bottom': return 3;
    case 'modal': return 4;
  }
}

function resolveValidatedSpec(
  spec: DesktopAppSpecV2,
  nodes?: readonly ComponentNodeSpec[],
): { merged: DesktopAppSpecV2; flat: FlattenedComponentNode[] } {
  const merged: DesktopAppSpecV2 = nodes !== undefined ? { ...spec, specVersion: 2, components: nodes } : spec;
  const issues = validateDesktopSpecV2(merged);
  if (issues.length > 0) {
    const first = issues[0]!;
    throw new Error(`Invalid DesktopAppSpecV2 (${first.code}) at ${first.path}: ${first.message}`);
  }
  return {
    merged,
    flat: flattenComponentTree(merged.components ?? []),
  };
}

/**
 * Emit a directly importable Pure-Alien (`--strict-types --caps none`, `AM_PROFILE_UI_V1`)
 * dynamic app module matching `packages/desktop/alien/dynamic_emitter.aln` byte-for-byte.
 */
export function emitAlienTouchDynamicApp(
  spec: DesktopAppSpecV2,
  nodes?: readonly ComponentNodeSpec[],
): string {
  const { merged, flat } = resolveValidatedSpec(spec, nodes);
  const mod = safeModuleIdent(merged.id);

  const paneTitles = merged.panes
    .map((p, i) => `      ((fx= idx ${i}) "${escapeAlnStr(p.title)}")\n`)
    .join('');
  const paneRegions = merged.panes
    .map((p, i) => `      ((fx= idx ${i}) ${regionCode(p.region)})\n`)
    .join('');
  const paneKinds = merged.panes
    .map((p, i) => `      ((fx= idx ${i}) '${p.kind})\n`)
    .join('');

  const nodeIds = flat.map((n, i) => `      ((fx= idx ${i}) "${escapeAlnStr(n.id)}")\n`).join('');
  const nodeKinds = flat.map((n, i) => `      ((fx= idx ${i}) "${escapeAlnStr(n.kind)}")\n`).join('');
  const nodeCats = flat.map((n, i) => `      ((fx= idx ${i}) '${classifyComponentKind(n.kind)})\n`).join('');
  const nodeParents = flat.map((n, i) => `      ((fx= idx ${i}) ${n.parentIdx})\n`).join('');
  const nodeDepths = flat.map((n, i) => `      ((fx= idx ${i}) ${n.depth})\n`).join('');
  const nodeBindings = flat.map((n, i) => `      ((fx= idx ${i}) "${escapeAlnStr(n.stateBinding)}")\n`).join('');
  const nodeActions = flat.map((n, i) => `      ((fx= idx ${i}) "${escapeAlnStr(n.actionId)}")\n`).join('');
  const nodeWhenOps = flat.map((n, i) => `      ((fx= idx ${i}) "${escapeAlnStr(n.whenOp)}")\n`).join('');
  const nodeWhenPaths = flat.map((n, i) => `      ((fx= idx ${i}) "${escapeAlnStr(n.whenPath)}")\n`).join('');
  const keybinds = merged.keybindings
    .map((kb) => `      ((equal chord "${escapeAlnStr(normalizeChord(kb.chord))}") "${escapeAlnStr(kb.action)}")\n`)
    .join('');

  return (
    `;;; Generated by @aikitstudio/agul-desktop (AM_PROFILE_UI_V1, macOS>=14)\n` +
    `;;; Pure-Alien (--strict-types --caps none) dynamic desktop app descriptor.\n\n` +
    `(module agul_dynamic_${mod}\n` +
    `  (export\n` +
    `    app-title app-target transport-command spec-version\n` +
    `    pane-count keybind-count node-count\n` +
    `    pane-title-by-idx pane-region-by-idx pane-kind-by-idx\n` +
    `    node-id-by-idx node-kind-by-idx node-category-by-idx\n` +
    `    node-parent-by-idx node-depth-by-idx node-binding-by-idx\n` +
    `    node-action-by-idx node-when-op-by-idx node-when-path-by-idx\n` +
    `    resolve-keybind-action fallback-kind-for)\n\n` +
    `  (def app-title () -> str "${escapeAlnStr(merged.title)}")\n` +
    `  (def app-target () -> str "${escapeAlnStr(merged.target)}")\n` +
    `  (def transport-command () -> str "${escapeAlnStr(merged.transport.command)}")\n` +
    `  (def spec-version () -> i64 2)\n` +
    `  (def pane-count () -> i64 ${merged.panes.length})\n` +
    `  (def keybind-count () -> i64 ${merged.keybindings.length})\n` +
    `  (def node-count () -> i64 ${flat.length})\n\n` +
    `  (def pane-title-by-idx ((idx i64)) -> str\n` +
    `    (cond\n${paneTitles}      (t "")))\n\n` +
    `  (def pane-region-by-idx ((idx i64)) -> i64\n` +
    `    (cond\n${paneRegions}      (t -1)))\n\n` +
    `  (def pane-kind-by-idx ((idx i64)) -> sym\n` +
    `    (cond\n${paneKinds}      (t 'unknown)))\n\n` +
    `  (def node-id-by-idx ((idx i64)) -> str\n` +
    `    (cond\n${nodeIds}      (t "")))\n\n` +
    `  (def node-kind-by-idx ((idx i64)) -> str\n` +
    `    (cond\n${nodeKinds}      (t "callout")))\n\n` +
    `  (def node-category-by-idx ((idx i64)) -> sym\n` +
    `    (cond\n${nodeCats}      (t 'data)))\n\n` +
    `  (def node-parent-by-idx ((idx i64)) -> i64\n` +
    `    (cond\n${nodeParents}      (t -1)))\n\n` +
    `  (def node-depth-by-idx ((idx i64)) -> i64\n` +
    `    (cond\n${nodeDepths}      (t 0)))\n\n` +
    `  (def node-binding-by-idx ((idx i64)) -> str\n` +
    `    (cond\n${nodeBindings}      (t "")))\n\n` +
    `  (def node-action-by-idx ((idx i64)) -> str\n` +
    `    (cond\n${nodeActions}      (t "")))\n\n` +
    `  (def node-when-op-by-idx ((idx i64)) -> str\n` +
    `    (cond\n${nodeWhenOps}      (t "")))\n\n` +
    `  (def node-when-path-by-idx ((idx i64)) -> str\n` +
    `    (cond\n${nodeWhenPaths}      (t "")))\n\n` +
    `  (def resolve-keybind-action ((chord str)) -> str\n` +
    `    (cond\n${keybinds}      (t "")))\n\n` +
    `  (def fallback-kind-for ((kind str)) -> str\n` +
    `    (if (or (equal kind "stack") (equal kind "split") (equal kind "tabs")\n` +
    `            (equal kind "scroll") (equal kind "virtual-list")\n` +
    `            (equal kind "markdown") (equal kind "code-diff")\n` +
    `            (equal kind "tool-call-card") (equal kind "approval-card")\n` +
    `            (equal kind "thought-chain") (equal kind "action-card")\n` +
    `            (equal kind "deliverable-list") (equal kind "terminal-view")\n` +
    `            (equal kind "file-tree") (equal kind "codegraph-view")\n` +
    `            (equal kind "table") (equal kind "form") (equal kind "field")\n` +
    `            (equal kind "callout") (equal kind "badge") (equal kind "button")\n` +
    `            (equal kind "prompt-chips") (equal kind "status-bar"))\n` +
    `      kind\n` +
    `      "callout")))\n`
  );
}

export interface SwiftUiDynamicAppOptions {
  /** Include generated `AgulDesignTokens` enum in output so the Swift file compiles standalone (default: true). */
  readonly includeTokens?: boolean;
  /** Optional Swift enum name for the generated static app spec (default: `AgulGeneratedAppSpec`). */
  readonly specTypeName?: string;
}

function serializeSwiftScalar(v: ComponentPropScalar): string {
  if (v === null) return '.null';
  if (typeof v === 'boolean') return `.bool(${v ? 'true' : 'false'})`;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new RangeError('Non-finite number in when predicate');
    return `.number(${v})`;
  }
  return `.string("${escapeSwiftStr(v)}")`;
}

function serializeSwiftWhen(pred: WhenPredicate): string {
  switch (pred.op) {
    case 'exists':
      return `.exists(path: "${escapeSwiftStr(pred.path)}")`;
    case 'not-empty':
      return `.notEmpty(path: "${escapeSwiftStr(pred.path)}")`;
    case 'eq':
      return `.eq(path: "${escapeSwiftStr(pred.path)}", value: ${serializeSwiftScalar(pred.value)})`;
    case 'neq':
      return `.neq(path: "${escapeSwiftStr(pred.path)}", value: ${serializeSwiftScalar(pred.value)})`;
    case 'gt':
      return `.gt(path: "${escapeSwiftStr(pred.path)}", value: ${serializeSwiftScalar(pred.value)})`;
    case 'gte':
      return `.gte(path: "${escapeSwiftStr(pred.path)}", value: ${serializeSwiftScalar(pred.value)})`;
    case 'lt':
      return `.lt(path: "${escapeSwiftStr(pred.path)}", value: ${serializeSwiftScalar(pred.value)})`;
    case 'lte':
      return `.lte(path: "${escapeSwiftStr(pred.path)}", value: ${serializeSwiftScalar(pred.value)})`;
    case 'not':
      return `.not(${serializeSwiftWhen(pred.arg)})`;
    case 'and':
      return `.and([${pred.args.map(serializeSwiftWhen).join(', ')}])`;
    case 'or':
      return `.or([${pred.args.map(serializeSwiftWhen).join(', ')}])`;
  }
}

function serializeSwiftNode(node: ComponentNodeSpec, indent: string): string {
  const titleProp =
    typeof node.props?.title === 'string'
      ? node.props.title
      : typeof node.props?.label === 'string'
        ? node.props.label
        : node.id;
  const binding = node.stateBinding ?? '';
  const action = node.actionId ?? '';
  const virt = node.virtualize?.enabled === true ? 'true' : 'false';
  let rowH = 44;
  if (node.virtualize !== undefined) {
    const rawRowH = node.virtualize.rowHeight;
    const rawOver = node.virtualize.overscan ?? 0;
    if (
      typeof rawRowH !== 'number' ||
      !Number.isInteger(rawRowH) ||
      rawRowH < 16 ||
      rawRowH > 512 ||
      typeof rawOver !== 'number' ||
      !Number.isInteger(rawOver) ||
      rawOver < 0 ||
      rawOver > 64
    ) {
      throw new RangeError(`Invalid virtualize bounds on node "${node.id}"`);
    }
    rowH = rawRowH;
  }
  const whenLiteral = node.when ? serializeSwiftWhen(node.when) : 'nil';
  const children = node.children ?? [];
  const childrenLiteral =
    children.length === 0
      ? '[]'
      : `[\n${children.map((c) => serializeSwiftNode(c, `${indent}    `)).join(',\n')}\n${indent}]`;
  return (
    `${indent}AgulDynamicNode(\n` +
    `${indent}    id: "${escapeSwiftStr(node.id)}",\n` +
    `${indent}    kind: "${escapeSwiftStr(node.kind)}",\n` +
    `${indent}    title: "${escapeSwiftStr(titleProp)}",\n` +
    `${indent}    stateBinding: "${escapeSwiftStr(binding)}",\n` +
    `${indent}    actionId: "${escapeSwiftStr(action)}",\n` +
    `${indent}    when: ${whenLiteral},\n` +
    `${indent}    virtualize: ${virt},\n` +
    `${indent}    rowHeight: ${rowH},\n` +
    `${indent}    children: ${childrenLiteral}\n` +
    `${indent})`
  );
}

/**
 * Emit a zero-WebView Swift 6 / SwiftUI (`macOS >= 14`) dynamic renderer (`AGULDynamicView`)
 * binding a validated `DesktopAppSpecV2` + `AgulDesignTokens` + allowlisted custom component
 * registry with safe fallback rendering for unknown/future node kinds.
 */
export function emitSwiftUiDynamicApp(
  spec: DesktopAppSpecV2,
  nodes?: readonly ComponentNodeSpec[],
  options: SwiftUiDynamicAppOptions = {},
): string {
  const { merged } = resolveValidatedSpec(spec, nodes);
  const includeTokens = options.includeTokens ?? true;
  const rawTypeName = options.specTypeName ?? 'AgulGeneratedAppSpec';
  const specTypeName = /^[A-Za-z_][A-Za-z0-9_]*$/.test(rawTypeName) ? rawTypeName : 'AgulGeneratedAppSpec';

  const parts: string[] = [];
  if (includeTokens) {
    parts.push(emitSwiftUiTokens().trimEnd());
    parts.push('');
  } else {
    parts.push('// Generated by @aikitstudio/agul-desktop/dynamic-renderer (macOS >= 14, zero WebView)');
    parts.push('import AppKit');
    parts.push('import SwiftUI');
    parts.push('');
  }

  const rootNodes = merged.components ?? [];
  const rootLiteral =
    rootNodes.length === 0
      ? '[]'
      : `[\n${rootNodes.map((n) => serializeSwiftNode(n, '            ')).join(',\n')}\n        ]`;

  const actionSetLiteral = [...new Set([
    ...(merged.actions ?? []),
    ...merged.keybindings.map((k) => k.action),
    ...merged.menuBar.map((m) => m.action),
  ])]
    .map((a) => `"${escapeSwiftStr(a)}"`)
    .join(', ');

  parts.push(
`@available(macOS 14.0, *)
public enum AgulWhenScalar: Hashable, Sendable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case null
}

@available(macOS 14.0, *)
public indirect enum AgulWhenPredicate: Hashable, Sendable {
    case exists(path: String)
    case notEmpty(path: String)
    case eq(path: String, value: AgulWhenScalar)
    case neq(path: String, value: AgulWhenScalar)
    case gt(path: String, value: AgulWhenScalar)
    case gte(path: String, value: AgulWhenScalar)
    case lt(path: String, value: AgulWhenScalar)
    case lte(path: String, value: AgulWhenScalar)
    case not(AgulWhenPredicate)
    case and([AgulWhenPredicate])
    case or([AgulWhenPredicate])
}

@available(macOS 14.0, *)
public struct AgulDynamicNode: Identifiable, Hashable, Sendable {
    public let id: String
    public let kind: String
    public let title: String
    public let stateBinding: String
    public let actionId: String
    public let when: AgulWhenPredicate?
    public let virtualize: Bool
    public let rowHeight: CGFloat
    public let children: [AgulDynamicNode]

    public init(
        id: String,
        kind: String,
        title: String = "",
        stateBinding: String = "",
        actionId: String = "",
        when: AgulWhenPredicate? = nil,
        virtualize: Bool = false,
        rowHeight: CGFloat = 44,
        children: [AgulDynamicNode] = []
    ) {
        self.id = id
        self.kind = kind
        self.title = title
        self.stateBinding = stateBinding
        self.actionId = actionId
        self.when = when
        self.virtualize = virtualize
        self.rowHeight = rowHeight
        self.children = children
    }
}

@available(macOS 14.0, *)
public struct AgulDynamicAppDescriptor: Sendable {
    public let id: String
    public let title: String
    public let transportCommand: String
    public let allowedActions: Set<String>
    public let roots: [AgulDynamicNode]

    public init(
        id: String,
        title: String,
        transportCommand: String,
        allowedActions: Set<String>,
        roots: [AgulDynamicNode]
    ) {
        self.id = id
        self.title = title
        self.transportCommand = transportCommand
        self.allowedActions = allowedActions
        self.roots = roots
    }
}

/// Optional allowlisted custom component registry with fail-closed fallback for unknown kinds.
@available(macOS 14.0, *)
public struct AgulCustomComponentRegistry {
    public typealias Builder = (AgulDynamicNode, @escaping () -> Void) -> AnyView
    private var builders: [String: Builder] = [:]
    private let allowlist: Set<String>

    public init(allowlist: Set<String> = []) {
        self.allowlist = allowlist
    }

    public mutating func register(kind: String, builder: @escaping Builder) {
        guard allowlist.contains(kind) else { return }
        builders[kind] = builder
    }

    public func build(node: AgulDynamicNode, triggerAction: @escaping () -> Void) -> AnyView? {
        guard allowlist.contains(node.kind), let builder = builders[node.kind] else { return nil }
        return builder(node, triggerAction)
    }
}

/// Safe fallback card rendered for unknown or future component node kinds (zero crash / zero WebView).
@available(macOS 14.0, *)
public struct AgulFallbackNodeView: View {
    public let node: AgulDynamicNode

    public init(node: AgulDynamicNode) {
        self.node = node
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: AgulDesignTokens.Spacing.xs) {
            Text(node.title.isEmpty ? node.id : node.title)
                .font(AgulDesignTokens.Typography.md)
                .foregroundStyle(AgulDesignTokens.Colors.fg)
            Text("Unsupported component kind: \\(node.kind)")
                .font(AgulDesignTokens.Typography.xs)
                .foregroundStyle(AgulDesignTokens.Colors.fgMuted)
        }
        .padding(AgulDesignTokens.Spacing.sm)
        .background(AgulDesignTokens.Colors.surface)
        .overlay(
            RoundedRectangle(cornerRadius: AgulDesignTokens.Radii.md)
                .stroke(AgulDesignTokens.Colors.border, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: AgulDesignTokens.Radii.md))
    }
}

/// Zero-WebView native SwiftUI dynamic renderer for validated DesktopAppSpec v2 trees.
@available(macOS 14.0, *)
public struct AGULDynamicView: View {
    public let spec: AgulDynamicAppDescriptor
    public let actionHandlers: [String: () -> Void]
    public let stateLookup: (String) -> String
    public let customRegistry: AgulCustomComponentRegistry

    public init(
        spec: AgulDynamicAppDescriptor,
        actionHandlers: [String: () -> Void] = [:],
        stateLookup: @escaping (String) -> String = { _ in "" },
        customRegistry: AgulCustomComponentRegistry = AgulCustomComponentRegistry()
    ) {
        self.spec = spec
        self.actionHandlers = actionHandlers
        self.stateLookup = stateLookup
        self.customRegistry = customRegistry
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: AgulDesignTokens.Spacing.sm) {
            ForEach(spec.roots) { root in
                renderNode(root)
            }
        }
        .padding(AgulDesignTokens.Spacing.md)
        .background(AgulDesignTokens.Colors.bg)
    }

    private func dispatchAction(_ actionId: String) {
        guard !actionId.isEmpty, spec.allowedActions.contains(actionId) else { return }
        actionHandlers[actionId]?()
    }

    private func boundValue(for node: AgulDynamicNode) -> String {
        node.stateBinding.isEmpty ? "" : stateLookup(node.stateBinding)
    }

    /// Deterministic zero-eval predicate evaluator mirroring component-ir.ts (bounded depth <= 8).
    public static func evalWhen(
        _ pred: AgulWhenPredicate,
        stateLookup: (String) -> String,
        depth: Int = 1
    ) -> Bool {
        guard depth <= 8 else { return false }
        switch pred {
        case .not(let inner):
            return !evalWhen(inner, stateLookup: stateLookup, depth: depth + 1)
        case .and(let args):
            return !args.isEmpty && args.allSatisfy { evalWhen($0, stateLookup: stateLookup, depth: depth + 1) }
        case .or(let args):
            return args.contains { evalWhen($0, stateLookup: stateLookup, depth: depth + 1) }
        case .exists(let path):
            return !stateLookup(path).isEmpty
        case .notEmpty(let path):
            let raw = stateLookup(path)
            return !raw.isEmpty && raw != "0" && raw != "false" && raw != "null"
        case .eq(let path, let expected):
            return compareScalar(stateLookup(path), expected) == 0
        case .neq(let path, let expected):
            return compareScalar(stateLookup(path), expected) != 0
        case .gt(let path, let expected):
            return compareNumber(stateLookup(path), expected).map { $0 > 0 } ?? false
        case .gte(let path, let expected):
            return compareNumber(stateLookup(path), expected).map { $0 >= 0 } ?? false
        case .lt(let path, let expected):
            return compareNumber(stateLookup(path), expected).map { $0 < 0 } ?? false
        case .lte(let path, let expected):
            return compareNumber(stateLookup(path), expected).map { $0 <= 0 } ?? false
        }
    }

    private static func compareScalar(_ raw: String, _ expected: AgulWhenScalar) -> Int {
        switch expected {
        case .string(let s): return raw == s ? 0 : 1
        case .bool(let b): return raw == (b ? "true" : "false") ? 0 : 1
        case .null: return raw.isEmpty || raw == "null" ? 0 : 1
        case .number(let n):
            guard let v = Double(raw) else { return 1 }
            return v == n ? 0 : (v < n ? -1 : 1)
        }
    }

    private static func compareNumber(_ raw: String, _ expected: AgulWhenScalar) -> Int? {
        guard case .number(let n) = expected, let v = Double(raw) else { return nil }
        return v == n ? 0 : (v < n ? -1 : 1)
    }

    private func renderNode(_ node: AgulDynamicNode) -> AnyView {
        if let pred = node.when, !Self.evalWhen(pred, stateLookup: stateLookup) {
            return AnyView(EmptyView())
        }
        if let custom = customRegistry.build(node: node, triggerAction: { dispatchAction(node.actionId) }) {
            return custom
        }
        let value = boundValue(for: node)
        switch node.kind {
        case "stack":
            return AnyView(
                VStack(alignment: .leading, spacing: AgulDesignTokens.Spacing.sm) {
                    ForEach(node.children) { child in renderNode(child) }
                }
            )
        case "split":
            return AnyView(
                HSplitView {
                    ForEach(node.children) { child in renderNode(child) }
                }
            )
        case "tabs":
            return AnyView(
                TabView {
                    ForEach(node.children) { child in
                        renderNode(child).tabItem { Text(child.title.isEmpty ? child.id : child.title) }
                    }
                }
            )
        case "scroll":
            return AnyView(
                ScrollView {
                    VStack(alignment: .leading, spacing: AgulDesignTokens.Spacing.sm) {
                        ForEach(node.children) { child in renderNode(child) }
                    }
                }
            )
        case "virtual-list":
            return AnyView(
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: AgulDesignTokens.Spacing.xs) {
                        ForEach(node.children) { child in
                            renderNode(child).frame(minHeight: node.rowHeight, alignment: .leading)
                        }
                    }
                }
            )
        case "markdown", "thought-chain", "callout":
            return AnyView(
                VStack(alignment: .leading, spacing: AgulDesignTokens.Spacing.xs) {
                    if !node.title.isEmpty {
                        Text(node.title)
                            .font(AgulDesignTokens.Typography.sm)
                            .foregroundStyle(AgulDesignTokens.Colors.fgMuted)
                    }
                    Text(value.isEmpty ? node.title : value)
                        .font(AgulDesignTokens.Typography.md)
                        .foregroundStyle(AgulDesignTokens.Colors.fg)
                }
                .padding(AgulDesignTokens.Spacing.sm)
                .background(AgulDesignTokens.Colors.surface)
                .clipShape(RoundedRectangle(cornerRadius: AgulDesignTokens.Radii.md))
            )
        case "code-diff", "terminal-view", "codegraph-view":
            return AnyView(
                ScrollView([.horizontal, .vertical]) {
                    Text(value.isEmpty ? node.title : value)
                        .font(AgulDesignTokens.Typography.mono)
                        .foregroundStyle(AgulDesignTokens.Colors.fg)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(AgulDesignTokens.Spacing.sm)
                .background(AgulDesignTokens.Colors.surfaceElevated)
                .clipShape(RoundedRectangle(cornerRadius: AgulDesignTokens.Radii.sm))
            )
        case "tool-call-card", "approval-card", "action-card", "deliverable-list", "file-tree", "table", "form", "field", "prompt-chips", "status-bar":
            return AnyView(
                VStack(alignment: .leading, spacing: AgulDesignTokens.Spacing.xs) {
                    HStack {
                        Text(node.title.isEmpty ? node.id : node.title)
                            .font(AgulDesignTokens.Typography.md)
                            .foregroundStyle(AgulDesignTokens.Colors.fg)
                        Spacer()
                        Text(node.kind)
                            .font(AgulDesignTokens.Typography.xs)
                            .foregroundStyle(AgulDesignTokens.Colors.accent)
                    }
                    if !value.isEmpty {
                        Text(value)
                            .font(AgulDesignTokens.Typography.sm)
                            .foregroundStyle(AgulDesignTokens.Colors.fgMuted)
                    }
                    ForEach(node.children) { child in renderNode(child) }
                    if !node.actionId.isEmpty {
                        Button(node.title.isEmpty ? node.actionId : node.title) {
                            dispatchAction(node.actionId)
                        }
                    }
                }
                .padding(AgulDesignTokens.Spacing.sm)
                .background(AgulDesignTokens.Colors.surface)
                .overlay(
                    RoundedRectangle(cornerRadius: AgulDesignTokens.Radii.md)
                        .stroke(AgulDesignTokens.Colors.border, lineWidth: 1)
                )
                .clipShape(RoundedRectangle(cornerRadius: AgulDesignTokens.Radii.md))
            )
        case "badge":
            return AnyView(
                Text(value.isEmpty ? node.title : value)
                    .font(AgulDesignTokens.Typography.xs)
                    .padding(.horizontal, AgulDesignTokens.Spacing.sm)
                    .padding(.vertical, AgulDesignTokens.Spacing.xs)
                    .background(AgulDesignTokens.Colors.accentSoft)
                    .foregroundStyle(AgulDesignTokens.Colors.accent)
                    .clipShape(RoundedRectangle(cornerRadius: AgulDesignTokens.Radii.sm))
            )
        case "button":
            return AnyView(
                Button(node.title.isEmpty ? node.id : node.title) {
                    dispatchAction(node.actionId)
                }
                .buttonStyle(.borderedProminent)
                .tint(AgulDesignTokens.Colors.accent)
            )
        default:
            return AnyView(AgulFallbackNodeView(node: node))
        }
    }
}

@available(macOS 14.0, *)
public enum ${specTypeName} {
    public static func makeSpec() -> AgulDynamicAppDescriptor {
        AgulDynamicAppDescriptor(
            id: "${escapeSwiftStr(merged.id)}",
            title: "${escapeSwiftStr(merged.title)}",
            transportCommand: "${escapeSwiftStr(merged.transport.command)}",
            allowedActions: [${actionSetLiteral}],
            roots: ${rootLiteral}
        )
    }
}`
  );

  return `${parts.join('\n')}\n`;
}
