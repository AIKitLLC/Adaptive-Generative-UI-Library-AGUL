# @aikitstudio/agul-codec

Zero-dependency binary compression, checksum, and columnar tile codecs wire-compatible with Rust `rul-sqlite` (`rulite-columns 0.6.0`).

## Features
- **0 external runtime dependencies** (`11.68 KB` min+gz, `sideEffects: false`)
- Modular subpaths: `.`, `./crc32c`, `./lz4`, `./rulz`, `./envelope`, `./tiles`
- **Castagnoli CRC32C** (`crc32c`), **LZ4** raw block (`lz4Compress`/`lz4Decompress`), **RULZ** chunked Zstd (`rulzEncode`/`rulzDecode` + `createNodeZstdBackend`/`loadNodeZstdBackend`), and **AGUC v1** tamper-checked envelopes (`compressEnvelope`/`decompressEnvelope`) with zip-bomb `maxOutputBytes` caps
- **F1 Columnar Tiles (`TILE=1024`)**: `Raw`, `Delta`, `DoubleDelta`, `Gorilla`, `Lz4` with strict `1.00×` backing `ArrayBuffer` sizing and `RULB1` verified binary snapshots
- Verified across **210/210** bidirectional Rust `rulite-columns 0.6.0` interop tests

## Usage

```ts
import { compressEnvelope, decompressEnvelope } from '@aikitstudio/agul-codec/envelope';
import { compressColumn, decodeColumn, CodecId } from '@aikitstudio/agul-codec/tiles';

const payload = new TextEncoder().encode('hello agul codec');
const wire = compressEnvelope(payload, { codec: 'lz4' });
const restored = decompressEnvelope(wire, { maxOutputBytes: 1024 * 1024 });

const col = compressColumn(new Float64Array([10, 12, 14, 16]), { forceCodec: CodecId.Delta });
const values = decodeColumn(col);
```

## License
MIT
