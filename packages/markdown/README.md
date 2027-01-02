# @aikitstudio/agul-markdown

Zero-dependency incremental `O(delta)` streaming Markdown parser powered by a zero-import Alien SWAR Wasm32 scanner (`6,641 B` raw / `2,951 B` gz, SHA-256 pinned, permanent `192 KiB` linear memory cap) with a bit-exact Hermes JS fallback.

## Features
- **0 external runtime dependencies** (`sideEffects: false`)
- **Zero raw HTML / zero unsafe DOM sinks**: emits typed AST blocks (`heading`, `code`, `list` with GFM task-list `checked?: boolean`, `blockquote`, `table`, `thematic-break`, `custom-tag`, `math`, `footnote-def`, `paragraph`) and linear-time `parseInline` nodes (`text`, `code`, `strong`, `em`, `strike`, `link`, `image`, `math`, `footnote-ref`)
- **Rich GFM, Math, Autolinks & Footnotes**:
  - GFM task lists (`- [ ]` / `- [x]` / `- [X]`)
  - Safe inline images (`![alt](url)`) & bare autolinks (`https://...` with CJK trailing boundary awareness) validated through `sanitizeUrl`
  - Bounded footnote definitions (`[^id]: text`, default `maxFootnoteDefs = 256`) & inline references (`[^id]`)
  - Display (`$$...$$`) and inline (`\(...\)`, `\[...\]`, opt-in `$...$`) LaTeX math tokens
- **Streaming UX & Snapshot Helpers**:
  - `parser.update(fullText)` incremental prefix reuse preserving immutable closed block object identity + `parser.getStats()` (`LexerStats`)
  - `remendStreamingMarkdown(text, options?)` & `maskIncompleteCustomTag(text, allowedTags?)` for flicker-free token streaming
  - `detectTextDirection(text)` per-block BiDi auto-detection (excluding code)
  - `tableToCSV`, `tableToTSV` (formula-injection safe by default), `tableToMarkdown`, `escapeMarkdownTableCell`
- **Hostile-input resilient**: survives `10,000`-deep nesting and `5 MB` single-line streams without stack overflow or regex backtracking
- **Formal & mutation verification**: Lean 4 incremental equivalence proof (`proofs/IncrementalEquiv.lean`, 6 theorems, `0 sorry`) and full `alien-pit v2.0.0 --kinds standard` mutation gate (`277/278` = **`99.64%`**, `0` unviable)

## Usage

```ts
import {
  IncrementalMarkdownParser,
  detectTextDirection,
  parseInline,
  remendStreamingMarkdown,
  sanitizeUrl,
  tableToCSV,
} from '@aikitstudio/agul-markdown';

const parser = new IncrementalMarkdownParser({ backend: 'auto' });
parser.push('# Hello **world**\n\n- [x] Ship RT-2\n');
const blocks = parser.end();

const repaired = remendStreamingMarkdown('Streaming **bold');
const inline = parseInline('See https://aikit.studio/docs and \\(E=mc^2\\)');
const dir = detectTextDirection('مرحبا بالعالم'); // 'rtl'
const safe = sanitizeUrl('javascript:alert(1)'); // null
```

## License
MIT
