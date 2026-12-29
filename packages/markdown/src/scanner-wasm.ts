import type { ByteScanner, LineKind, ScannedLine } from './types.js';
import { AGUL_MARKDOWN_WASM_BASE64 } from './wasm-bytes.js';

interface AlienMarkdownExports {
  memory: WebAssembly.Memory;
  alien_wasm_alloc(bytes: number): number;
  alien_wasm_free(ptr: number): void;
  md_state_init(statePtr: number): number;
  md_scan_chunk(ptr: number, len: number, statePtr: number, outPtr: number, cap: number): number;
}

interface SharedWasmRuntime {
  exports: AlienMarkdownExports;
  statePtr: number;
  inPtr: number;
  inCap: number;
  outPtr: number;
  outCapRecs: number;
}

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
  return typeof WebAssembly === 'object' && typeof WebAssembly.Module === 'function' && typeof WebAssembly.Instance === 'function';
}

function getSharedRuntime(): SharedWasmRuntime {
  if (!sharedRuntime) {
    const mod = new WebAssembly.Module(decodeBase64(AGUL_MARKDOWN_WASM_BASE64));
    const inst = new WebAssembly.Instance(mod, {});
    const exports = inst.exports as unknown as AlienMarkdownExports;
    const statePtr = exports.alien_wasm_alloc(64);
    const inCap = 65_536;
    const inPtr = exports.alien_wasm_alloc(inCap);
    const outCapRecs = 4096;
    const outPtr = exports.alien_wasm_alloc(outCapRecs * 16);
    exports.md_state_init(statePtr);
    sharedRuntime = { exports, statePtr, inPtr, inCap, outPtr, outCapRecs };
  }
  return sharedRuntime;
}

function ensureCapacity(rt: SharedWasmRuntime, inLen: number, minRecs: number): void {
  if (inLen > rt.inCap) {
    rt.exports.alien_wasm_free(rt.inPtr);
    rt.inCap = Math.max(inLen, rt.inCap * 2);
    rt.inPtr = rt.exports.alien_wasm_alloc(rt.inCap);
  }
  if (minRecs > rt.outCapRecs) {
    rt.exports.alien_wasm_free(rt.outPtr);
    rt.outCapRecs = Math.max(minRecs, rt.outCapRecs * 2);
    rt.outPtr = rt.exports.alien_wasm_alloc(rt.outCapRecs * 16);
  }
}

/**
 * Zero-import Alien Wasm32 incremental markdown byte scanner.
 * Shares ONE singleton WebAssembly.Instance across all parser instances (constant 1 MiB linear
 * memory regardless of how many concurrent ChatViews or marathon turns exist); each parser holds
 * only a 16-byte saved scanner state synced in O(1) around each frame-batched `scan()` call.
 */
export class WasmByteScanner implements ByteScanner {
  readonly backend = 'wasm' as const;
  private readonly rt: SharedWasmRuntime;
  private readonly savedState = new Int32Array(4);

  constructor() {
    this.rt = getSharedRuntime();
    this.savedState.fill(0);
  }

  reset(): void {
    this.savedState.fill(0);
  }

  scan(bytes: Uint8Array, out: ScannedLine[]): number {
    out.length = 0;
    const len = bytes.length;
    if (len === 0) return 0;

    const rt = this.rt;
    let recCap = Math.min(Math.max(256, (len >> 3) + 64), len + 4);
    ensureCapacity(rt, len, recCap);

    // Load this parser's 16-byte state into shared WASM linear memory
    let dv = new DataView(rt.exports.memory.buffer);
    dv.setInt32(rt.statePtr, this.savedState[0]!, true);
    dv.setInt32(rt.statePtr + 4, this.savedState[1]!, true);
    dv.setInt32(rt.statePtr + 8, 0, true);
    dv.setInt32(rt.statePtr + 12, this.savedState[3]!, true);

    new Uint8Array(rt.exports.memory.buffer, rt.inPtr, len).set(bytes);

    let count = rt.exports.md_scan_chunk(rt.inPtr, len, rt.statePtr, rt.outPtr, rt.outCapRecs);
    if (count < 0) {
      recCap = len + 4;
      ensureCapacity(rt, len, recCap);
      dv = new DataView(rt.exports.memory.buffer);
      dv.setInt32(rt.statePtr, this.savedState[0]!, true);
      dv.setInt32(rt.statePtr + 4, this.savedState[1]!, true);
      dv.setInt32(rt.statePtr + 8, 0, true);
      dv.setInt32(rt.statePtr + 12, this.savedState[3]!, true);
      new Uint8Array(rt.exports.memory.buffer, rt.inPtr, len).set(bytes);
      count = rt.exports.md_scan_chunk(rt.inPtr, len, rt.statePtr, rt.outPtr, rt.outCapRecs);
      if (count < 0) return 0;
    }

    // Save updated 16-byte state back to this parser instance
    dv = new DataView(rt.exports.memory.buffer);
    this.savedState[0] = dv.getInt32(rt.statePtr, true);
    this.savedState[1] = dv.getInt32(rt.statePtr + 4, true);
    this.savedState[2] = dv.getInt32(rt.statePtr + 8, true);
    this.savedState[3] = dv.getInt32(rt.statePtr + 12, true);

    let base = rt.outPtr;
    for (let i = 0; i < count; i += 1) {
      const flags = dv.getInt32(base, true);
      const km = dv.getInt32(base + 4, true);
      const start = dv.getInt32(base + 8, true);
      const end = dv.getInt32(base + 12, true);
      out.push({
        flags,
        kind: (km & 255) as LineKind,
        meta: km >> 8,
        start,
        end,
      });
      base += 16;
    }
    return count;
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
