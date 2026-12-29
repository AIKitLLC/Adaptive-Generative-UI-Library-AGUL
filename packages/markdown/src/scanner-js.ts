import { LineKind, MAX_LINE_BYTES, MAX_NESTING_DEPTH, type ByteScanner, type ScannedLine } from './types.js';

/**
 * Pure-JS byte-level incremental markdown scanner (Hermes / no-WebAssembly fallback).
 * Mirrors `alien/markdown_scanner.aln` state transitions bit-for-bit.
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

  private skipSpaces(bytes: Uint8Array, i: number, end: number, limit: number): number {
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

  private checkThematic(bytes: Uint8Array, i: number, end: number, ch: number): boolean {
    let cnt = 0;
    for (let p = i; p < end; p += 1) {
      const b = bytes[p]!;
      if (b === ch) cnt += 1;
      else if (b !== 32 && b !== 9) return false;
    }
    return cnt >= 3;
  }

  private checkOrderedList(bytes: Uint8Array, i: number, end: number): boolean {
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
          return nb === 32 || nb === 9;
        }
        return false;
      } else {
        return false;
      }
    }
    return false;
  }

  private classifyLine(bytes: Uint8Array, s: number, e: number, commitFence: boolean): number {
    const p = this.skipSpaces(bytes, s, e, 3);
    if (this.inFence !== 0) {
      if (p < e && bytes[p] === this.inFence) {
        const run = this.countByte(bytes, p, e, this.inFence);
        if (run >= this.fenceLen && this.restIsBlank(bytes, p + run, e)) {
          if (commitFence) {
            this.inFence = 0;
            this.fenceLen = 0;
          }
          return LineKind.FenceClose;
        }
      }
      return LineKind.FenceBody;
    }

    const pAll = this.skipSpaces(bytes, s, e, e - s);
    if (pAll >= e) return LineKind.Blank;
    const indent = pAll - s;
    const c = bytes[pAll]!;

    if (indent <= 3 && (c === 96 || c === 126)) {
      const run = this.countByte(bytes, pAll, e, c);
      if (run >= 3) {
        const clamped = run > 64 ? 64 : run;
        const isTilde = c === 126 ? 65536 : 0;
        if (commitFence) {
          this.inFence = c;
          this.fenceLen = clamped;
        }
        return LineKind.FenceOpen + clamped * 256 + isTilde;
      }
      return LineKind.Paragraph;
    }

    if (indent <= 3 && c === 35) {
      const run = this.countByte(bytes, pAll, e, 35);
      if (run >= 1 && run <= 6) {
        const after = pAll + run;
        if (after >= e || bytes[after] === 32 || bytes[after] === 9) {
          return LineKind.Heading + run * 256;
        }
      }
      return LineKind.Paragraph;
    }

    if (indent <= 3 && c === 62) {
      const depth = this.countBqDepth(bytes, pAll, e);
      return LineKind.Blockquote + depth * 256;
    }

    if (indent <= 3 && (c === 45 || c === 42 || c === 95) && this.checkThematic(bytes, pAll, e, c)) {
      return LineKind.ThematicBreak;
    }

    if ((c === 45 || c === 42 || c === 43) && pAll + 1 < e) {
      const nb = bytes[pAll + 1]!;
      if (nb === 32 || nb === 9) {
        const d = Math.min(MAX_NESTING_DEPTH, indent >> 1);
        return LineKind.ListItem + d * 65536;
      }
    }

    if (c >= 48 && c <= 57 && this.checkOrderedList(bytes, pAll, e)) {
      const d = Math.min(MAX_NESTING_DEPTH, indent >> 1);
      return LineKind.ListItem + 256 + d * 65536;
    }

    if (indent <= 3 && c === 124) return LineKind.TableRow;
    if (indent <= 3 && c === 60) return LineKind.TagLine;
    return LineKind.Paragraph;
  }

  scan(bytes: Uint8Array, out: ScannedLine[]): number {
    out.length = 0;
    const len = bytes.length;
    let lineS = 0;
    let lineLen = 0;

    for (let i = 0; i < len; i += 1) {
      const b = bytes[i]!;
      if (b === 10 && this.prevCr === 1) {
        this.prevCr = 0;
        lineS = i + 1;
        lineLen = 0;
        continue;
      }
      if (b === 10 || b === 13) {
        const km = lineLen === i - lineS
          ? this.classifyLine(bytes, lineS, i, true)
          : this.inFence !== 0 ? LineKind.FenceBody : LineKind.Paragraph;
        out.push({ flags: 1, kind: (km & 255) as LineKind, meta: km >> 8, start: lineS, end: i });
        this.prevCr = b === 13 ? 1 : 0;
        lineS = i + 1;
        lineLen = 0;
        continue;
      }
      if (lineLen + 1 >= MAX_LINE_BYTES) {
        const km = this.inFence !== 0 ? LineKind.FenceBody : LineKind.Paragraph;
        out.push({ flags: 2, kind: (km & 255) as LineKind, meta: km >> 8, start: lineS, end: i + 1 });
        this.prevCr = 0;
        lineS = i + 1;
        lineLen = 0;
        continue;
      }
      if (this.prevCr === 1) this.prevCr = 0;
      lineLen += 1;
    }

    if (len > lineS) {
      const km = lineLen === len - lineS
        ? this.classifyLine(bytes, lineS, len, false)
        : this.inFence !== 0 ? LineKind.FenceBody : LineKind.Paragraph;
      out.push({ flags: 0, kind: (km & 255) as LineKind, meta: km >> 8, start: lineS, end: len });
    }
    return out.length;
  }
}
