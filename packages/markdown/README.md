# @aikitstudio/agul-markdown

Zero-dependency incremental `O(delta)` streaming Markdown parser powered by a zero-import Alien SWAR Wasm32 scanner (`6.6 KB`, SHA-256 pinned, permanent `192 KiB` linear memory cap) with a bit-exact Hermes JS fallback.

## Features
- **0 external runtime dependencies** (`11.45 KB` min+gz, `sideEffects: false`)
- **Zero raw HTML / zero unsafe DOM sinks**: emits typed AST blocks (`heading`, `code`, `list`, `blockquote`, `table`, `thematic-break`, `custom-tag`, `paragraph`) and linear-time `parseInline` nodes
- **Hostile-input resilient**: survives `10,000`-deep nesting and `5 MB` single-line streams without stack overflow or catastrophic regex backtracking
- **Strict URL allowlist**: `sanitizeUrl` blocks `javascript:`, `data:`, `vbscript:`, `//`, `/\`, BiDi/control chars, and HTML-entity/whitespace scheme obfuscation
- **Formal & mutation verification**: Lean 4 incremental equivalence proof (`proofs/IncrementalEquiv.lean`, 6 theorems, `0 sorry`) and `alien-pit` mutation suite

## Usage

```ts
import { IncrementalMarkdownParser, parseInline, sanitizeUrl } from '@aikitstudio/agul-markdown';

const parser = new IncrementalMarkdownParser({ backend: 'auto' });
parser.push('# Hello **world**\n\n- item 1\n');
const blocks = parser.end();

const inline = parseInline('See [AGUL](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL)');
const safe = sanitizeUrl('javascript:alert(1)'); // null
```

## License
MIT
