import { hasFileExtension } from '@aikitstudio/agul-core';

export function formatLabel(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!spaced) return '';
  const words = spaced.split(/\s+/);
  return words
    .map((word, index) => {
      if (word.length > 1 && word === word.toUpperCase()) return word;
      return index === 0
        ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
        : word.toLowerCase();
    })
    .join(' ');
}

export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

const IMAGE_EXT = /\.(jpe?g|png|gif|bmp|svg|webp)$/i;

export function isImageUrl(value: string): boolean {
  return isHttpUrl(value) && hasFileExtension(value, IMAGE_EXT);
}

const LIST_ENVELOPE_KEYS = ['data', 'items', 'results', 'content'];
const RECORD_ENVELOPE_KEYS = new Set(['data', 'meta', 'links', 'included', 'success', 'message', 'status', 'code']);

/** Rows of a list response: `T[]`, or the array inside `{ data | items | results | content }`. */
export function unwrapList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    for (const key of LIST_ENVELOPE_KEYS) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
    return [payload];
  }
  return [];
}

/** A single record, unwrapping `{ data: T, meta?, ... }` envelopes only. */
export function unwrapRecord(payload: unknown): unknown {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const record = payload as Record<string, unknown>;
    const isEnvelope =
      record.data !== null &&
      typeof record.data === 'object' &&
      !Array.isArray(record.data) &&
      Object.keys(record).every((key) => RECORD_ENVELOPE_KEYS.has(key));
    if (isEnvelope) return record.data;
  }
  return payload;
}
