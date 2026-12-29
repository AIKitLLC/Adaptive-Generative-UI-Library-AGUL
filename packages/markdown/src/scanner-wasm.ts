import type { ByteScanner, LineKind, ScannedLine } from './types.js';
import { AGUL_MARKDOWN_WASM_BASE64 } from './wasm-bytes.js';

interface AlienMarkdownExports {
  memory: WebAssembly.Memory;
  alien_wasm_alloc(bytes: number): number;
  alien_wasm_free(ptr: number): void;
  md_state_init(statePtr: number): number;
  md_scan_chunk(ptr: number, len: number, statePtr: number, outPtr: number, cap: number): number;
}

let compiledModule: WebAssembly.Module | null = null;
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

function getCompiledModule(): WebAssembly.Module {
  if (!compiledModule) {
    compiledModule = new WebAssembly.Module(decodeBase64(AGUL_MARKDOWN_WASM_BASE64));
  }
  return compiledModule;
}

/**
 * Zero-import Alien Wasm32 incremental markdown byte scanner.
 * Allocates reusable linear-memory scratch buffers once; crossing the JS/WASM boundary
 * happens at most once per animation frame (via `FrameBatcher`), never per token.
 */
export class WasmByteScanner implements ByteScanner {
  readonly backend = 'wasm' as const;
  private readonly exports: AlienMarkdownExports;
  private readonly statePtr: number;
  private inPtr: number;
  private inCap: number;
  private outPtr: number;
  private outCapRecs: number;

  constructor() {
    const inst = new WebAssembly.Instance(getCompiledModule(), {});
    this.exports = inst.exports as unknown as AlienMarkdownExports;
    this.statePtr = this.exports.alien_wasm_alloc(64);
    this.inCap = 65_536;
    this.inPtr = this.exports.alien_wasm_alloc(this.inCap);
    this.outCapRecs = 4096;
    this.outPtr = this.exports.alien_wasm_alloc(this.outCapRecs * 16);
    this.exports.md_state_init(this.statePtr);
  }

  reset(): void {
    this.exports.md_state_init(this.statePtr);
  }

  private ensureCapacity(inLen: number, minRecs: number): void {
    if (inLen > this.inCap) {
      this.exports.alien_wasm_free(this.inPtr);
      this.inCap = Math.max(inLen, this.inCap * 2);
      this.inPtr = this.exports.alien_wasm_alloc(this.inCap);
    }
    if (minRecs > this.outCapRecs) {
      this.exports.alien_wasm_free(this.outPtr);
      this.outCapRecs = Math.max(minRecs, this.outCapRecs * 2);
      this.outPtr = this.exports.alien_wasm_alloc(this.outCapRecs * 16);
    }
  }

  scan(bytes: Uint8Array, out: ScannedLine[]): number {
    out.length = 0;
    const len = bytes.length;
    if (len === 0) return 0;

    // Worst case: every byte is a newline -> len + 2 records
    let recCap = Math.min(Math.max(256, (len >> 3) + 64), len + 4);
    this.ensureCapacity(len, recCap);

    // Re-read buffer view after any alloc (memory may have grown)
    new Uint8Array(this.exports.memory.buffer, this.inPtr, len).set(bytes);

    let count = this.exports.md_scan_chunk(this.inPtr, len, this.statePtr, this.outPtr, this.outCapRecs);
    if (count < 0) {
      // Output buffer overflow on ultra-dense newline chunk: resize to exact worst case and retry
      recCap = len + 4;
      this.ensureCapacity(len, recCap);
      // Re-init would lose fence state — re-copy only if input was moved (inCap didn't shrink)
      new Uint8Array(this.exports.memory.buffer, this.inPtr, len).set(bytes);
      count = this.exports.md_scan_chunk(this.inPtr, len, this.statePtr, this.outPtr, this.outCapRecs);
      if (count < 0) return 0;
    }

    const dv = new DataView(this.exports.memory.buffer);
    let base = this.outPtr;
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
