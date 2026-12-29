/**
 * Synchronous, zero-dependency raw LZ4 block codec — 100% wire-compatible with
 * `lz4_flex::block::compress` / `rulite-columns::codec::lz4_compress_bytes` and `lz4_decompress_bytes`.
 * Safe in Browsers, Node.js, Workers, and Hermes; fail-closed against truncated/malformed/zip-bomb inputs.
 */

import { DEFAULT_MAX_DECOMPRESSED_BYTES } from './config.js';

const MIN_MATCH = 4;
const MF_LIMIT = 12;
const LAST_LITERALS = 5;
const MAX_DISTANCE = 65_535;
const HASH_LOG = 14;
const HASH_SIZE = 1 << HASH_LOG;
const HASH_SHIFT = 32 - HASH_LOG;
const HASH_PRIME = 2_654_435_761;
const SKIP_TRIGGER = 6; // acceleration = 1 + (searchMatchNb >>> 6)

// Reusable hash table (64 KiB) to avoid per-call allocation churn; cleared lazily via generation epoch.
const hashTable = new Int32Array(HASH_SIZE);
const hashEpoch = new Uint32Array(HASH_SIZE);
let currentEpoch = 1;

function nextEpoch(): number {
  currentEpoch = (currentEpoch + 1) >>> 0;
  if (currentEpoch === 0) {
    hashEpoch.fill(0);
    currentEpoch = 1;
  }
  return currentEpoch;
}

/** Worst-case compressed byte length for a raw LZ4 block of `inputLen` bytes. */
export function lz4MaxCompressedSize(inputLen: number): number {
  if (!Number.isSafeInteger(inputLen) || inputLen < 0) {
    throw new RangeError('inputLen must be a non-negative safe integer');
  }
  if (inputLen === 0) return 1;
  return inputLen + Math.floor(inputLen / 255) + 16;
}

/**
 * Compress arbitrary bytes into a raw LZ4 block (no size prefix), wire-compatible with
 * `rulite-columns::codec::lz4_compress_bytes`.
 */
export function lz4CompressBytes(src: Uint8Array): Uint8Array {
  const len = src.length;
  if (len === 0) return new Uint8Array([0]);

  const maxOut = lz4MaxCompressedSize(len);
  const out = new Uint8Array(maxOut);
  let op = 0;
  let anchor = 0;

  if (len >= MF_LIMIT + 1) {
    const epoch = nextEpoch();
    const mflimit = len - MF_LIMIT;
    const matchLimit = len - LAST_LITERALS;
    let ip = 1;

    // Seed position 0 in hash table.
    const seq0 = (src[0]! | (src[1]! << 8) | (src[2]! << 16) | (src[3]! << 24)) | 0;
    const h0 = Math.imul(seq0, HASH_PRIME) >>> HASH_SHIFT;
    hashTable[h0] = 0;
    hashEpoch[h0] = epoch;

    mainLoop: while (ip <= mflimit) {
      let forwardIp = ip;
      let step = 1;
      let searchMatchNb = 1 << SKIP_TRIGGER;
      let ref = -1;

      // Search for a 4-byte match within MAX_DISTANCE.
      while (true) {
        ip = forwardIp;
        forwardIp += step;
        step = searchMatchNb >>> SKIP_TRIGGER;
        searchMatchNb += 1;

        if (forwardIp > mflimit) break mainLoop;

        const b0 = src[ip]!;
        const b1 = src[ip + 1]!;
        const b2 = src[ip + 2]!;
        const b3 = src[ip + 3]!;
        const seq = (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) | 0;
        const h = Math.imul(seq, HASH_PRIME) >>> HASH_SHIFT;
        const prev = hashEpoch[h] === epoch ? hashTable[h]! : -1;
        hashTable[h] = ip;
        hashEpoch[h] = epoch;

        if (
          prev >= 0 &&
          ip - prev <= MAX_DISTANCE &&
          src[prev] === b0 &&
          src[prev + 1] === b1 &&
          src[prev + 2] === b2 &&
          src[prev + 3] === b3
        ) {
          ref = prev;
          break;
        }
      }

      // Catch up backwards if literals match earlier bytes.
      while (ip > anchor && ref > 0 && src[ip - 1] === src[ref - 1]) {
        ip -= 1;
        ref -= 1;
      }

      // Encode literals + match sequence(s).
      while (true) {
        const litLen = ip - anchor;
        const tokenPos = op++;
        let token = litLen >= 15 ? 0xf0 : litLen << 4;

        if (litLen >= 15) {
          let rem = litLen - 15;
          while (rem >= 255) {
            out[op++] = 255;
            rem -= 255;
          }
          out[op++] = rem;
        }

        // Copy literals.
        if (litLen >= 16) {
          out.set(src.subarray(anchor, ip), op);
          op += litLen;
        } else {
          for (let i = 0; i < litLen; i += 1) {
            out[op + i] = src[anchor + i]!;
          }
          op += litLen;
        }

        // Write 16-bit little-endian match offset.
        const offset = ip - ref;
        out[op++] = offset & 0xff;
        out[op++] = (offset >>> 8) & 0xff;

        // Extend match forward.
        let matchIp = ip + MIN_MATCH;
        let matchRef = ref + MIN_MATCH;
        while (matchIp < matchLimit && src[matchIp] === src[matchRef]) {
          matchIp += 1;
          matchRef += 1;
        }
        const matchLen = matchIp - ip;
        const mlCode = matchLen - MIN_MATCH;

        if (mlCode >= 15) {
          token |= 0x0f;
          let rem = mlCode - 15;
          while (rem >= 255) {
            out[op++] = 255;
            rem -= 255;
          }
          out[op++] = rem;
        } else {
          token |= mlCode;
        }
        out[tokenPos] = token;

        ip = matchIp;
        anchor = ip;

        if (ip > mflimit) break mainLoop;

        // Fill hash table at ip - 2.
        const prevPos = ip - 2;
        const prevSeq =
          (src[prevPos]! | (src[prevPos + 1]! << 8) | (src[prevPos + 2]! << 16) | (src[prevPos + 3]! << 24)) | 0;
        const ph = Math.imul(prevSeq, HASH_PRIME) >>> HASH_SHIFT;
        hashTable[ph] = prevPos;
        hashEpoch[ph] = epoch;

        // Test immediate next position for back-to-back matches.
        const nextSeq = (src[ip]! | (src[ip + 1]! << 8) | (src[ip + 2]! << 16) | (src[ip + 3]! << 24)) | 0;
        const nh = Math.imul(nextSeq, HASH_PRIME) >>> HASH_SHIFT;
        const nextPrev = hashEpoch[nh] === epoch ? hashTable[nh]! : -1;
        hashTable[nh] = ip;
        hashEpoch[nh] = epoch;

        if (
          nextPrev >= 0 &&
          ip - nextPrev <= MAX_DISTANCE &&
          src[nextPrev] === src[ip] &&
          src[nextPrev + 1] === src[ip + 1] &&
          src[nextPrev + 2] === src[ip + 2] &&
          src[nextPrev + 3] === src[ip + 3]
        ) {
          ref = nextPrev;
          continue;
        }

        ip += 1;
        break;
      }
    }
  }

  // Emit final literal-only sequence.
  const lastLitLen = len - anchor;
  if (lastLitLen >= 15) {
    out[op++] = 0xf0;
    let rem = lastLitLen - 15;
    while (rem >= 255) {
      out[op++] = 255;
      rem -= 255;
    }
    out[op++] = rem;
  } else {
    out[op++] = lastLitLen << 4;
  }
  if (lastLitLen >= 16) {
    out.set(src.subarray(anchor, len), op);
    op += lastLitLen;
  } else {
    for (let i = 0; i < lastLitLen; i += 1) {
      out[op + i] = src[anchor + i]!;
    }
    op += lastLitLen;
  }

  // Return a tight copy when slack is meaningful so long-lived archives never retain excess backing memory.
  return op < maxOut * 0.85 ? out.slice(0, op) : out.subarray(0, op);
}

/**
 * Decompress a raw LZ4 block directly into `dst`, whose length must match the exact expected
 * uncompressed byte length (fail-closed on truncation, invalid offsets, overflow, or trailing bytes).
 * Returns the exact number of bytes written (`dst.length`).
 */
export function lz4DecompressInto(src: Uint8Array, dst: Uint8Array): number {
  const srcLen = src.length;
  const dstLen = dst.length;

  if (dstLen === 0) {
    if (srcLen === 1 && src[0] === 0) {
      return 0;
    }
    throw new RangeError('Invalid LZ4 payload for zero-length output (expected single 0x00 token)');
  }
  if (srcLen === 0) {
    throw new RangeError('Truncated LZ4 block: empty input for non-empty output');
  }

  let ip = 0;
  let op = 0;

  while (ip < srcLen) {
    const token = src[ip++]!;

    // 1. Decode literal length.
    let litLen = token >>> 4;
    if (litLen === 15) {
      let b: number;
      do {
        if (ip >= srcLen) {
          throw new RangeError('Truncated LZ4 literal length');
        }
        b = src[ip++]!;
        litLen += b;
        if (litLen > dstLen - op) {
          throw new RangeError('LZ4 literal length exceeds destination buffer');
        }
      } while (b === 255);
    }

    if (ip + litLen > srcLen) {
      throw new RangeError('Truncated LZ4 literal bytes');
    }
    if (op + litLen > dstLen) {
      throw new RangeError('LZ4 literals overflow destination buffer');
    }

    // Copy literals.
    if (litLen >= 16) {
      dst.set(src.subarray(ip, ip + litLen), op);
    } else {
      for (let i = 0; i < litLen; i += 1) {
        dst[op + i] = src[ip + i]!;
      }
    }
    ip += litLen;
    op += litLen;

    // End of block is valid ONLY immediately after the final literal run (and token low nibble must be 0).
    if (ip === srcLen) {
      if ((token & 0x0f) !== 0) {
        throw new RangeError('Truncated LZ4 block: missing match offset');
      }
      break;
    }

    // 2. Decode match offset (2-byte little-endian).
    if (ip + 2 > srcLen) {
      throw new RangeError('Truncated LZ4 match offset');
    }
    const offset = src[ip]! | (src[ip + 1]! << 8);
    ip += 2;
    if (offset === 0 || offset > op) {
      throw new RangeError(`Invalid LZ4 match offset: ${offset} (output cursor ${op})`);
    }

    // 3. Decode match length.
    let matchLen = (token & 0x0f) + MIN_MATCH;
    if ((token & 0x0f) === 15) {
      let b: number;
      do {
        if (ip >= srcLen) {
          throw new RangeError('Truncated LZ4 match length');
        }
        b = src[ip++]!;
        matchLen += b;
        if (matchLen > dstLen - op) {
          throw new RangeError('LZ4 match length exceeds destination buffer');
        }
      } while (b === 255);
    }

    if (op + matchLen > dstLen) {
      throw new RangeError('LZ4 match overflows destination buffer');
    }

    // 4. Copy match (handles RLE and arbitrary overlapping offsets).
    const matchStart = op - offset;
    if (offset >= matchLen) {
      if (matchLen >= 16) {
        dst.copyWithin(op, matchStart, matchStart + matchLen);
      } else {
        for (let i = 0; i < matchLen; i += 1) {
          dst[op + i] = dst[matchStart + i]!;
        }
      }
    } else if (offset === 1) {
      dst.fill(dst[matchStart]!, op, op + matchLen);
    } else {
      for (let i = 0; i < matchLen; i += 1) {
        dst[op + i] = dst[matchStart + i]!;
      }
    }
    op += matchLen;
  }

  if (op !== dstLen) {
    throw new RangeError(`LZ4 decompressed length mismatch: got ${op}, expected ${dstLen}`);
  }
  return op;
}

/**
 * Decompress a raw LZ4 block with an exact expected uncompressed length and zip-bomb guard,
 * wire-compatible with `rulite-columns::codec::lz4_decompress_bytes`.
 */
export function lz4DecompressBytes(
  src: Uint8Array,
  uncompressedLen: number,
  maxDecompressedBytes: number = DEFAULT_MAX_DECOMPRESSED_BYTES,
): Uint8Array {
  if (!Number.isSafeInteger(uncompressedLen) || uncompressedLen < 0) {
    throw new RangeError('uncompressedLen must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(maxDecompressedBytes) || maxDecompressedBytes <= 0) {
    throw new RangeError('maxDecompressedBytes must be a positive safe integer');
  }
  if (uncompressedLen > maxDecompressedBytes) {
    throw new RangeError(
      `LZ4 payload declares ${uncompressedLen} bytes, exceeding maxDecompressedBytes (${maxDecompressedBytes})`,
    );
  }
  const out = new Uint8Array(uncompressedLen);
  lz4DecompressInto(src, out);
  return out;
}
