/**
 * Dynamic Component Node IR (DesktopAppSpec v2) — TypeScript mirror of `alien/component_ir.aln`.
 * Zero external runtime dependencies, strictly allowlisted 23 component kinds, bounded fail-closed
 * validation (depth, total nodes, cycle guard, proto-key binding guard, declared actions, zero-eval `when`).
 */

import type { DesktopAppSpec, DesktopValidationIssue } from './types';
import { validateDesktopSpec } from './planner';

export const COMPONENT_NODE_CATEGORIES = {
  layout: ['stack', 'split', 'tabs', 'scroll', 'virtual-list'] as const,
  agentic: [
    'markdown',
    'code-diff',
    'tool-call-card',
    'approval-card',
    'thought-chain',
    'action-card',
    'deliverable-list',
    'terminal-view',
    'file-tree',
    'codegraph-view',
  ] as const,
  data: [
    'table',
    'form',
    'field',
    'callout',
    'badge',
    'button',
    'prompt-chips',
    'status-bar',
  ] as const,
} as const;

export type LayoutNodeKind = (typeof COMPONENT_NODE_CATEGORIES.layout)[number];
export type AgenticNodeKind = (typeof COMPONENT_NODE_CATEGORIES.agentic)[number];
export type DataNodeKind = (typeof COMPONENT_NODE_CATEGORIES.data)[number];
export type ComponentNodeKind = LayoutNodeKind | AgenticNodeKind | DataNodeKind;
export type ComponentNodeCategory = 'layout' | 'agentic' | 'data';

export const ALLOWED_COMPONENT_KINDS: readonly ComponentNodeKind[] = [
  ...COMPONENT_NODE_CATEGORIES.layout,
  ...COMPONENT_NODE_CATEGORIES.agentic,
  ...COMPONENT_NODE_CATEGORIES.data,
];

const KIND_TO_CATEGORY = new Map<string, ComponentNodeCategory>([
  ...COMPONENT_NODE_CATEGORIES.layout.map((k): [string, ComponentNodeCategory] => [k, 'layout']),
  ...COMPONENT_NODE_CATEGORIES.agentic.map((k): [string, ComponentNodeCategory] => [k, 'agentic']),
  ...COMPONENT_NODE_CATEGORIES.data.map((k): [string, ComponentNodeCategory] => [k, 'data']),
]);

export const MAX_COMPONENT_DEPTH = 16;
export const MAX_COMPONENT_NODES = 1024;
export const MAX_BINDING_LENGTH = 256;
export const MAX_BINDING_SEGMENTS = 16;
export const MAX_PREDICATE_DEPTH = 8;
export const MAX_PREDICATE_ARGS = 32;
export const MAX_PROPS_PER_NODE = 64;
export const MAX_PROP_ARRAY_LEN = 256;
export const MAX_IDENT_LENGTH = 128;

export type ComponentPropScalar = string | number | boolean | null;
export type ComponentPropValue = ComponentPropScalar | readonly ComponentPropScalar[];

export type WhenScalarOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte';
export type WhenPresenceOp = 'exists' | 'not-empty';

export type WhenPredicate =
  | { readonly op: WhenPresenceOp; readonly path: string }
  | { readonly op: WhenScalarOp; readonly path: string; readonly value: ComponentPropScalar }
  | { readonly op: 'not'; readonly arg: WhenPredicate }
  | { readonly op: 'and' | 'or'; readonly args: readonly WhenPredicate[] };

export interface VirtualizeHint {
  readonly enabled: boolean;
  readonly rowHeight: number;
  readonly overscan?: number;
}

export interface ComponentNodeSpec {
  readonly id: string;
  readonly kind: ComponentNodeKind;
  readonly props?: Readonly<Record<string, ComponentPropValue>>;
  readonly stateBinding?: string;
  readonly actionId?: string;
  readonly when?: WhenPredicate;
  readonly virtualize?: VirtualizeHint;
  readonly children?: readonly ComponentNodeSpec[];
}

/** Backwards-compatible DesktopAppSpec v2 extension (`components` & `actions` optional on v1 specs). */
export interface DesktopAppSpecV2 extends DesktopAppSpec {
  readonly specVersion?: 1 | 2;
  readonly actions?: readonly string[];
  readonly components?: readonly ComponentNodeSpec[];
}

export type ComponentValidationCode =
  | 'invalid-caps'
  | 'invalid-node-id'
  | 'duplicate-node-id'
  | 'unknown-kind'
  | 'cycle-detected'
  | 'max-depth-exceeded'
  | 'max-nodes-exceeded'
  | 'unsafe-state-binding'
  | 'undeclared-action'
  | 'invalid-when'
  | 'invalid-virtualize'
  | 'invalid-props';

export interface ComponentValidationIssue {
  readonly code: ComponentValidationCode;
  readonly message: string;
  readonly path: string;
}

export interface ComponentValidationOptions {
  readonly allowedActions?: readonly string[];
  readonly maxDepth?: number;
  readonly maxNodes?: number;
}

export interface ComponentValidationSummary {
  readonly valid: boolean;
  readonly issues: readonly ComponentValidationIssue[];
  readonly nodeCount: number;
  readonly maxDepth: number;
}

export interface FlattenedComponentNode {
  readonly id: string;
  readonly kind: ComponentNodeKind;
  readonly parentIdx: number;
  readonly depth: number;
  readonly stateBinding: string;
  readonly actionId: string;
  readonly whenOp: string;
  readonly whenPath: string;
  readonly virtEnabled: boolean;
  readonly virtRowHeight: number;
  readonly virtOverscan: number;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SCALAR_OPS = new Set<string>(['eq', 'neq', 'gt', 'gte', 'lt', 'lte']);
const PRESENCE_OPS = new Set<string>(['exists', 'not-empty']);

/** Mirrors `classify-node-kind` in `alien/component_ir.aln`. */
export function classifyComponentKind(kind: string): ComponentNodeCategory | 'invalid' {
  return KIND_TO_CATEGORY.get(kind) ?? 'invalid';
}

/** Mirrors `allowed-node-kind-p` in `alien/component_ir.aln`. */
export function isAllowedComponentKind(kind: string): kind is ComponentNodeKind {
  return KIND_TO_CATEGORY.has(kind);
}

/** Mirrors `forbidden-key-p` in `alien/component_ir.aln`. */
export function isForbiddenKey(segment: string): boolean {
  return FORBIDDEN_KEYS.has(segment);
}

function isIdentByte(b: number): boolean {
  return (
    (b >= 65 && b <= 90) ||
    (b >= 97 && b <= 122) ||
    (b >= 48 && b <= 57) ||
    b === 95 ||
    b === 45 ||
    b === 46 ||
    b === 58
  );
}

/** Mirrors `valid-ident-p` in `alien/component_ir.aln`. */
export function isValidComponentIdent(value: unknown, maxLen = MAX_IDENT_LENGTH): value is string {
  if (typeof value !== 'string') return false;
  const n = value.length;
  if (n === 0 || n > maxLen) return false;
  for (let i = 0; i < n; i += 1) {
    if (!isIdentByte(value.charCodeAt(i))) return false;
  }
  return true;
}

/** Mirrors `valid-state-binding-p` in `alien/component_ir.aln` ("" = unbound, or "/seg1/seg2" <= 256, <= 16 segs). */
export function isValidStateBinding(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const n = path.length;
  if (n === 0) return true;
  if (n > MAX_BINDING_LENGTH || path.charCodeAt(0) !== 47) return false;
  let segs = 1;
  let start = 1;
  for (let i = 1; i <= n; i += 1) {
    const atEnd = i === n;
    const ch = atEnd ? 47 : path.charCodeAt(i);
    if (ch === 47) {
      if (segs > MAX_BINDING_SEGMENTS) return false;
      const seg = path.slice(start, i);
      if (seg.length === 0 || FORBIDDEN_KEYS.has(seg)) return false;
      start = i + 1;
      if (!atEnd) segs += 1;
    } else if (!isIdentByte(ch)) {
      return false;
    }
  }
  return segs <= MAX_BINDING_SEGMENTS;
}

/**
 * Mirrors `valid-virtualize-p` & `component-ir.schema.json`: validates `rowHeight` [16..512]
 * and `overscan` [0..64] unconditionally even when `enabled === false` (blocks P0 Swift code injection).
 */
export function isValidVirtualizeHint(hint: unknown): hint is VirtualizeHint {
  if (!hint || typeof hint !== 'object' || Array.isArray(hint)) return false;
  const h = hint as Record<string, unknown>;
  if (typeof h.enabled !== 'boolean') return false;
  const rowH = h.rowHeight;
  const overscan = h.overscan ?? 0;
  return (
    typeof rowH === 'number' &&
    Number.isInteger(rowH) &&
    rowH >= 16 &&
    rowH <= 512 &&
    typeof overscan === 'number' &&
    Number.isInteger(overscan) &&
    overscan >= 0 &&
    overscan <= 64
  );
}

function isPropScalar(v: unknown): v is ComponentPropScalar {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  return typeof v === 'number' && Number.isFinite(v);
}

function validateProps(
  props: unknown,
  path: string,
  issues: ComponentValidationIssue[],
): void {
  if (props === undefined) return;
  if (props === null || typeof props !== 'object' || Array.isArray(props)) {
    issues.push({ code: 'invalid-props', message: 'props must be a plain object', path });
    return;
  }
  const keys = Object.keys(props);
  if (keys.length > MAX_PROPS_PER_NODE) {
    issues.push({
      code: 'invalid-props',
      message: `props key count ${keys.length} exceeds cap (${MAX_PROPS_PER_NODE})`,
      path,
    });
    return;
  }
  const rec = props as Record<string, unknown>;
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i]!;
    if (FORBIDDEN_KEYS.has(k) || !isValidComponentIdent(k)) {
      issues.push({ code: 'invalid-props', message: `forbidden or invalid prop key "${k}"`, path: `${path}.${k}` });
      continue;
    }
    const v = rec[k];
    if (isPropScalar(v)) continue;
    if (Array.isArray(v)) {
      if (v.length > MAX_PROP_ARRAY_LEN) {
        issues.push({
          code: 'invalid-props',
          message: `prop array "${k}" exceeds cap (${MAX_PROP_ARRAY_LEN})`,
          path: `${path}.${k}`,
        });
        continue;
      }
      for (let j = 0; j < v.length; j += 1) {
        if (!isPropScalar(v[j])) {
          issues.push({
            code: 'invalid-props',
            message: `prop array "${k}[${j}]" must be a JSON scalar`,
            path: `${path}.${k}[${j}]`,
          });
          break;
        }
      }
      continue;
    }
    issues.push({
      code: 'invalid-props',
      message: `prop "${k}" must be a JSON scalar or shallow scalar array (no functions/nested objects)`,
      path: `${path}.${k}`,
    });
  }
}

function validateWhen(
  pred: unknown,
  path: string,
  depth: number,
  issues: ComponentValidationIssue[],
): void {
  if (depth > MAX_PREDICATE_DEPTH) {
    issues.push({ code: 'invalid-when', message: `when predicate exceeded max depth (${MAX_PREDICATE_DEPTH})`, path });
    return;
  }
  if (!pred || typeof pred !== 'object' || Array.isArray(pred)) {
    issues.push({ code: 'invalid-when', message: 'when predicate must be an object', path });
    return;
  }
  const p = pred as Record<string, unknown>;
  const op = p.op;
  if (typeof op !== 'string') {
    issues.push({ code: 'invalid-when', message: 'when predicate requires string op', path });
    return;
  }
  if (PRESENCE_OPS.has(op)) {
    if (typeof p.path !== 'string' || p.path.length === 0 || !isValidStateBinding(p.path)) {
      issues.push({ code: 'invalid-when', message: `invalid when path for "${op}"`, path: `${path}.path` });
    }
    return;
  }
  if (SCALAR_OPS.has(op)) {
    if (typeof p.path !== 'string' || p.path.length === 0 || !isValidStateBinding(p.path)) {
      issues.push({ code: 'invalid-when', message: `invalid when path for "${op}"`, path: `${path}.path` });
    }
    if (!Object.hasOwn(p, 'value') || !isPropScalar(p.value)) {
      issues.push({ code: 'invalid-when', message: `invalid scalar value for "${op}"`, path: `${path}.value` });
    }
    return;
  }
  if (op === 'not') {
    validateWhen(p.arg, `${path}.arg`, depth + 1, issues);
    return;
  }
  if (op === 'and' || op === 'or') {
    if (!Array.isArray(p.args) || p.args.length === 0 || p.args.length > MAX_PREDICATE_ARGS) {
      issues.push({
        code: 'invalid-when',
        message: `"${op}" requires 1..${MAX_PREDICATE_ARGS} args`,
        path: `${path}.args`,
      });
      return;
    }
    for (let i = 0; i < p.args.length; i += 1) {
      validateWhen(p.args[i], `${path}.args[${i}]`, depth + 1, issues);
    }
    return;
  }
  issues.push({ code: 'invalid-when', message: `unsupported when operator "${op}"`, path: `${path}.op` });
}

/** Fail-closed tree validator mirroring `validate-component-tree` in `alien/component_ir.aln`. */
export function validateComponentTree(
  roots: readonly ComponentNodeSpec[],
  options: ComponentValidationOptions = {},
): ComponentValidationSummary {
  const maxDepth = options.maxDepth ?? MAX_COMPONENT_DEPTH;
  const maxNodes = options.maxNodes ?? MAX_COMPONENT_NODES;
  const issues: ComponentValidationIssue[] = [];

  if (!Number.isInteger(maxDepth) || maxDepth < 1 || !Number.isInteger(maxNodes) || maxNodes < 1) {
    return {
      valid: false,
      issues: [{ code: 'invalid-caps', message: 'maxDepth and maxNodes must be positive integers', path: 'options' }],
      nodeCount: 0,
      maxDepth: 0,
    };
  }

  const allowedActions = new Set<string>();
  for (const a of options.allowedActions ?? []) {
    if (isValidComponentIdent(a)) allowedActions.add(a);
  }

  const seenIds = new Set<string>();
  const visiting = new Set<object>();
  let nodeCount = 0;
  let peakDepth = 0;

  const walk = (node: unknown, depth: number, path: string): void => {
    if (nodeCount >= maxNodes) {
      if (nodeCount === maxNodes) {
        issues.push({
          code: 'max-nodes-exceeded',
          message: `component tree exceeded maxNodes (${maxNodes})`,
          path,
        });
      }
      nodeCount += 1;
      return;
    }
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      issues.push({ code: 'invalid-node-id', message: 'component node must be an object', path });
      return;
    }
    if (visiting.has(node)) {
      issues.push({ code: 'cycle-detected', message: 'cyclic component node reference detected', path });
      return;
    }
    nodeCount += 1;
    if (depth > peakDepth) peakDepth = depth;
    if (depth > maxDepth) {
      issues.push({
        code: 'max-depth-exceeded',
        message: `component depth ${depth} exceeds maxDepth (${maxDepth})`,
        path,
      });
      return;
    }

    const n = node as Record<string, unknown>;
    if (!isValidComponentIdent(n.id)) {
      issues.push({ code: 'invalid-node-id', message: 'node id must be a non-empty safe ASCII identifier', path: `${path}.id` });
    } else if (seenIds.has(n.id)) {
      issues.push({ code: 'duplicate-node-id', message: `duplicate component node id "${n.id}"`, path: `${path}.id` });
    } else {
      seenIds.add(n.id);
    }

    if (typeof n.kind !== 'string' || !isAllowedComponentKind(n.kind)) {
      const kindLabel = typeof n.kind === 'string' ? n.kind : typeof n.kind;
      issues.push({
        code: 'unknown-kind',
        message: `node kind "${kindLabel}" is not in the 23-kind allowlist`,
        path: `${path}.kind`,
      });
    }

    if (n.stateBinding !== undefined && !isValidStateBinding(n.stateBinding)) {
      const bindLabel = typeof n.stateBinding === 'string' ? n.stateBinding : typeof n.stateBinding;
      issues.push({
        code: 'unsafe-state-binding',
        message: `unsafe or malformed stateBinding "${bindLabel}"`,
        path: `${path}.stateBinding`,
      });
    }

    if (n.actionId !== undefined && n.actionId !== '') {
      if (!isValidComponentIdent(n.actionId) || !allowedActions.has(n.actionId)) {
        const actLabel = typeof n.actionId === 'string' ? n.actionId : typeof n.actionId;
        issues.push({
          code: 'undeclared-action',
          message: `actionId "${actLabel}" is not declared in allowed actions`,
          path: `${path}.actionId`,
        });
      }
    }

    if (n.when !== undefined) {
      validateWhen(n.when, `${path}.when`, 1, issues);
    }

    if (n.virtualize !== undefined && !isValidVirtualizeHint(n.virtualize)) {
      issues.push({
        code: 'invalid-virtualize',
        message: 'virtualize requires enabled boolean, rowHeight in [16..512], overscan in [0..64]',
        path: `${path}.virtualize`,
      });
    }

    validateProps(n.props, `${path}.props`, issues);

    if (n.children !== undefined) {
      if (!Array.isArray(n.children)) {
        issues.push({ code: 'invalid-props', message: 'children must be an array', path: `${path}.children` });
        return;
      }
      visiting.add(node);
      for (let i = 0; i < n.children.length; i += 1) {
        walk(n.children[i], depth + 1, `${path}.children[${i}]`);
      }
      visiting.delete(node);
    }
  };

  for (let i = 0; i < roots.length; i += 1) {
    walk(roots[i], 1, `components[${i}]`);
  }

  return {
    valid: issues.length === 0,
    issues,
    nodeCount,
    maxDepth: peakDepth,
  };
}

/** Reads a validated stateBinding path from state without prototype traversal. */
export function resolveSafeStateBinding(state: unknown, binding: string): { found: boolean; value: unknown } {
  if (!binding || !isValidStateBinding(binding)) return { found: false, value: undefined };
  let cur: unknown = state;
  let start = 1;
  const n = binding.length;
  while (start <= n) {
    const slash = binding.indexOf('/', start);
    const end = slash === -1 ? n : slash;
    const seg = binding.slice(start, end);
    if (cur === null || typeof cur !== 'object') return { found: false, value: undefined };
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return { found: false, value: undefined };
      cur = cur[idx];
    } else {
      const rec = cur as Record<string, unknown>;
      if (!Object.hasOwn(rec, seg)) return { found: false, value: undefined };
      cur = rec[seg];
    }
    if (slash === -1) break;
    start = slash + 1;
  }
  return { found: true, value: cur };
}

/** Deterministic zero-eval evaluator for `WhenPredicate` (mirrors `eval-when-i64` for scalar comparisons). */
export function evaluateWhenPredicate(pred: WhenPredicate, state: unknown, depth = 1): boolean {
  if (depth > MAX_PREDICATE_DEPTH) return false;
  switch (pred.op) {
    case 'not':
      return !evaluateWhenPredicate(pred.arg, state, depth + 1);
    case 'and': {
      for (let i = 0; i < pred.args.length; i += 1) {
        if (!evaluateWhenPredicate(pred.args[i]!, state, depth + 1)) return false;
      }
      return pred.args.length > 0;
    }
    case 'or': {
      for (let i = 0; i < pred.args.length; i += 1) {
        if (evaluateWhenPredicate(pred.args[i]!, state, depth + 1)) return true;
      }
      return false;
    }
    case 'exists': {
      const { found, value } = resolveSafeStateBinding(state, pred.path);
      return found && value !== undefined;
    }
    case 'not-empty': {
      const { found, value } = resolveSafeStateBinding(state, pred.path);
      if (!found || value === undefined || value === null) return false;
      if (typeof value === 'string' || Array.isArray(value)) return value.length > 0;
      if (typeof value === 'number') return value !== 0;
      if (typeof value === 'boolean') return value;
      return Object.keys(value as Record<string, unknown>).length > 0;
    }
    case 'eq':
    case 'neq': {
      const { found, value } = resolveSafeStateBinding(state, pred.path);
      if (!found) return false;
      const same = Object.is(value, pred.value) || (value === 0 && pred.value === 0);
      return pred.op === 'eq' ? same : !same;
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const { found, value } = resolveSafeStateBinding(state, pred.path);
      if (!found || typeof value !== 'number' || typeof pred.value !== 'number') return false;
      if (pred.op === 'gt') return value > pred.value;
      if (pred.op === 'gte') return value >= pred.value;
      if (pred.op === 'lt') return value < pred.value;
      return value <= pred.value;
    }
  }
}

/** Flattens a validated component tree into the exact pre-order table layout consumed by `alien/component_ir.aln`. */
export function flattenComponentTree(roots: readonly ComponentNodeSpec[]): FlattenedComponentNode[] {
  const out: FlattenedComponentNode[] = [];
  const visit = (node: ComponentNodeSpec, parentIdx: number, depth: number): void => {
    const myIdx = out.length;
    const whenOp = node.when?.op ?? '';
    const whenPath = node.when && 'path' in node.when ? node.when.path : '';
    out.push({
      id: node.id,
      kind: node.kind,
      parentIdx,
      depth,
      stateBinding: node.stateBinding ?? '',
      actionId: node.actionId ?? '',
      whenOp,
      whenPath,
      virtEnabled: node.virtualize?.enabled ?? false,
      virtRowHeight: node.virtualize?.rowHeight ?? 0,
      virtOverscan: node.virtualize?.overscan ?? 0,
    });
    if (node.children) {
      for (let i = 0; i < node.children.length; i += 1) {
        visit(node.children[i]!, myIdx, depth + 1);
      }
    }
  };
  for (let i = 0; i < roots.length; i += 1) {
    visit(roots[i]!, -1, 1);
  }
  return out;
}

/** Validates both v1 DesktopAppSpec invariants and optional v2 dynamic `components` tree. */
export function validateDesktopSpecV2(
  spec: DesktopAppSpecV2,
  options: Omit<ComponentValidationOptions, 'allowedActions'> = {},
): readonly (DesktopValidationIssue | ComponentValidationIssue)[] {
  const baseIssues = validateDesktopSpec(spec);
  if (!spec.components || spec.components.length === 0) return baseIssues;
  const declaredActions = new Set<string>(spec.actions ?? []);
  for (const kb of spec.keybindings) declaredActions.add(kb.action);
  for (const mi of spec.menuBar) declaredActions.add(mi.action);
  const compRes = validateComponentTree(spec.components, {
    ...options,
    allowedActions: [...declaredActions],
  });
  return [...baseIssues, ...compRes.issues];
}
