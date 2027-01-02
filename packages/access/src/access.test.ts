import { describe, expect, it } from 'vite-plus/test';
import {
  ACCESS_MAX_RULES,
  AUDIT_MAX_CAPACITY,
  createAccessControl,
  createAuditLog,
  isForbiddenProtoKey,
  isSensitiveAuditKey,
  REDACTED_VALUE,
} from './index';

describe('@aikitstudio/agul-access (S29 AccessControl + bounded AuditLog)', () => {
  it('enforces default-deny, explicit-deny precedence, wildcards, and fail-closed ABAC conditions', () => {
    const acl = createAccessControl({
      rules: [
        { role: 'editor', resource: 'docs', action: '*', effect: 'allow' },
        { role: 'editor', resource: 'docs', action: 'delete', effect: 'deny' },
        {
          role: 'owner',
          resource: 'docs',
          action: 'delete',
          effect: 'allow',
          condition: (ctx) => ctx.ownerId === ctx.actorId,
        },
        {
          role: 'buggy',
          resource: 'docs',
          action: 'read',
          effect: 'allow',
          condition: () => {
            throw new Error('predicate exploded');
          },
        },
      ],
    });

    expect(acl.can('editor', 'docs', 'update')).toBe(true);
    expect(acl.evaluate('editor', 'docs', 'update')).toEqual({
      allowed: true,
      reason: 'allowed',
      matchedRules: 1,
    });

    // Explicit deny overrides wildcard allow
    expect(acl.can('editor', 'docs', 'delete')).toBe(false);
    expect(acl.evaluate('editor', 'docs', 'delete')).toEqual({
      allowed: false,
      reason: 'explicit-deny',
      matchedRules: 2,
    });

    // Default deny for unknown role/resource
    expect(acl.can('guest', 'docs', 'read')).toBe(false);
    expect(acl.evaluate('guest', 'docs', 'read')).toEqual({
      allowed: false,
      reason: 'default-deny',
      matchedRules: 0,
    });

    // ABAC condition
    expect(acl.can('owner', 'docs', 'delete', { ownerId: 'u1', actorId: 'u1' })).toBe(true);
    expect(acl.can('owner', 'docs', 'delete', { ownerId: 'u1', actorId: 'u2' })).toBe(false);

    // Condition error fails closed
    expect(acl.can('buggy', 'docs', 'read')).toBe(false);
    expect(acl.evaluate('buggy', 'docs', 'read').reason).toBe('condition-error');
  });

  it('rejects prototype-pollution keys, control chars, and rule bounds fail-closed', () => {
    expect(isForbiddenProtoKey('__proto__')).toBe(true);
    expect(isForbiddenProtoKey('constructor')).toBe(true);
    expect(isForbiddenProtoKey('prototype')).toBe(true);
    expect(isForbiddenProtoKey('editor')).toBe(false);

    expect(() => createAccessControl({ maxRules: 0 })).toThrow(RangeError);
    expect(() => createAccessControl({ maxRules: ACCESS_MAX_RULES + 1 })).toThrow(RangeError);

    const acl = createAccessControl({ maxRules: 1 });
    expect(() => acl.addRule({ role: '__proto__', resource: 'docs', action: 'read', effect: 'allow' })).toThrow(
      RangeError,
    );
    expect(() => acl.addRule({ role: 'admin', resource: 'bad\nres', action: 'read', effect: 'allow' })).toThrow(
      RangeError,
    );

    acl.addRule({ role: 'admin', resource: '*', action: '*', effect: 'allow' });
    expect(() => acl.addRule({ role: 'user', resource: 'docs', action: 'read', effect: 'allow' })).toThrow(RangeError);

    // Runtime proto-key queries fail closed even against wildcard rules
    expect(acl.can('__proto__', 'docs', 'read')).toBe(false);
    expect(acl.can('admin', 'constructor', 'read')).toBe(false);
    expect(acl.can('admin', 'docs', 'prototype')).toBe(false);
    expect(acl.evaluate('__proto__', 'docs', 'read')).toEqual({
      allowed: false,
      reason: 'invalid-input',
      matchedRules: 0,
    });
  });

  it('auto-redacts sensitive keys case-insensitively, strips proto-keys, and freezes bounded ring snapshots', () => {
    expect(isSensitiveAuditKey('clientSecret')).toBe(true);
    expect(isSensitiveAuditKey('access_TOKEN')).toBe(true);
    expect(isSensitiveAuditKey('userPassword')).toBe(true);
    expect(isSensitiveAuditKey('Authorization')).toBe(true);
    expect(isSensitiveAuditKey('Set-Cookie')).toBe(true);
    expect(isSensitiveAuditKey('x-api-key')).toBe(true);
    expect(isSensitiveAuditKey('API_KEY')).toBe(true);
    expect(isSensitiveAuditKey('apiKey')).toBe(true);
    expect(isSensitiveAuditKey('documentId')).toBe(false);

    expect(() => createAuditLog({ capacity: 0 })).toThrow(RangeError);
    expect(() => createAuditLog({ capacity: AUDIT_MAX_CAPACITY + 1 })).toThrow(RangeError);

    const audit = createAuditLog({ capacity: 2, extraSensitiveKeys: ['ssn'] });
    const rawMeta = JSON.parse(
      '{"docId":"d1","Authorization":"Bearer abc","nested":{"apiKey":"sk-123","password":"p","safe":42},"__proto__":{"polluted":true},"userSsn":"123-45"}',
    ) as Record<string, unknown>;

    const e1 = audit.log({
      actor: 'alice',
      resource: 'docs',
      action: 'update',
      decision: 'allow',
      meta: rawMeta,
    });
    expect(e1.seq).toBe(1);
    expect(Object.isFrozen(e1)).toBe(true);
    expect(Object.isFrozen(e1.meta)).toBe(true);
    expect(e1.meta.docId).toBe('d1');
    expect(e1.meta.Authorization).toBe(REDACTED_VALUE);
    expect(e1.meta.userSsn).toBe(REDACTED_VALUE);
    expect((e1.meta.nested as Record<string, unknown>).apiKey).toBe(REDACTED_VALUE);
    expect((e1.meta.nested as Record<string, unknown>).password).toBe(REDACTED_VALUE);
    expect((e1.meta.nested as Record<string, unknown>).safe).toBe(42);
    expect(Object.prototype.hasOwnProperty.call(e1.meta, '__proto__')).toBe(false);

    audit.log({ actor: 'bob', resource: 'docs', action: 'delete', decision: 'deny' });
    audit.log({ actor: 'carol', resource: 'docs', action: 'read', decision: 'allow' });

    const entries = audit.getEntries();
    expect(Object.isFrozen(entries)).toBe(true);
    expect(entries.map((x) => x.seq)).toEqual([2, 3]);
    expect(audit.getStats()).toEqual({
      capacity: 2,
      size: 2,
      totalLogged: 3,
      evicted: 1,
      lastSeq: 3,
    });
  });

  it('stress: 500k can() + 100k log() across n=3 sequential runs keeps flat post-GC heap (<= 0.1 MB)', () => {
    const gcFn = (globalThis as { gc?: () => void }).gc;
    const acl = createAccessControl({
      rules: [
        { role: 'viewer', resource: 'docs', action: 'read', effect: 'allow' },
        { role: 'editor', resource: 'docs', action: '*', effect: 'allow' },
        { role: 'editor', resource: 'docs', action: 'delete', effect: 'deny' },
        { role: 'admin', resource: '*', action: '*', effect: 'allow' },
      ],
    });

    // Warmup
    const warmAudit = createAuditLog({ capacity: 128 });
    for (let i = 0; i < 10_000; i++) {
      acl.can('editor', 'docs', (i & 1) === 0 ? 'update' : 'delete');
      if (i < 2_000) {
        warmAudit.log({ actor: 'warm', resource: 'docs', action: 'read', meta: { token: 't', id: i } });
      }
    }
    warmAudit.clear();

    if (gcFn) {
      gcFn();
      gcFn();
    }
    const baseHeap = process.memoryUsage().heapUsed;

    const samplesMs: number[] = [];
    for (let run = 0; run < 3; run++) {
      const audit = createAuditLog({ capacity: 256 });
      const t0 = performance.now();

      let allowedCount = 0;
      for (let i = 0; i < 500_000; i++) {
        const action = (i & 3) === 0 ? 'delete' : 'update';
        if (acl.can('editor', 'docs', action)) allowedCount += 1;
      }
      expect(allowedCount).toBe(375_000);

      for (let i = 0; i < 100_000; i++) {
        audit.log({
          actor: 'editor',
          resource: 'docs',
          action: 'update',
          decision: 'allow',
          meta: { id: i, apiKey: 'secret-val' },
        });
      }
      expect(audit.getStats().totalLogged).toBe(100_000);
      expect(audit.getStats().size).toBe(256);
      expect(audit.getEntries()[0]!.meta.apiKey).toBe(REDACTED_VALUE);
      audit.clear();
      samplesMs.push(performance.now() - t0);
    }

    expect(samplesMs.length).toBe(3);
    expect(Math.max(...samplesMs)).toBeLessThan(3_000);

    if (gcFn) {
      gcFn();
      gcFn();
      const retainedDeltaMb = (process.memoryUsage().heapUsed - baseHeap) / (1024 * 1024);
      expect(retainedDeltaMb).toBeLessThanOrEqual(0.1);
    }
  });
});
