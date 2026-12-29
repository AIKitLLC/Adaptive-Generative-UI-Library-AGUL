import type { ByteScanner, LineKind, ScannedLine, StringScanResult } from './types.js';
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
  inPtr: number;
  inCap: number;
  outPtr: number;
  outCapRecs: number;
  buf: ArrayBuffer;
  dv: DataView;
  u8: Uint8Array;
  inView: Uint8Array;
}

const WASM_PAGE_BYTES = 65_536;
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

function syncViews(rt: SharedWasmRuntime, forceInView = false): void {
  const buf = rt.exports.memory.buffer;
  if (rt.buf !== buf) {
    rt.buf = buf;
    rt.dv = new DataView(buf);
    rt.u8 = new Uint8Array(buf);
    rt.inView = rt.u8.subarray(rt.inPtr, rt.inPtr + rt.inCap);
  } else if (forceInView) {
    rt.inView = rt.u8.subarray(rt.inPtr, rt.inPtr + rt.inCap);
  }
}

function getSharedRuntime(): SharedWasmRuntime {
  if (!sharedRuntime) {
    const mod = new WebAssembly.Module(decodeBase64(AGUL_MARKDOWN_WASM_BASE64));
    const inst = new WebAssembly.Instance(mod, {});
    const exports = inst.exports as unknown as AlienMarkdownExports;
    const base = exports.memory.buffer.byteLength;
    const inCap = 65_536;
    const outCapRecs = 4096;
    exports.memory.grow(Math.ceil((64 + inCap + outCapRecs * 16) / WASM_PAGE_BYTES));
    const buf = exports.memory.buffer;
    const u8 = new Uint8Array(buf);
    const statePtr = base;
    const inPtr = base + 64;
    const outPtr = inPtr + inCap;
    exports.md_state_init(statePtr);
    sharedRuntime = {
      exports,
      statePtr,
      inPtr,
      inCap,
      outPtr,
      outCapRecs,
      buf,
      dv: new DataView(buf),
      u8,
      inView: u8.subarray(inPtr, inPtr + inCap),
    };
  }
  return sharedRuntime;
}

function ensureCapacity(rt: SharedWasmRuntime, inLen: number, minRecs: number): void {
  let inChanged = false;
  let changed = false;
  if (inLen > rt.inCap) {
    rt.inCap = (Math.max(inLen, rt.inCap * 2) + 15) & ~15;
    inChanged = true;
    changed = true;
  }
  if (minRecs > rt.outCapRecs) {
    rt.outCapRecs = Math.max(minRecs, rt.outCapRecs * 2);
    changed = true;
  }
  if (!changed) return;
  rt.outPtr = rt.inPtr + rt.inCap;
  const requiredEnd = rt.outPtr + rt.outCapRecs * 16;
  const curSize = rt.exports.memory.buffer.byteLength;
  if (requiredEnd > curSize) {
    rt.exports.memory.grow(Math.ceil((requiredEnd - curSize) / WASM_PAGE_BYTES));
  }
  syncViews(rt, inChanged);
}

/**
 * Zero-import Alien Wasm32 incremental markdown byte scanner.
 * Shares ONE singleton WebAssembly.Instance across all parser instances (< 1 MiB linear memory
 * regardless of how many concurrent ChatViews or marathon turns exist); each parser holds only
 * a 16-byte saved scanner state synced in O(1) around each frame-batched `scan()` call.
 */
export class WasmByteScanner implements ByteScanner {
  readonly backend = 'wasm' as const;
  private readonly rt: SharedWasmRuntime;
  private readonly savedState = new Int32Array(4);
  private readonly scanRes: { count: number; ascii: boolean; bytes: Uint8Array } = {
    count: 0,
    ascii: true,
    bytes: EMPTY_U8,
  };

  constructor() {
    this.rt = getSharedRuntime();
    this.savedState.fill(0);
  }

  reset(): void {
    this.savedState.fill(0);
    this.scanRes.bytes = EMPTY_U8;
  }

  private writeState(): void {
    const rt = this.rt;
    const dv = rt.dv;
    const sp = rt.statePtr;
    dv.setInt32(sp, this.savedState[0]!, true);
    dv.setInt32(sp + 4, this.savedState[1]!, true);
    dv.setInt32(sp + 8, 0, true);
    dv.setInt32(sp + 12, this.savedState[3]!, true);
  }

  private runScan(len: number, out: ScannedLine[]): number {
    const rt = this.rt;
    syncViews(rt);
    this.writeState();
    const sp = rt.statePtr;

    let count = rt.exports.md_scan_chunk(rt.inPtr, len, sp, rt.outPtr, rt.outCapRecs);
    if (count < 0) {
      ensureCapacity(rt, len, len + 4);
      this.writeState();
      count = rt.exports.md_scan_chunk(rt.inPtr, len, sp, rt.outPtr, rt.outCapRecs);
      if (count < 0) return 0;
    }

    const rdv = rt.dv;
    this.savedState[0] = rdv.getInt32(sp, true);
    this.savedState[1] = rdv.getInt32(sp + 4, true);
    this.savedState[2] = rdv.getInt32(sp + 8, true);
    this.savedState[3] = rdv.getInt32(sp + 12, true);

    const pool = out as MutableScannedLine[];
    let base = rt.outPtr;
    for (let i = 0; i < count; i += 1) {
      const flags = rdv.getInt32(base, true);
      const km = rdv.getInt32(base + 4, true);
      const start = rdv.getInt32(base + 8, true);
      const end = rdv.getInt32(base + 12, true);
      const slot = pool[i];
      if (slot) {
        slot.flags = flags;
        slot.kind = (km & 255) as LineKind;
        slot.meta = km >> 8;
        slot.start = start;
        slot.end = end;
      } else {
        pool.push({ flags, kind: (km & 255) as LineKind, meta: km >> 8, start, end });
      }
      base += 16;
    }
    return count;
  }

  scan(bytes: Uint8Array, out: ScannedLine[]): number {
    const len = bytes.length;
    if (len === 0) return 0;
    const rt = this.rt;
    ensureCapacity(rt, len, Math.min(Math.max(256, (len >> 3) + 64), len + 4));
    syncViews(rt);
    rt.u8.set(bytes, rt.inPtr);
    return this.runScan(len, out);
  }

  /** Encodes UTF-8 directly into shared WASM linear memory with zero intermediate JS Uint8Array allocation. */
  scanString(text: string, out: ScannedLine[]): StringScanResult {
    const textLen = text.length;
    const resObj = this.scanRes;
    if (textLen === 0) {
      resObj.count = 0;
      resObj.ascii = true;
      resObj.bytes = EMPTY_U8;
      return resObj;
    }
    const rt = this.rt;
    ensureCapacity(rt, textLen, Math.min(Math.max(256, (textLen >> 3) + 64), textLen + 4));
    syncViews(rt);
    let enc = encoder.encodeInto(text, rt.inView);
    let written = enc.written;
    if (enc.read < textLen) {
      const worst = textLen * 3;
      ensureCapacity(rt, worst, Math.min(Math.max(256, (worst >> 3) + 64), worst + 4));
      syncViews(rt);
      enc = encoder.encodeInto(text, rt.inView);
      written = enc.written;
    }
    const count = this.runScan(written, out);
    const ascii = written === textLen;
    resObj.count = count;
    resObj.ascii = ascii;
    resObj.bytes = ascii ? EMPTY_U8 : rt.u8.subarray(rt.inPtr, rt.inPtr + written);
    return resObj;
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
