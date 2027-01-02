# @aikitstudio/agul-patch

Zero-dependency, structurally shared, fail-closed RFC 6902 JSON Patch & RFC 6901 JSON Pointer engine for AGUL.

## Features
- **0 external runtime dependencies** (`sideEffects: false`)
- **Full RFC 6902**: `add`, `remove`, `replace`, `move`, `copy`, `test`
- **Structural sharing & atomic rollback**: only touched path ancestors are shallow-cloned; untouched subtrees preserve exact object identity (`===`), and any failed op leaves the input document completely untouched
- **Fail-closed security & DoS caps**: blocks `__proto__`, `constructor`, and `prototype` in pointers and copied/added payloads, uses `Object.hasOwn` exclusively, and enforces `maxOps` (`1024`), `maxDepth` (`32`), and `maxPointerLength` (`4096`)

## Usage

```ts
import { applyJsonPatch, getByPointer } from '@aikitstudio/agul-patch';

const doc = { user: { name: 'Ada' }, items: [1, 2] };
const next = applyJsonPatch(doc, [
  { op: 'replace', path: '/user/name', value: 'Grace' },
  { op: 'add', path: '/items/-', value: 3 },
]);
const name = getByPointer(next, '/user/name'); // 'Grace'
```

## License
MIT
