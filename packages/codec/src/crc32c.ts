/**
 * Castagnoli CRC32C (polynomial `0x82F63B78`, RFC 3720) — bit-exact match with
 * `rul-sqlite`'s `crc32c_bytes` and `crc32c_update`.
 * Uses slicing-by-4 lookup tables (4 KiB total, lazily initialized once).
 */

const CRC32C_POLY = 0x82f63b78;

let tables: [Uint32Array, Uint32Array, Uint32Array, Uint32Array] | null = null;

function getTables(): [Uint32Array, Uint32Array, Uint32Array, Uint32Array] {
  if (tables !== null) return tables;
  const t0 = new Uint32Array(256);
  const t1 = new Uint32Array(256);
  const t2 = new Uint32Array(256);
  const t3 = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (c >>> 1) ^ CRC32C_POLY : c >>> 1;
    }
    t0[i] = c >>> 0;
  }
  for (let i = 0; i < 256; i += 1) {
    let c = t0[i]!;
    c = t0[c & 0xff]! ^ (c >>> 8);
    t1[i] = c >>> 0;
    c = t0[c & 0xff]! ^ (c >>> 8);
    t2[i] = c >>> 0;
    c = t0[c & 0xff]! ^ (c >>> 8);
    t3[i] = c >>> 0;
  }
  tables = [t0, t1, t2, t3];
  return tables;
}

/**
 * Incrementally update a running Castagnoli CRC32C checksum (initial `seed = 0`).
 * Matches `rul-sqlite::crc32c_update(seed, data)`.
 */
export function crc32cUpdate(seed: number, data: Uint8Array): number {
  const [t0, t1, t2, t3] = getTables();
  let crc = (seed ^ 0xffffffff) >>> 0;
  const len = data.length;
  let i = 0;
  const end4 = len - 3;
  while (i < end4) {
    const b0 = (crc ^ data[i]!) & 0xff;
    const b1 = ((crc >>> 8) ^ data[i + 1]!) & 0xff;
    const b2 = ((crc >>> 16) ^ data[i + 2]!) & 0xff;
    const b3 = ((crc >>> 24) ^ data[i + 3]!) & 0xff;
    crc = (t3[b0]! ^ t2[b1]! ^ t1[b2]! ^ t0[b3]!) >>> 0;
    i += 4;
  }
  while (i < len) {
    crc = (t0[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)) >>> 0;
    i += 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Compute the Castagnoli CRC32C checksum of `data` (optional running `seed = 0`).
 * Matches `rul-sqlite::crc32c_bytes(data)`.
 */
export function crc32c(data: Uint8Array, seed = 0): number {
  return crc32cUpdate(seed, data);
}
