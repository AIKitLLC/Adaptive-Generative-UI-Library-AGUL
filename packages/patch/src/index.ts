/**
 * Zero-dependency, structurally shared, fail-closed RFC 6902 JSON Patch & RFC 6901 JSON Pointer engine.
 * - Never mutates input documents (atomic rollback on any failed op).
 * - Preserves exact object identity (`===`) on all untouched sibling subtrees.
 * - Blocks `__proto__`, `constructor`, and `prototype` in pointers and incoming payloads.
 * - Enforces bounded `maxOps`, `maxDepth`, and `maxPointerLength` DoS caps.
 */

export type JsonPatchOp =
  | { readonly op: 'add'; readonly path: string; readonly value: unknown }
  | { readonly op: 'remove'; readonly path: string }
  | { readonly op: 'replace'; readonly path: string; readonly value: unknown }
  | { readonly op: 'move'; readonly from: string; readonly path: string }
  | { readonly op: 'copy'; readonly from: string; readonly path: string }
  | { readonly op: 'test'; readonly path: string; readonly value: unknown };

export interface JsonPatchOptions {
  /** Maximum operations allowed in one patch batch (default: 1024). */
  readonly maxOps?: number;
  /** Maximum JSON Pointer path depth and deep-clone/equality depth (default: 32). */
  readonly maxDepth?: number;
  /** Maximum byte/char length of a single JSON Pointer string (default: 4096). */
  readonly maxPointerLength?: number;
}

export type JsonPatchErrorCode =
  | 'INVALID_PATCH'
  | 'INVALID_POINTER'
  | 'FORBIDDEN_KEY'
  | 'LIMIT_EXCEEDED'
  | 'PATH_NOT_FOUND'
  | 'INVALID_INDEX'
  | 'TEST_FAILED'
  | 'INVALID_MOVE';

export class JsonPatchError extends Error {
  readonly code: JsonPatchErrorCode;
  readonly opIndex: number;
  readonly path?: string;

  constructor(code: JsonPatchErrorCode, message: string, opIndex = -1, path?: string) {
    super(message);
    this.name = 'JsonPatchError';
    this.code = code;
    this.opIndex = opIndex;
    this.path = path;
  }
}

export const DEFAULT_MAX_PATCH_OPS = 1024;
export const DEFAULT_MAX_PATCH_DEPTH = 32;
export const DEFAULT_MAX_POINTER_LENGTH = 4096;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isCanonicalArrayIndex(token: string): boolean {
  const len = token.length;
  if (len === 0) return false;
  const c0 = token.charCodeAt(0);
  if (c0 === 48 /* 0 */) return len === 1;
  if (c0 < 49 || c0 > 57) return false;
  for (let i = 1; i < len; i += 1) {
    const c = token.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

function cloneRecord(node: Record<string, unknown>): Record<string, unknown> {
  return Object.assign({}, node);
}

/** Escapes a single RFC 6901 JSON Pointer reference token (`~` -> `~0`, `/` -> `~1`). */
export function escapeJsonPointerToken(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

/** Formats reference tokens into an RFC 6901 JSON Pointer string. */
export function formatJsonPointer(tokens: readonly string[]): string {
  if (tokens.length === 0) return '';
  let out = '';
  for (let i = 0; i < tokens.length; i += 1) {
    out += '/' + escapeJsonPointerToken(tokens[i]!);
  }
  return out;
}

/**
 * Parses and validates an RFC 6901 JSON Pointer string into unescaped tokens.
 * Rejects malformed escape sequences, prototype-pollution keys, and depth/length overflow.
 */
export function parseJsonPointer(
  pointer: string,
  maxDepth = DEFAULT_MAX_PATCH_DEPTH,
  maxPointerLength = DEFAULT_MAX_POINTER_LENGTH,
  opIndex = -1,
): string[] {
  if (typeof pointer !== 'string') {
    throw new JsonPatchError('INVALID_POINTER', 'JSON Pointer must be a string', opIndex);
  }
  if (pointer.length > maxPointerLength) {
    throw new JsonPatchError(
      'LIMIT_EXCEEDED',
      `JSON Pointer exceeded max length (${maxPointerLength})`,
      opIndex,
      pointer.slice(0, 64),
    );
  }
  if (pointer === '') return [];
  if (pointer.charCodeAt(0) !== 47 /* / */) {
    throw new JsonPatchError('INVALID_POINTER', `JSON Pointer must be empty or start with "/": ${pointer}`, opIndex, pointer);
  }

  const tokens: string[] = [];
  let start = 1;
  const len = pointer.length;
  while (start <= len) {
    const slash = pointer.indexOf('/', start);
    const end = slash === -1 ? len : slash;
    const raw = pointer.slice(start, end);
    let token = raw;
    if (raw.includes('~')) {
      let unescaped = '';
      for (let i = 0; i < raw.length; i += 1) {
        const c = raw.charCodeAt(i);
        if (c === 126 /* ~ */) {
          const next = raw.charCodeAt(i + 1);
          if (next === 48 /* 0 */) {
            unescaped += '~';
            i += 1;
          } else if (next === 49 /* 1 */) {
            unescaped += '/';
            i += 1;
          } else {
            throw new JsonPatchError('INVALID_POINTER', `Invalid RFC 6901 escape in pointer: ${pointer}`, opIndex, pointer);
          }
        } else {
          unescaped += raw[i]!;
        }
      }
      token = unescaped;
    }
    if (FORBIDDEN_KEYS.has(token)) {
      throw new JsonPatchError('FORBIDDEN_KEY', `Forbidden key "${token}" in JSON Pointer`, opIndex, pointer);
    }
    tokens.push(token);
    if (tokens.length > maxDepth) {
      throw new JsonPatchError('LIMIT_EXCEEDED', `JSON Pointer depth exceeded maxDepth (${maxDepth})`, opIndex, pointer);
    }
    if (slash === -1) break;
    start = slash + 1;
  }
  return tokens;
}

/** Validates and clones an incoming value, blocking prototype-pollution keys and cyclic/deep nesting. */
function cloneSafeValue(value: unknown, maxDepth: number, opIndex: number, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth >= maxDepth) {
    throw new JsonPatchError('LIMIT_EXCEEDED', `Value nesting exceeded maxDepth (${maxDepth})`, opIndex);
  }
  if (Array.isArray(value)) {
    const out = new Array<unknown>(value.length);
    for (let i = 0; i < value.length; i += 1) {
      out[i] = cloneSafeValue(value[i], maxDepth, opIndex, depth + 1);
    }
    return out;
  }
  const src = value as Record<string, unknown>;
  const keys = Object.keys(src);
  const out: Record<string, unknown> = {};
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i]!;
    if (FORBIDDEN_KEYS.has(k)) {
      throw new JsonPatchError('FORBIDDEN_KEY', `Forbidden key "${k}" inside patch value`, opIndex);
    }
    out[k] = cloneSafeValue(src[k], maxDepth, opIndex, depth + 1);
  }
  return out;
}

/** Bounded-depth structural equality per RFC 6902 `test`. */
export function deepEqual(a: unknown, b: unknown, maxDepth = DEFAULT_MAX_PATCH_DEPTH, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'number' && typeof b === 'number' && a === b) return true; // +0 === -0 in JSON
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (depth >= maxDepth) return false;
  const arrA = Array.isArray(a);
  const arrB = Array.isArray(b);
  if (arrA !== arrB) return false;
  if (arrA && arrB) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i], maxDepth, depth + 1)) return false;
    }
    return true;
  }
  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  const keysA = Object.keys(recA);
  const keysB = Object.keys(recB);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const k = keysA[i]!;
    if (!Object.hasOwn(recB, k)) return false;
    if (!deepEqual(recA[k], recB[k], maxDepth, depth + 1)) return false;
  }
  return true;
}

function parseArrayIndex(token: string, len: number, allowAppend: boolean, opIndex: number, path: string): number {
  if (token === '-') {
    if (allowAppend) return len;
    throw new JsonPatchError('INVALID_INDEX', `Array "-" token not allowed at ${path}`, opIndex, path);
  }
  if (!isCanonicalArrayIndex(token)) {
    throw new JsonPatchError('INVALID_INDEX', `Invalid array index "${token}" at ${path}`, opIndex, path);
  }
  const idx = Number(token);
  const max = allowAppend ? len : len - 1;
  if (!Number.isSafeInteger(idx) || idx < 0 || idx > max) {
    throw new JsonPatchError('INVALID_INDEX', `Array index ${idx} out of bounds [0..${max}] at ${path}`, opIndex, path);
  }
  return idx;
}

/** Reads a value at an RFC 6901 JSON Pointer without prototype-chain traversal. Returns `undefined` if absent. */
export function getByPointer(doc: unknown, pointer: string, options: JsonPatchOptions = {}): unknown {
  const tokens = parseJsonPointer(
    pointer,
    options.maxDepth ?? DEFAULT_MAX_PATCH_DEPTH,
    options.maxPointerLength ?? DEFAULT_MAX_POINTER_LENGTH,
  );
  let cur: unknown = doc;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (Array.isArray(cur)) {
      if (!isCanonicalArrayIndex(token)) return undefined;
      const idx = Number(token);
      if (idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else if (isPlainRecord(cur)) {
      if (!Object.hasOwn(cur, token)) return undefined;
      cur = cur[token];
    } else {
      return undefined;
    }
  }
  return cur;
}

function resolveForRead(doc: unknown, tokens: readonly string[]): { found: boolean; value: unknown } {
  let cur: unknown = doc;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (Array.isArray(cur)) {
      if (!isCanonicalArrayIndex(token)) return { found: false, value: undefined };
      const idx = Number(token);
      if (idx < 0 || idx >= cur.length) return { found: false, value: undefined };
      cur = cur[idx];
    } else if (isPlainRecord(cur)) {
      if (!Object.hasOwn(cur, token)) return { found: false, value: undefined };
      cur = cur[token];
    } else {
      return { found: false, value: undefined };
    }
  }
  return { found: true, value: cur };
}

function ensureOwnedArray(node: unknown[], owned: Set<object> | null): unknown[] {
  if (owned !== null && owned.has(node)) return node;
  const next = node.slice();
  if (owned !== null) owned.add(next);
  return next;
}

function ensureOwnedRecord(node: Record<string, unknown>, owned: Set<object> | null): Record<string, unknown> {
  if (owned !== null && owned.has(node)) return node;
  const next = cloneRecord(node);
  if (owned !== null) owned.add(next);
  return next;
}

function setAtTokens(
  node: unknown,
  tokens: readonly string[],
  depth: number,
  mode: 'add' | 'replace',
  value: unknown,
  opIndex: number,
  path: string,
  owned: Set<object> | null,
): unknown {
  const token = tokens[depth]!;
  const isLeaf = depth === tokens.length - 1;

  if (Array.isArray(node)) {
    if (isLeaf) {
      if (mode === 'add') {
        const idx = parseArrayIndex(token, node.length, true, opIndex, path);
        const next = ensureOwnedArray(node, owned);
        if (idx === next.length) next.push(value);
        else next.splice(idx, 0, value);
        return next;
      }
      const idx = parseArrayIndex(token, node.length, false, opIndex, path);
      const next = ensureOwnedArray(node, owned);
      next[idx] = value;
      return next;
    }
    const idx = parseArrayIndex(token, node.length, false, opIndex, path);
    const child = setAtTokens(node[idx], tokens, depth + 1, mode, value, opIndex, path, owned);
    if (child === node[idx] && owned !== null && owned.has(node)) return node;
    const next = ensureOwnedArray(node, owned);
    next[idx] = child;
    return next;
  }

  if (isPlainRecord(node)) {
    if (isLeaf) {
      if (mode === 'replace' && !Object.hasOwn(node, token)) {
        throw new JsonPatchError('PATH_NOT_FOUND', `Cannot replace non-existent key "${token}" at ${path}`, opIndex, path);
      }
      const next = ensureOwnedRecord(node, owned);
      next[token] = value;
      return next;
    }
    if (!Object.hasOwn(node, token)) {
      throw new JsonPatchError('PATH_NOT_FOUND', `Parent segment "${token}" not found for ${path}`, opIndex, path);
    }
    const child = setAtTokens(node[token], tokens, depth + 1, mode, value, opIndex, path, owned);
    if (child === node[token] && owned !== null && owned.has(node)) return node;
    const next = ensureOwnedRecord(node, owned);
    next[token] = child;
    return next;
  }

  throw new JsonPatchError('PATH_NOT_FOUND', `Cannot traverse non-container at segment "${token}" for ${path}`, opIndex, path);
}

function removeAtTokens(
  node: unknown,
  tokens: readonly string[],
  depth: number,
  opIndex: number,
  path: string,
  owned: Set<object> | null,
): { next: unknown; removed: unknown } {
  const token = tokens[depth]!;
  const isLeaf = depth === tokens.length - 1;

  if (Array.isArray(node)) {
    const idx = parseArrayIndex(token, node.length, false, opIndex, path);
    if (isLeaf) {
      const next = ensureOwnedArray(node, owned);
      const [removed] = next.splice(idx, 1);
      return { next, removed };
    }
    const sub = removeAtTokens(node[idx], tokens, depth + 1, opIndex, path, owned);
    const next = ensureOwnedArray(node, owned);
    next[idx] = sub.next;
    return { next, removed: sub.removed };
  }

  if (isPlainRecord(node)) {
    if (!Object.hasOwn(node, token)) {
      throw new JsonPatchError('PATH_NOT_FOUND', `Cannot remove non-existent key "${token}" at ${path}`, opIndex, path);
    }
    if (isLeaf) {
      const removed = node[token];
      if (owned !== null && owned.has(node)) {
        delete node[token];
        return { next: node, removed };
      }
      const next = cloneRecord(node);
      delete next[token];
      if (owned !== null) owned.add(next);
      return { next, removed };
    }
    const sub = removeAtTokens(node[token], tokens, depth + 1, opIndex, path, owned);
    const next = ensureOwnedRecord(node, owned);
    next[token] = sub.next;
    return { next, removed: sub.removed };
  }

  throw new JsonPatchError('PATH_NOT_FOUND', `Cannot traverse non-container at segment "${token}" for ${path}`, opIndex, path);
}

function isProperPrefix(prefix: readonly string[], target: readonly string[]): boolean {
  if (prefix.length >= target.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (prefix[i] !== target[i]) return false;
  }
  return true;
}

/** Validates an array of RFC 6902 operations without applying them. */
export function validateJsonPatch(
  ops: unknown,
  options: JsonPatchOptions = {},
): { readonly ok: true } | { readonly ok: false; readonly error: string; readonly opIndex: number } {
  const maxOps = options.maxOps ?? DEFAULT_MAX_PATCH_OPS;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_PATCH_DEPTH;
  const maxLen = options.maxPointerLength ?? DEFAULT_MAX_POINTER_LENGTH;

  if (!Array.isArray(ops)) return { ok: false, error: 'Patch must be an array of operations', opIndex: -1 };
  if (ops.length > maxOps) {
    return { ok: false, error: `Patch operation count ${ops.length} exceeds maxOps (${maxOps})`, opIndex: maxOps };
  }

  for (let i = 0; i < ops.length; i += 1) {
    const raw = ops[i];
    if (!isPlainRecord(raw) || typeof raw.op !== 'string' || typeof raw.path !== 'string') {
      return { ok: false, error: 'Each operation must be an object with string "op" and "path"', opIndex: i };
    }
    try {
      const pathTokens = parseJsonPointer(raw.path, maxDepth, maxLen, i);
      switch (raw.op) {
        case 'add':
        case 'replace':
        case 'test':
          if (!Object.hasOwn(raw, 'value')) {
            return { ok: false, error: `Operation "${raw.op}" requires a "value" field`, opIndex: i };
          }
          cloneSafeValue(raw.value, maxDepth, i);
          break;
        case 'remove':
          break;
        case 'move':
        case 'copy': {
          if (typeof raw.from !== 'string') {
            return { ok: false, error: `Operation "${raw.op}" requires a string "from" pointer`, opIndex: i };
          }
          const fromTokens = parseJsonPointer(raw.from, maxDepth, maxLen, i);
          if (raw.op === 'move' && isProperPrefix(fromTokens, pathTokens)) {
            return { ok: false, error: `Cannot move "${raw.from}" into its own descendant "${raw.path}"`, opIndex: i };
          }
          break;
        }
        default:
          return { ok: false, error: `Unsupported JSON Patch op "${raw.op}"`, opIndex: i };
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), opIndex: i };
    }
  }
  return { ok: true };
}

/**
 * Applies an RFC 6902 JSON Patch sequence to `doc` with structural sharing and atomic rollback.
 * Never mutates `doc`; throws `JsonPatchError` on any violation.
 */
export function applyJsonPatch<T>(doc: T, ops: readonly JsonPatchOp[], options: JsonPatchOptions = {}): T {
  const maxOps = options.maxOps ?? DEFAULT_MAX_PATCH_OPS;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_PATCH_DEPTH;
  const maxLen = options.maxPointerLength ?? DEFAULT_MAX_POINTER_LENGTH;

  if (!Array.isArray(ops)) {
    throw new JsonPatchError('INVALID_PATCH', 'JSON Patch must be an array');
  }
  if (ops.length > maxOps) {
    throw new JsonPatchError('LIMIT_EXCEEDED', `Patch operation count ${ops.length} exceeds maxOps (${maxOps})`, maxOps);
  }
  if (ops.length === 0) return doc;

  // Per-call copy-on-write ownership set: when applying multiple ops in one call, each touched container
  // is shallow-cloned at most once while input `doc` remains 100% immutable (preserving atomic rollback).
  const owned: Set<object> | null = ops.length > 1 ? new Set<object>() : null;
  let cur: unknown = doc;
  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    if (!isPlainRecord(op) || typeof op.op !== 'string' || typeof op.path !== 'string') {
      throw new JsonPatchError('INVALID_PATCH', 'Operation must be an object with "op" and "path"', i);
    }
    const tokens = parseJsonPointer(op.path, maxDepth, maxLen, i);

    switch (op.op) {
      case 'add': {
        if (!Object.hasOwn(op, 'value')) {
          throw new JsonPatchError('INVALID_PATCH', 'Missing "value" for add op', i, op.path);
        }
        const safeVal = cloneSafeValue(op.value, maxDepth, i);
        cur = tokens.length === 0 ? safeVal : setAtTokens(cur, tokens, 0, 'add', safeVal, i, op.path, owned);
        break;
      }
      case 'replace': {
        if (!Object.hasOwn(op, 'value')) {
          throw new JsonPatchError('INVALID_PATCH', 'Missing "value" for replace op', i, op.path);
        }
        const safeVal = cloneSafeValue(op.value, maxDepth, i);
        cur = tokens.length === 0 ? safeVal : setAtTokens(cur, tokens, 0, 'replace', safeVal, i, op.path, owned);
        break;
      }
      case 'remove': {
        if (tokens.length === 0) {
          throw new JsonPatchError('INVALID_POINTER', 'Cannot remove document root ""', i, op.path);
        }
        cur = removeAtTokens(cur, tokens, 0, i, op.path, owned).next;
        break;
      }
      case 'move': {
        if (typeof op.from !== 'string') {
          throw new JsonPatchError('INVALID_PATCH', 'Missing string "from" for move op', i, op.path);
        }
        const fromTokens = parseJsonPointer(op.from, maxDepth, maxLen, i);
        if (isProperPrefix(fromTokens, tokens)) {
          throw new JsonPatchError('INVALID_MOVE', `Cannot move "${op.from}" into descendant "${op.path}"`, i, op.path);
        }
        if (op.from === op.path) {
          // Verify source exists per RFC 6902 even on no-op move
          if (!resolveForRead(cur, fromTokens).found) {
            throw new JsonPatchError('PATH_NOT_FOUND', `Source "${op.from}" not found for move`, i, op.from);
          }
          break;
        }
        if (fromTokens.length === 0) {
          throw new JsonPatchError('INVALID_MOVE', 'Cannot move root "" into a subpath', i, op.path);
        }
        const { next: afterRemove, removed } = removeAtTokens(cur, fromTokens, 0, i, op.from, owned);
        cur = tokens.length === 0 ? removed : setAtTokens(afterRemove, tokens, 0, 'add', removed, i, op.path, owned);
        break;
      }
      case 'copy': {
        if (typeof op.from !== 'string') {
          throw new JsonPatchError('INVALID_PATCH', 'Missing string "from" for copy op', i, op.path);
        }
        const fromTokens = parseJsonPointer(op.from, maxDepth, maxLen, i);
        const res = resolveForRead(cur, fromTokens);
        if (!res.found) {
          throw new JsonPatchError('PATH_NOT_FOUND', `Source "${op.from}" not found for copy`, i, op.from);
        }
        const copied = cloneSafeValue(res.value, maxDepth, i);
        cur = tokens.length === 0 ? copied : setAtTokens(cur, tokens, 0, 'add', copied, i, op.path, owned);
        break;
      }
      case 'test': {
        if (!Object.hasOwn(op, 'value')) {
          throw new JsonPatchError('INVALID_PATCH', 'Missing "value" for test op', i, op.path);
        }
        const res = resolveForRead(cur, tokens);
        if (!res.found || !deepEqual(res.value, op.value, maxDepth)) {
          throw new JsonPatchError('TEST_FAILED', `RFC 6902 test failed at ${op.path}`, i, op.path);
        }
        break;
      }
      default:
        throw new JsonPatchError('INVALID_PATCH', `Unsupported op "${String((op as Record<string, unknown>).op)}"`, i);
    }
  }

  return cur as T;
}
