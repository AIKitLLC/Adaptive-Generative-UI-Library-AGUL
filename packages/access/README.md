# `@aikitstudio/agul-access`

Zero-dependency default-deny RBAC/ABAC access control (`createAccessControl`) and auto-redacting bounded ring-buffer audit log (`createAuditLog`) backed by a Pure-Alien (`--strict-types --caps none`) policy kernel (`alien/access_policy.aln`).

## Highlights

- **Default-deny policy engine**: explicit `deny` always overrides `allow`; exact or `"*"` wildcard matching; bounded rule count; prototype-pollution & control-character guards; fail-closed on condition exceptions.
- **Bounded ring-buffer `AuditLog`**: fixed `O(capacity)` ring (`1..10000`), monotonic logical sequence clock (zero `Date.now()`), immutable frozen snapshots, and automatic case-insensitive redaction of sensitive keys (`secret`, `token`, `password`, `authorization`, `cookie`, `apikey`, `api_key`, `api-key`) recursively up to `maxDepth`.
- **Pure-Alien verified core**: `alien/access_policy.aln` passes `--strict-types --caps none`, dual-GC (`-O2` + `gc64k`), and `alien-pit --kinds standard = 100.00%` with `0` `pit:ignore` and `0` unviable mutants.

## Usage

```ts
import { createAccessControl, createAuditLog } from '@aikitstudio/agul-access';

const acl = createAccessControl({
  rules: [
    { role: 'editor', resource: 'docs', action: '*', effect: 'allow' },
    { role: 'editor', resource: 'docs', action: 'delete', effect: 'deny' },
  ],
});

acl.can('editor', 'docs', 'update'); // true
acl.can('editor', 'docs', 'delete'); // false (explicit deny)
acl.can('guest', 'docs', 'read');    // false (default deny)

const audit = createAuditLog({ capacity: 256 });
audit.log({
  actor: 'alice',
  resource: 'docs',
  action: 'update',
  decision: 'allow',
  meta: { docId: '42', apiKey: 'sk-live-secret' }, // apiKey -> "[REDACTED]"
});
```
