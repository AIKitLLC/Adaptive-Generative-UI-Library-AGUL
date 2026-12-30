import {
  LineKind,
  MAX_LINE_BYTES,
  MAX_NESTING_DEPTH,
  type ByteScanner,
  type Int32ScanConsumer,
  type ScannedLine,
} from './types.js';

interface MutableScannedLine {
  flags: number;
  kind: LineKind;
  meta: number;
  start: number;
  end: number;
}

const encoder = new TextEncoder();
const EMPTY_U8 = new Uint8Array(0);
const IN_CAP = 65_536;
const OUT_CAP_RECS = 4092;

// Shared O(1) module-level scratch buffers across all JsByteScanner instances (matching WasmByteScanner singleton).
// Saves ~128 KiB per concurrent ChatView/parser in Hermes & non-WASM runtimes.
let sharedScratch: Uint8Array | null = null;
let sharedRecBuf: Int32Array | null = null;

function getSharedScratch(): Uint8Array {
  if (sharedScratch === null) sharedScratch = new Uint8Array(IN_CAP);
  return sharedScratch;
}

function getSharedRecBuf(): Int32Array {
  if (sharedRecBuf === null) sharedRecBuf = new Int32Array(OUT_CAP_RECS * 4);
  return sharedRecBuf;
}

/**
 * Pure-JS byte-level incremental markdown scanner (Hermes / no-WebAssembly fallback).
 * Mirrors `alien/markdown_scanner.aln` state transitions and pre-computed strip offsets bit-for-bit.
 */
export class JsByteScanner implements ByteScanner {
  readonly backend = 'js' as const;
  private inFence = 0; // 0 = none, 96 = '`', 126 = '~'
  private fenceLen = 0;
  private prevCr = 0;

  reset(): void {
    this.inFence = 0;
    this.fenceLen = 0;
    this.prevCr = 0;
  }

  private skipSpaces(bytes: Uint8Array, i: number, end: number, limit = end - i): number {
    let p = i;
    let rem = limit;
    while (p < end && rem > 0) {
      const b = bytes[p]!;
      if (b === 32 || b === 9) {
        p += 1;
        rem -= 1;
      } else {
        break;
      }
    }
    return p;
  }

  private countByte(bytes: Uint8Array, i: number, end: number, target: number): number {
    let p = i;
    while (p < end && bytes[p] === target) p += 1;
    return p - i;
  }

  private restIsBlank(bytes: Uint8Array, i: number, end: number): boolean {
    for (let p = i; p < end; p += 1) {
      const b = bytes[p]!;
      if (b !== 32 && b !== 9 && b !== 13) return false;
    }
    return true;
  }

  private countBqDepth(bytes: Uint8Array, i: number, end: number): number {
    let p = i;
    let depth = 0;
    while (p < end && depth < MAX_NESTING_DEPTH) {
      const j = this.skipSpaces(bytes, p, end, 3);
      if (j < end && bytes[j] === 62) {
        depth += 1;
        p = j + 1;
      } else {
        break;
      }
    }
    return depth;
  }

  private stripBqEnd(bytes: Uint8Array, i: number, end: number): number {
    let p = i;
    let stripped = 0;
    while (p < end && stripped < MAX_NESTING_DEPTH) {
      const j = this.skipSpaces(bytes, p, end);
      if (j < end && bytes[j] === 62) {
        p = j + 1;
        stripped += 1;
        if (p < end && bytes[p] === 32) p += 1;
      } else {
        return j;
      }
    }
    return p;
  }

  private checkThematic(bytes: Uint8Array, i: number, end: number, ch: number): boolean {
    let cnt = 0;
    for (let p = i; p < end; p += 1) {
      const b = bytes[p]!;
      if (b === ch) cnt += 1;
      else if (b !== 32 && b !== 9) return false;
    }
    return cnt >= 3;
  }

  private orderedListAfter(bytes: Uint8Array, i: number, end: number): number {
    let p = i;
    let digits = 0;
    while (p < end && digits <= 9) {
      const b = bytes[p]!;
      if (b >= 48 && b <= 57) {
        digits += 1;
        p += 1;
      } else if (digits > 0 && (b === 46 || b === 41)) {
        const nxt = p + 1;
        if (nxt < end) {
          const nb = bytes[nxt]!;
          if (nb === 32 || nb === 9) return nxt;
        }
        return 0;
      } else {
        return 0;
      }
    }
    return 0;
  }

  /** Returns packed [km, stripOff] via `km` return value and `this.lastStrip` scratch field. */
  private lastStrip = 0;

  private classifyLine(bytes: Uint8Array, s: number, e: number): number {
    this.lastStrip = 0;
    if (this.inFence !== 0) {
      const p = this.skipSpaces(bytes, s, e, 3);
      if (p < e && bytes[p] === this.inFence) {
        const run = this.countByte(bytes, p, e, this.inFence);
        if (run >= this.fenceLen && this.restIsBlank(bytes, p + run, e)) {
          this.inFence = 0;
          this.fenceLen = 0;
          return LineKind.FenceClose;
        }
      }
      return LineKind.FenceBody;
    }

    const pAll = this.skipSpaces(bytes, s, e);
    if (pAll >= e) return LineKind.Blank;
    const indent = pAll - s;
    const c = bytes[pAll]!;

    if (indent <= 3 && (c === 96 || c === 126)) {
      const run = this.countByte(bytes, pAll, e, c);
      if (run >= 3) {
        const clamped = run > 64 ? 64 : run;
        const isTilde = c === 126 ? 65536 : 0;
        this.inFence = c;
        this.fenceLen = clamped;
        this.lastStrip = this.skipSpaces(bytes, pAll + run, e) - s;
        return LineKind.FenceOpen | (clamped << 8) | isTilde;
      }
      return LineKind.Paragraph;
    }

    if (indent <= 3 && c === 35) {
      const run = this.countByte(bytes, pAll, e, 35);
      if (run >= 1 && run <= 6) {
        const after = pAll + run;
        if (after >= e || bytes[after] === 32 || bytes[after] === 9) {
          this.lastStrip = this.skipSpaces(bytes, after, e) - s;
          return LineKind.Heading | (run << 8);
        }
      }
      return LineKind.Paragraph;
    }

    if (indent <= 3 && c === 62) {
      const depth = this.countBqDepth(bytes, pAll, e);
      this.lastStrip = this.stripBqEnd(bytes, s, e) - s;
      return LineKind.Blockquote | (depth << 8);
    }

    if (indent <= 3 && (c === 45 || c === 42 || c === 95) && this.checkThematic(bytes, pAll, e, c)) {
      return LineKind.ThematicBreak;
    }

    if ((c === 45 || c === 42 || c === 43) && pAll + 1 < e) {
      const nb = bytes[pAll + 1]!;
      if (nb === 32 || nb === 9) {
        const d = Math.min(MAX_NESTING_DEPTH, indent >> 1);
        this.lastStrip = this.skipSpaces(bytes, pAll + 1, e) - s;
        return LineKind.ListItem | (d << 16);
      }
    }

    if (c >= 48 && c <= 57) {
      const after = this.orderedListAfter(bytes, pAll, e);
      if (after > 0) {
        const d = Math.min(MAX_NESTING_DEPTH, indent >> 1);
        this.lastStrip = this.skipSpaces(bytes, after, e) - s;
        return LineKind.ListItem | 256 | (d << 16);
      }
    }

    if (indent <= 3 && c === 124) return LineKind.TableRow;
    if (indent <= 3 && c === 60) return LineKind.TagLine;
    return LineKind.Paragraph;
  }

  private scanIntoI32(bytes: Uint8Array, startOff: number, byteLen: number, out: Int32Array, cap: number): { count: number; consumed: number } {
    let i = startOff;
    let rec = 0;
    let p = 0;

    while (i < byteLen) {
      if (this.prevCr === 1 && bytes[i] === 10) {
        this.prevCr = 0;
        i += 1;
        continue;
      }
      this.prevCr = 0;
      if (rec >= cap) {
        return { count: rec, consumed: i - startOff };
      }
      const maxEnd = i + MAX_LINE_BYTES;
      const limit = byteLen < maxEnd ? byteLen : maxEnd;
      let pos = i;
      while (pos < limit) {
        const b = bytes[pos]!;
        if (b === 10 || b === 13) break;
        pos += 1;
      }
      if (pos < limit) {
        const wasCr = bytes[pos] === 13 ? 1 : 0;
        const km = this.classifyLine(bytes, i, pos);
        out[p] = 1 | (this.lastStrip << 8);
        out[p + 1] = km;
        out[p + 2] = i - startOff;
        out[p + 3] = pos - startOff;
        p += 4;
        rec += 1;
        this.prevCr = wasCr;
        i = pos + 1;
      } else if (pos - i >= MAX_LINE_BYTES) {
        const km = this.inFence !== 0 ? LineKind.FenceBody : LineKind.Paragraph;
        out[p] = 2;
        out[p + 1] = km;
        out[p + 2] = i - startOff;
        out[p + 3] = pos - startOff;
        p += 4;
        rec += 1;
        i = pos;
      } else {
        const km = this.inFence !== 0 ? LineKind.FenceBody : LineKind.Paragraph;
        out[p] = 0;
        out[p + 1] = km;
        out[p + 2] = i - startOff;
        out[p + 3] = pos - startOff;
        rec += 1;
        return { count: rec, consumed: byteLen - startOff };
      }
    }
    return { count: rec, consumed: byteLen - startOff };
  }

  scan(bytes: Uint8Array, out: ScannedLine[], byteLen = bytes.length): number {
    if (byteLen === 0) return 0;
    const recBuf = getSharedRecBuf();
    const pool = out as MutableScannedLine[];
    let outIdx = 0;
    let subOff = 0;

    while (subOff < byteLen) {
      const { count, consumed } = this.scanIntoI32(bytes, subOff, byteLen, recBuf, OUT_CAP_RECS);
      let p = 0;
      for (let i = 0; i < count; i += 1) {
        const flags = recBuf[p]! & 3;
        const km = recBuf[p + 1]!;
        const start = subOff + recBuf[p + 2]!;
        const end = subOff + recBuf[p + 3]!;
        p += 4;
        const slot = pool[outIdx];
        if (slot) {
          slot.flags = flags;
          slot.kind = (km & 255) as LineKind;
          slot.meta = km >> 8;
          slot.start = start;
          slot.end = end;
        } else {
          pool.push({ flags, kind: (km & 255) as LineKind, meta: km >> 8, start, end });
        }
        outIdx += 1;
      }
      if (consumed <= 0) break;
      subOff += consumed;
    }
    return outIdx;
  }

  scanWindow(text: string, consume: Int32ScanConsumer): void {
    const textLen = text.length;
    if (textLen === 0) return;
    const scratch = getSharedScratch();
    const recBuf = getSharedRecBuf();
    const { written } = encoder.encodeInto(text, scratch);
    const ascii = written === textLen;
    const byteView = ascii ? EMPTY_U8 : scratch;
    let subOff = 0;

    while (subOff < written) {
      const { count, consumed } = this.scanIntoI32(scratch, subOff, written, recBuf, OUT_CAP_RECS);
      if (count > 0) {
        consume(recBuf, 0, count, text, byteView, ascii, subOff);
      }
      if (consumed <= 0) break;
      subOff += consumed;
    }
  }
}
