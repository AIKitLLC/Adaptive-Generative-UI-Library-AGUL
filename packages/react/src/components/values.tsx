import React from 'react';
import { Tag, Typography } from 'antd';
import { formatDisplayValue, resolveDisplay, statusTone, type SchemaObject } from '@aikitstudio/agul-core';
import { toneColor } from './present/tone.js';

export interface RenderValueOptions {
  /** Table cells: small thumbnails instead of full images. */
  compact?: boolean;
}

const MAX_JSON_PREVIEW_CHARS = 16_384;
const EMAIL_RE = /^[^\s@/?#]+@[^\s@/?#]+\.[^\s@/?#]+$/;

/**
 * Allows `http://`, `https://`, or safe single-slash relative image paths (`/img.png`).
 * Blocks `javascript:`, `data:image/svg+xml`, `file://`, `blob:`, protocol-relative `//`, and control chars.
 */
export function isSafeImageSrc(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const c = trimmed.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return false;
  }
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) return true;
  return false;
}

/** Rejects newlines, query/header injection (`?subject=...`), whitespace, and oversized addresses. */
export function isSafeEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 254) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const c = trimmed.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return false;
  }
  return EMAIL_RE.test(trimmed);
}

/** Cycle-safe, bounded JSON stringifier that never throws or hangs on huge/circular objects. */
export function safeJsonPreview(value: unknown, maxChars = MAX_JSON_PREVIEW_CHARS): string {
  const seen = new WeakSet<object>();
  try {
    const text =
      JSON.stringify(
        value,
        (_key, val: unknown) => {
          if (typeof val === 'bigint') return val.toString();
          if (val !== null && typeof val === 'object') {
            if (seen.has(val)) return '[Circular]';
            seen.add(val);
          }
          return val;
        },
        2,
      ) ?? String(value);
    return text.length > maxChars ? `${text.slice(0, maxChars)}\n… (truncated)` : text;
  } catch {
    return '[Unserializable value]';
  }
}

/** Read-only rendering of one field, formatted by its schema, name and value (see `resolveDisplay`). */
export function renderValue(value: unknown, key: string, schema?: SchemaObject, options: RenderValueOptions = {}): React.ReactNode {
  if (value === null || value === undefined || value === '') {
    return <Typography.Text type="secondary">-</Typography.Text>;
  }

  const hint = resolveDisplay(key, schema, value);
  switch (hint.kind) {
    case 'status':
      return <Tag color={toneColor(statusTone(value))}>{String(value)}</Tag>;
    case 'image':
      return isSafeImageSrc(value) ? (
        <img
          src={value.trim()}
          alt={key}
          loading="lazy"
          style={options.compact ? { width: 40, height: 40, objectFit: 'cover', borderRadius: 4 } : { maxWidth: 200, maxHeight: 200, borderRadius: 4 }}
        />
      ) : (
        String(value)
      );
    case 'url':
      return typeof value === 'string' && /^https?:\/\//i.test(value.trim()) ? (
        <a href={value.trim()} target="_blank" rel="noopener noreferrer">
          {value}
        </a>
      ) : (
        String(value)
      );
    case 'email':
      return isSafeEmail(value) ? <a href={`mailto:${value.trim()}`}>{value.trim()}</a> : String(value);
    case 'tags':
      return Array.isArray(value) ? value.map((item, index) => <Tag key={index}>{String(item)}</Tag>) : String(value);
    case 'json':
      return <pre style={{ margin: 0, fontSize: 12 }}>{safeJsonPreview(value)}</pre>;
    case 'currency':
    case 'percent':
    case 'number':
      return <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatDisplayValue(value, hint)}</span>;
    default:
      return formatDisplayValue(value, hint);
  }
}
