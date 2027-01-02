/**
 * `@aikitstudio/agul-access` — Zero-dependency default-deny RBAC/ABAC access control
 * and auto-redacting bounded ring-buffer audit log (S29).
 *
 * Parity with `packages/access/alien/access_policy.aln`:
 * - Default-deny policy matcher; explicit `deny` always overrides `allow`.
 * - Bounded rules (`1..8192`), proto-key & control-character guards, fail-closed on condition error.
 * - Fixed O(capacity) ring `AuditLog` (`1..10000`), monotonic logical seq clock (zero `Date.now()`),
 *   case-insensitive automatic redaction of sensitive keys, and immutable frozen snapshots.
 */

export const ACCESS_DEFAULT_MAX_RULES = 1024;
export const ACCESS_MAX_RULES = 8192;
export const AUDIT_DEFAULT_CAPACITY = 256;
export const AUDIT_MAX_CAPACITY = 10_000;
export const AUDIT_DEFAULT_MAX_DEPTH = 6;
export const AUDIT_MAX_DEPTH = 16;
export const REDACTED_VALUE = '[REDACTED]';

export type AccessEffect = 'allow' | 'deny';
export type AccessReason =
  | 'allowed'
  | 'explicit-deny'
  | 'default-deny'
  | 'invalid-input'
  | 'condition-error';

export interface AccessRule {
  readonly role: string;
  readonly resource: string;
  readonly action: string;
  readonly effect: AccessEffect;
  readonly condition?: (ctx: Readonly<Record<string, unknown>>) => boolean;
}

export interface AccessDecision {
  readonly allowed: boolean;
  readonly reason: AccessReason;
  readonly matchedRules: number;
}

export interface AccessControlOptions {
  readonly rules?: readonly AccessRule[];
  readonly maxRules?: number;
}

export interface IAccessControl {
  can(role: string, resource: string, action: string, ctx?: Readonly<Record<string, unknown>>): boolean;
  evaluate(role: string, resource: string, action: string, ctx?: Readonly<Record<string, unknown>>): AccessDecision;
  addRule(rule: AccessRule): void;
  ruleCount(): number;
  getRules(): readonly AccessRule[];
}

export type AuditDecisionKind = 'allow' | 'deny' | 'error';

export interface AuditLogInput {
  readonly actor: string;
  readonly resource: string;
  readonly action: string;
  readonly decision?: AuditDecisionKind;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface AuditEntry {
  readonly seq: number;
  readonly actor: string;
  readonly resource: string;
  readonly action: string;
  readonly decision: AuditDecisionKind;
  readonly meta: Readonly<Record<string, unknown>>;
}

export interface AuditLogStats {
  readonly capacity: number;
  readonly size: number;
  readonly totalLogged: number;
  readonly evicted: number;
  readonly lastSeq: number;
}

export interface AuditLogOptions {
  readonly capacity?: number;
  readonly maxDepth?: number;
  readonly extraSensitiveKeys?: readonly string[];
}

export interface IAuditLog {
  log(input: AuditLogInput): AuditEntry;
  getEntries(): readonly AuditEntry[];
  getStats(): AuditLogStats;
  clear(): void;
}

const SENSITIVE_SUBSTRINGS: readonly string[] = [
  'secret',
  'token',
  'password',
  'authorization',
  'cookie',
  'apikey',
  'api_key',
  'api-key',
];

const EMPTY_CTX: Readonly<Record<string, unknown>> = Object.freeze(Object.create(null) as Record<string, unknown>);
const EMPTY_META: Readonly<Record<string, unknown>> = Object.freeze(Object.create(null) as Record<string, unknown>);

/** Fail-closed guard against JS prototype-pollution keys. */
export function isForbiddenProtoKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function isValidToken(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) return false;
  if (isForbiddenProtoKey(value)) return false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 32 || c === 127) return false;
  }
  return true;
}

function assertIntInRange(value: number, min: number, max: number, field: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${field} must be an integer in [${min}..${max}]`);
  }
  return value;
}

/** Case-insensitive check for secret/credential metadata keys matching `access_policy.aln`. */
export function isSensitiveAuditKey(key: string, extraLower?: readonly string[]): boolean {
  const low = key.toLowerCase();
  for (let i = 0; i < SENSITIVE_SUBSTRINGS.length; i++) {
    if (low.includes(SENSITIVE_SUBSTRINGS[i]!)) return true;
  }
  if (extraLower) {
    for (let i = 0; i < extraLower.length; i++) {
      if (low.includes(extraLower[i]!)) return true;
    }
  }
  return false;
}

function sanitizeValue(
  value: unknown,
  depth: number,
  maxDepth: number,
  extraLower?: readonly string[],
): unknown {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;
  if (depth >= maxDepth) return '[TRUNCATED]';
  if (Array.isArray(value)) {
    const arr: unknown[] = [];
    for (let i = 0; i < value.length; i++) {
      arr.push(sanitizeValue(value[i], depth + 1, maxDepth, extraLower));
    }
    return Object.freeze(arr);
  }
  if (t === 'object') {
    const src = value as Record<string, unknown>;
    const out = Object.create(null) as Record<string, unknown>;
    const keys = Object.keys(src);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      if (isForbiddenProtoKey(k)) continue;
      out[k] = isSensitiveAuditKey(k, extraLower)
        ? REDACTED_VALUE
        : sanitizeValue(src[k], depth + 1, maxDepth, extraLower);
    }
    return Object.freeze(out);
  }
  if (t === 'bigint' || t === 'symbol') return (value as bigint | symbol).toString();
  return '[UNSUPPORTED]';
}

/** Recursively clone, freeze, strip proto-keys, and redact sensitive keys in audit metadata. */
export function redactAuditMeta(
  meta: Readonly<Record<string, unknown>> | undefined,
  maxDepth = AUDIT_DEFAULT_MAX_DEPTH,
  extraSensitiveKeys?: readonly string[],
): Readonly<Record<string, unknown>> {
  if (!meta) return EMPTY_META;
  const safeDepth = assertIntInRange(maxDepth, 1, AUDIT_MAX_DEPTH, 'maxDepth');
  const extraLower = extraSensitiveKeys?.filter((k) => k.length > 0).map((k) => k.toLowerCase());
  return sanitizeValue(meta, 0, safeDepth, extraLower) as Readonly<Record<string, unknown>>;
}

/** Create a default-deny RBAC/ABAC access control evaluator (`IAccessControl`). */
export function createAccessControl(options: AccessControlOptions = {}): IAccessControl {
  const maxRules = assertIntInRange(
    options.maxRules ?? ACCESS_DEFAULT_MAX_RULES,
    1,
    ACCESS_MAX_RULES,
    'maxRules',
  );

  // Parallel flat arrays avoid per-call allocations in hot can() loops.
  const roles: string[] = [];
  const resources: string[] = [];
  const actions: string[] = [];
  const isDeny: boolean[] = [];
  const conditions: (AccessRule['condition'] | undefined)[] = [];
  const frozenRules: AccessRule[] = [];

  function addRule(rule: AccessRule): void {
    if (!rule || typeof rule !== 'object') {
      throw new TypeError('AccessRule must be an object');
    }
    if (frozenRules.length >= maxRules) {
      throw new RangeError(`AccessRule count exceeds maxRules (${maxRules})`);
    }
    if (!isValidToken(rule.role) || !isValidToken(rule.resource) || !isValidToken(rule.action)) {
      throw new RangeError('AccessRule role, resource, and action must be valid non-proto tokens');
    }
    if (rule.effect !== 'allow' && rule.effect !== 'deny') {
      throw new RangeError(`Invalid AccessRule effect: ${String(rule.effect)}`);
    }
    if (rule.condition !== undefined && typeof rule.condition !== 'function') {
      throw new TypeError('AccessRule condition must be a function when provided');
    }
    roles.push(rule.role);
    resources.push(rule.resource);
    actions.push(rule.action);
    isDeny.push(rule.effect === 'deny');
    conditions.push(rule.condition);
    frozenRules.push(
      Object.freeze({
        role: rule.role,
        resource: rule.resource,
        action: rule.action,
        effect: rule.effect,
        ...(rule.condition ? { condition: rule.condition } : {}),
      }),
    );
  }

  if (options.rules) {
    for (let i = 0; i < options.rules.length; i++) {
      addRule(options.rules[i]!);
    }
  }

  function evaluate(
    role: string,
    resource: string,
    action: string,
    ctx?: Readonly<Record<string, unknown>>,
  ): AccessDecision {
    if (!isValidToken(role) || !isValidToken(resource) || !isValidToken(action)) {
      return { allowed: false, reason: 'invalid-input', matchedRules: 0 };
    }
    const len = roles.length;
    let sawAllow = false;
    let sawDeny = false;
    let matchedRules = 0;
    const safeCtx = ctx ?? EMPTY_CTX;

    for (let i = 0; i < len; i++) {
      const rRole = roles[i]!;
      if (rRole !== '*' && rRole !== role) continue;
      const rRes = resources[i]!;
      if (rRes !== '*' && rRes !== resource) continue;
      const rAct = actions[i]!;
      if (rAct !== '*' && rAct !== action) continue;

      const cond = conditions[i];
      if (cond !== undefined) {
        let ok = false;
        try {
          ok = Boolean(cond(safeCtx));
        } catch {
          return { allowed: false, reason: 'condition-error', matchedRules };
        }
        if (!ok) continue;
      }

      matchedRules += 1;
      if (isDeny[i]) sawDeny = true;
      else sawAllow = true;
    }

    if (sawDeny) return { allowed: false, reason: 'explicit-deny', matchedRules };
    if (sawAllow) return { allowed: true, reason: 'allowed', matchedRules };
    return { allowed: false, reason: 'default-deny', matchedRules: 0 };
  }

  function can(
    role: string,
    resource: string,
    action: string,
    ctx?: Readonly<Record<string, unknown>>,
  ): boolean {
    if (!isValidToken(role) || !isValidToken(resource) || !isValidToken(action)) return false;
    const len = roles.length;
    let sawAllow = false;
    const safeCtx = ctx ?? EMPTY_CTX;

    for (let i = 0; i < len; i++) {
      const rRole = roles[i]!;
      if (rRole !== '*' && rRole !== role) continue;
      const rRes = resources[i]!;
      if (rRes !== '*' && rRes !== resource) continue;
      const rAct = actions[i]!;
      if (rAct !== '*' && rAct !== action) continue;

      const cond = conditions[i];
      if (cond !== undefined) {
        let ok = false;
        try {
          ok = Boolean(cond(safeCtx));
        } catch {
          return false;
        }
        if (!ok) continue;
      }

      if (isDeny[i]) return false;
      sawAllow = true;
    }
    return sawAllow;
  }

  function ruleCount(): number {
    return frozenRules.length;
  }

  function getRules(): readonly AccessRule[] {
    return Object.freeze(frozenRules.slice());
  }

  return { can, evaluate, addRule, ruleCount, getRules };
}

/** Create a bounded ring-buffer AuditLog with automatic secret redaction and logical seq clock. */
export function createAuditLog(options: AuditLogOptions = {}): IAuditLog {
  const capacity = assertIntInRange(
    options.capacity ?? AUDIT_DEFAULT_CAPACITY,
    1,
    AUDIT_MAX_CAPACITY,
    'capacity',
  );
  const maxDepth = assertIntInRange(
    options.maxDepth ?? AUDIT_DEFAULT_MAX_DEPTH,
    1,
    AUDIT_MAX_DEPTH,
    'maxDepth',
  );
  const extraLower = options.extraSensitiveKeys
    ?.filter((k) => typeof k === 'string' && k.length > 0)
    .map((k) => k.toLowerCase());

  const ring: (AuditEntry | null)[] = Array.from({ length: capacity }, () => null);
  let head = 0;
  let size = 0;
  let totalLogged = 0;
  let evicted = 0;
  let seq = 0;

  function log(input: AuditLogInput): AuditEntry {
    if (!input || typeof input !== 'object') {
      throw new TypeError('AuditLogInput must be an object');
    }
    if (!isValidToken(input.actor) || !isValidToken(input.resource) || !isValidToken(input.action)) {
      throw new RangeError('AuditLogInput actor, resource, and action must be valid non-proto tokens');
    }
    const decision: AuditDecisionKind = input.decision ?? 'allow';
    if (decision !== 'allow' && decision !== 'deny' && decision !== 'error') {
      throw new RangeError(`Invalid AuditLog decision: ${String(decision)}`);
    }

    const cleanMeta = input.meta
      ? (sanitizeValue(input.meta, 0, maxDepth, extraLower) as Readonly<Record<string, unknown>>)
      : EMPTY_META;

    seq += 1;
    totalLogged += 1;
    const entry: AuditEntry = Object.freeze({
      seq,
      actor: input.actor,
      resource: input.resource,
      action: input.action,
      decision,
      meta: cleanMeta,
    });

    if (size === capacity) {
      ring[head] = entry;
      head = head + 1 === capacity ? 0 : head + 1;
      evicted += 1;
    } else {
      const tail = head + size >= capacity ? head + size - capacity : head + size;
      ring[tail] = entry;
      size += 1;
    }

    return entry;
  }

  function getEntries(): readonly AuditEntry[] {
    const out: AuditEntry[] = [];
    for (let i = 0; i < size; i++) {
      const idx = head + i >= capacity ? head + i - capacity : head + i;
      out.push(ring[idx]!);
    }
    return Object.freeze(out);
  }

  function getStats(): AuditLogStats {
    return Object.freeze({
      capacity,
      size,
      totalLogged,
      evicted,
      lastSeq: seq,
    });
  }

  function clear(): void {
    ring.fill(null);
    head = 0;
    size = 0;
  }

  return { log, getEntries, getStats, clear };
}
