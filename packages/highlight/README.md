# @aikitstudio/agul-highlight

Zero-dependency, single-pass `O(N)` zero-ReDoS streaming syntax tokenizer emitting plain `{ type, text }` token tuples (**0 HTML / 0 XSS**).

## Features
- **0 external runtime dependencies** (`sideEffects: false`, `< 4 KB gz`)
- **Zero HTML / Zero XSS**: returns structured `HighlightToken[]` (`{ type, text }`) preserving lossless round-trip (`tokens.map(t => t.text).join('') === code`)
- **Zero-ReDoS linear-time scanner**: bounded `maxChars` safety cap (`512 KiB` default) so hostile 5 MB single-line inputs complete in milliseconds
- **10 language families**: `ts`/`js`/`tsx`/`jsx`, `py`, `rs`, `go`, `aln` (Alien), `json`, `yaml`, `bash`/`sh`, `sql`, `diff`

## Usage

```ts
import { tokenizeCode, tokenizeCodeLines } from '@aikitstudio/agul-highlight';

const tokens = tokenizeCode('export const x: number = 42;', 'ts');
const lines = tokenizeCodeLines('fn main() {\n  println!("hi");\n}', 'rust');
```

## License
MIT
