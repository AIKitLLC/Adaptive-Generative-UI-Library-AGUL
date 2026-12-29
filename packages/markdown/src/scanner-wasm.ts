import type { ByteScanner, Int32ScanConsumer, LineKind, ScannedLine } from './types.js';
import { AGUL_MARKDOWN_WASM_BASE64 } from './wasm-bytes.js';

interface AlienMarkdownExports {
  memory: WebAssembly.Memory;
  md_state_init(statePtr: number): number;
  md_scan_chunk(ptr: number, len: number, statePtr: number, outPtr: number, cap: number): number;
}

interface MutableScannedLine {
  flags: number;
  kind: LineKind;
  meta: number;
  start: number;
  end: number;
}

interface SharedWasmRuntime {
  exports: AlienMarkdownExports;
  statePtr: number;
  stateI32: number;
  inPtr: number;
  outPtr: number;
  outI32: number;
  u8: Uint8Array;
  i32: Int32Array;
  inView: Uint8Array;
}

/**
 * Fixed O(1) bounded scratch layout (NEVER grows linear memory after singleton init):
 *   - 1 initial page (64 KiB) Alien embedded runtime
 *   - 2 IO pages (128 KiB): 64 B state + 65,536 B input window + 4,092 * 16 B output records
 *   => Total linear memory capped permanently at 3 pages (192 KiB / 0.1875 MiB), even on 5 MB+ hostile inputs!
 */
const IN_CAP = 65_536;
const OUT_CAP_RECS = 4092;
const IO_PAGES = 2; // (64 + 65536 + 4092 * 16) === 131,072 bytes === 2 WASM pages
const EMPTY_U8 = new Uint8Array(0);
const encoder = new TextEncoder();

let sharedRuntime: SharedWasmRuntime | null = null;
let wasmUnavailable = false;

function decodeBase64(b64: string): Uint8Array<ArrayBuffer> {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    const out = new Uint8Array(new ArrayBuffer(buf.length));
    out.set(buf);
    return out;
  }
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function isWasmSupported(): boolean {
  if (wasmUnavailable) return false;
  return (
    typeof WebAssembly === 'object' &&
    typeof WebAssembly.Module === 'function' &&
    typeof WebAssembly.Instance === 'function'
  );
}

function getSharedRuntime(): SharedWasmRuntime {
  if (!sharedRuntime) {
    const mod = new WebAssembly.Module(decodeBase64(AGUL_MARKDOWN_WASM_BASE64));
    const inst = new WebAssembly.Instance(mod, {});
    const exports = inst.exports as unknown as AlienMarkdownExports;
    const base = exports.memory.buffer.byteLength;
    exports.memory.grow(IO_PAGES);
    const buf = exports.memory.buffer;
    const u8 = new Uint8Array(buf);
    const i32 = new Int32Array(buf);
    const statePtr = base;
    const inPtr = base + 64;
    const outPtr = inPtr + IN_CAP;
    exports.md_state_init(statePtr);
    sharedRuntime = {
      exports,
      statePtr,
      stateI32: statePtr >> 2,
      inPtr,
      outPtr,
      outI32: outPtr >> 2,
      u8,
      i32,
      inView: u8.subarray(inPtr, inPtr + IN_CAP),
    };
  }
  return sharedRuntime;
}

/**
 * Zero-import Alien Wasm32 SWAR incremental markdown byte scanner.
 * Shares ONE singleton WebAssembly.Instance across all parser instances with a strict O(1)
 * 192 KiB (3 pages) linear memory cap forever (zero `memory.grow` after init even on 5 MB inputs).
 * Each parser holds only a 16-byte saved state synced via direct `Int32Array` loads/stores.
 */
export class WasmByteScanner implements ByteScanner {
  readonly backend = 'wasm' as const;
  private readonly rt: SharedWasmRuntime;
  private readonly savedState = new Int32Array(4);
  private lastConsumed = 0;

  constructor() {
    this.rt = getSharedRuntime();
    this.savedState.fill(0);
  }

  reset(): void {
    this.savedState.fill(0);
    this.lastConsumed = 0;
  }

  private execWindow(inOffset: number, len: number): number {
    const rt = this.rt;
    const i32 = rt.i32;
    const sp = rt.stateI32;
    i32[sp] = this.savedState[0]!;
    i32[sp + 1] = this.savedState[1]!;
    i32[sp + 2] = 0;
    i32[sp + 3] = this.savedState[3]!;
    i32[sp + 4] = 0;

    const count = rt.exports.md_scan_chunk(rt.inPtr + inOffset, len, rt.statePtr, rt.outPtr, OUT_CAP_RECS);

    this.savedState[0] = i32[sp]!;
    this.savedState[1] = i32[sp + 1]!;
    this.savedState[2] = i32[sp + 2]!;
    this.savedState[3] = i32[sp + 3]!;
    this.lastConsumed = i32[sp + 4]!;
    return count > 0 ? count : 0;
  }

  scan(bytes: Uint8Array, out: ScannedLine[]): number {
    const totalLen = bytes.length;
    if (totalLen === 0) return 0;
    const rt = this.rt;
    const i32 = rt.i32;
    const outI32 = rt.outI32;
    const pool = out as MutableScannedLine[];
    let outIdx = 0;
    let off = 0;

    while (off < totalLen) {
      const take = totalLen - off > IN_CAP ? IN_CAP : totalLen - off;
      const isFinalSlice = off + take >= totalLen;
      rt.u8.set(bytes.subarray(off, off + take), rt.inPtr);
      let subOff = 0;
      let nextOff = off + take;

      while (subOff < take) {
        const count = this.execWindow(subOff, take - subOff);
        const consumed = this.lastConsumed;
        const absBase = off + subOff;
        let p = outI32;
        for (let i = 0; i < count; i += 1) {
          const flags = i32[p]! & 3;
          const km = i32[p + 1]!;
          const start = i32[p + 2]!;
          const end = i32[p + 3]!;
          p += 4;
          if (flags === 0 && !isFinalSlice) {
            nextOff = absBase + start;
            subOff = take;
            break;
          }
          const slot = pool[outIdx];
          if (slot) {
            slot.flags = flags;
            slot.kind = (km & 255) as LineKind;
            slot.meta = km >> 8;
            slot.start = absBase + start;
            slot.end = absBase + end;
          } else {
            pool.push({
              flags,
              kind: (km & 255) as LineKind,
              meta: km >> 8,
              start: absBase + start,
              end: absBase + end,
            });
          }
          outIdx += 1;
        }
        if (consumed <= 0) break;
        subOff += consumed;
      }
      off = nextOff;
    }
    return outIdx;
  }

  /**
   * Zero-copy, bounded O(1)-memory direct Int32Array window scan for strings guaranteed <= IN_CAP UTF-8 bytes.
   * Reads records directly from WASM linear memory `Int32Array` with zero `ScannedLine` or wrapper allocations.
   */
  scanWindow(text: string, consume: Int32ScanConsumer): void {
    const textLen = text.length;
    if (textLen === 0) return;
    const rt = this.rt;
    const { written } = encoder.encodeInto(text, rt.inView);
    const ascii = written === textLen;
    const byteView = ascii ? EMPTY_U8 : rt.inView;
    let subOff = 0;

    while (subOff < written) {
      const count = this.execWindow(subOff, written - subOff);
      const consumed = this.lastConsumed;
      if (count > 0) {
        consume(rt.i32, rt.outI32, count, text, byteView, ascii, subOff);
      }
      if (consumed <= 0) break;
      subOff += consumed;
    }
  }
}

export function tryCreateWasmScanner(): WasmByteScanner | null {
  if (!isWasmSupported()) return null;
  try {
    return new WasmByteScanner();
  } catch {
    wasmUnavailable = true;
    return null;
  }
}
