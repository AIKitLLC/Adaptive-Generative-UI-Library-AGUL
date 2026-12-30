/**
 * Columnar F1 tile compression & tamper-evident `RULB1`-style snapshot codec for
 * `@aikitstudio/agul-react/analytics`, delegated to the zero-dependency `@aikitstudio/agul-codec` leaf.
 *
 * Strictly isolated under `@aikitstudio/agul-react/analytics` so `ChatView` bundles pay 0 bytes.
 */
import type { ColumnarDataset, FilterPred } from './engine.js';
import {
  packColumnarSnapshot as codecPackColumnarSnapshot,
  unpackColumnarSnapshot as codecUnpackColumnarSnapshot,
  filterCountSumCompressed as codecFilterCountSumCompressed,
  type CompressedColumn,
  type SnapshotPackOptions,
  type SnapshotUnpackOptions,
} from '@aikitstudio/agul-codec/tiles';

export { DEFAULT_MAX_DECOMPRESSED_BYTES, type CompressionMode, type CompressionProfile } from '@aikitstudio/agul-codec';
export { crc32c } from '@aikitstudio/agul-codec/crc32c';
export { lz4CompressBytes as lz4CompressBlock, lz4TryDecompressBytes as lz4DecompressBlock } from '@aikitstudio/agul-codec/lz4';
export {
  TILE,
  CodecId,
  encodeTileWith,
  compressTile,
  tryDecodeTileInto,
  decodeTile,
  compressColumn,
  forEachTile,
  decodeColumn,
  countSumCompressed,
  type CodecIdValue,
  type TileCompressionOptions,
  type SnapshotPackOptions,
  type SnapshotUnpackOptions,
  type CompressedTile,
  type CompressedColumn,
} from '@aikitstudio/agul-codec/tiles';

/** Streaming lockstep filtered COUNT + SUM over two `CompressedColumn`s using O(1024) decode memory. */
export function filterCountSumCompressed(
  filterCol: CompressedColumn,
  valueCol: CompressedColumn,
  pred: FilterPred,
  threshold: number,
): [number, number] {
  return codecFilterCountSumCompressed(filterCol, valueCol, pred, threshold);
}

/**
 * Packs a `ColumnarDataset` into a single tamper-evident `RULB1`-style binary snapshot.
 */
export function packColumnarSnapshot(dataset: ColumnarDataset, options?: SnapshotPackOptions): Uint8Array {
  return codecPackColumnarSnapshot(dataset, options);
}

/**
 * Unpacks and verifies a `RULB1` columnar snapshot fail-closed.
 */
export function unpackColumnarSnapshot(bytes: Uint8Array, options?: SnapshotUnpackOptions): ColumnarDataset {
  return codecUnpackColumnarSnapshot(bytes, options);
}
