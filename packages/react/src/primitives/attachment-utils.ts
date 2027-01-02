/** Safe default MIME allowlist (strictly excludes active HTML/SVG/JS formats). */
export const DEFAULT_ALLOWED_MIME_TYPES: readonly string[] = Object.freeze([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

/** Active markup/script MIME types that are unconditionally blocked to prevent stored/reflected XSS. */
const BLOCKED_MIME_TYPES = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'application/ecmascript',
  'text/xml',
  'application/xml',
]);

export interface ComposerAttachmentItem {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly size: number;
  readonly file: File;
}

export type AttachmentRejectReason = 'mime' | 'size' | 'total-size' | 'count';

export interface ComposerAttachmentRejection {
  readonly name: string;
  readonly mimeType: string;
  readonly size: number;
  readonly reason: AttachmentRejectReason;
  readonly message: string;
}

export interface AttachmentValidationOptions {
  readonly allowedMimeTypes?: readonly string[];
  readonly maxFiles?: number;
  readonly maxBytesPerFile?: number;
  readonly maxTotalBytes?: number;
  readonly existingBytes?: number;
  readonly idFactory?: () => string;
}

export const DEFAULT_MAX_FILES = 5;
export const DEFAULT_MAX_BYTES_PER_FILE = 5 * 1024 * 1024;
export const DEFAULT_MAX_TOTAL_BYTES = 20 * 1024 * 1024;

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Normalizes a MIME string (lowercased, parameters stripped) and enforces both the unconditional
 * dangerous-MIME deny-list (no SVG/HTML/JS/XML) and the caller's allowlist.
 */
export function isAllowedMimeType(
  rawMime: string,
  allowed: readonly string[] = DEFAULT_ALLOWED_MIME_TYPES,
): boolean {
  const semi = rawMime.indexOf(';');
  const mime = (semi === -1 ? rawMime : rawMime.slice(0, semi)).trim().toLowerCase();
  if (mime.length === 0 || BLOCKED_MIME_TYPES.has(mime)) return false;
  for (let i = 0; i < allowed.length; i += 1) {
    const entry = allowed[i]!.trim().toLowerCase();
    if (entry === mime) return true;
    if (entry.endsWith('/*')) {
      const prefix = entry.slice(0, -1);
      if (mime.startsWith(prefix)) return true;
    }
  }
  return false;
}

/**
 * Strips path separators, traversal segments, C0/DEL control characters, and Unicode bidi override
 * characters from untrusted file names for safe UI display.
 */
export function sanitizeAttachmentName(raw: string, maxLen = 120): string {
  let base = raw;
  const lastSlash = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
  if (lastSlash !== -1) base = base.slice(lastSlash + 1);

  let clean = '';
  for (let i = 0; i < base.length; i += 1) {
    const c = base.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) continue;
    if ((c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069) || c === 0x200e || c === 0x200f) continue;
    clean += base[i]!;
  }
  clean = clean.trim();
  while (clean.startsWith('.')) clean = clean.slice(1).trimStart();
  if (clean.length > maxLen) clean = clean.slice(0, maxLen).trimEnd();
  return clean.length > 0 ? clean : 'attachment';
}

/**
 * Pure validation helper for drag/drop, clipboard paste, and file-picker `FileList | File[]` inputs.
 */
export function validateAttachmentFiles(
  incoming: FileList | readonly File[],
  existingCount: number,
  options: AttachmentValidationOptions = {},
): { accepted: ComposerAttachmentItem[]; rejected: ComposerAttachmentRejection[] } {
  const allowed = options.allowedMimeTypes ?? DEFAULT_ALLOWED_MIME_TYPES;
  const maxFiles = Math.max(1, Math.floor(options.maxFiles ?? DEFAULT_MAX_FILES));
  const maxBytesPerFile = Math.max(1, Math.floor(options.maxBytesPerFile ?? DEFAULT_MAX_BYTES_PER_FILE));
  const maxTotalBytes = Math.max(maxBytesPerFile, Math.floor(options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES));
  let runningBytes = Math.max(0, options.existingBytes ?? 0);
  let seq = 0;
  const nextId = options.idFactory ?? (() => `att-${existingCount + (seq += 1)}`);

  const accepted: ComposerAttachmentItem[] = [];
  const rejected: ComposerAttachmentRejection[] = [];
  const list = Array.from(incoming);

  for (let i = 0; i < list.length; i += 1) {
    const file = list[i]!;
    const safeName = sanitizeAttachmentName(file.name);
    const mimeType = (file.type || '').trim().toLowerCase();

    if (existingCount + accepted.length >= maxFiles) {
      rejected.push({
        name: safeName,
        mimeType,
        size: file.size,
        reason: 'count',
        message: `At most ${maxFiles} files can be attached`,
      });
      continue;
    }
    if (!isAllowedMimeType(mimeType, allowed)) {
      rejected.push({
        name: safeName,
        mimeType,
        size: file.size,
        reason: 'mime',
        message: `"${safeName}" has a disallowed file type (${mimeType || 'unknown'})`,
      });
      continue;
    }
    if (file.size > maxBytesPerFile) {
      rejected.push({
        name: safeName,
        mimeType,
        size: file.size,
        reason: 'size',
        message: `"${safeName}" exceeds the ${formatByteSize(maxBytesPerFile)} per-file limit`,
      });
      continue;
    }
    if (runningBytes + file.size > maxTotalBytes) {
      rejected.push({
        name: safeName,
        mimeType,
        size: file.size,
        reason: 'total-size',
        message: `"${safeName}" exceeds the ${formatByteSize(maxTotalBytes)} total attachment limit`,
      });
      continue;
    }
    runningBytes += file.size;
    accepted.push({
      id: nextId(),
      name: safeName,
      mimeType,
      size: file.size,
      file,
    });
  }

  return { accepted, rejected };
}
