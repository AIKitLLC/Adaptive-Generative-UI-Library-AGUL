import { describe, expect, it } from 'vite-plus/test';

import { formatCellValue, formatLabel, isHttpUrl, isImageUrl, unwrapList, unwrapRecord } from './format';

describe('formatLabel', () => {
  it('turns camelCase, underscores, and hyphens into sentence-like labels', () => {
    expect(formatLabel('firstName')).toBe('First Name');
    expect(formatLabel('created_at')).toBe('Created at');
    expect(formatLabel('user-id')).toBe('User id');
  });
});

describe('formatCellValue', () => {
  it('formats empty, boolean, object, and numeric values', () => {
    expect(formatCellValue(null)).toBe('-');
    expect(formatCellValue(undefined)).toBe('-');
    expect(formatCellValue('')).toBe('-');
    expect(formatCellValue(true)).toBe('Yes');
    expect(formatCellValue(false)).toBe('No');
    expect(formatCellValue(0)).toBe('0');
    expect(formatCellValue({ id: 1 })).toBe('{"id":1}');
  });
});

describe('URL helpers', () => {
  it('accepts HTTP(S) URLs only', () => {
    expect(isHttpUrl('https://example.com')).toBe(true);
    expect(isHttpUrl('HTTP://example.com')).toBe(true);
    expect(isHttpUrl('ftp://example.com/file')).toBe(false);
    expect(isHttpUrl('example.com')).toBe(false);
  });

  it('recognizes image extensions with optional query strings', () => {
    expect(isImageUrl('https://example.com/cat.JPG?size=large')).toBe(true);
    expect(isImageUrl('https://example.com/cat.png')).toBe(true);
    expect(isImageUrl('https://example.com/document.pdf')).toBe(false);
    expect(isImageUrl('not a URL')).toBe(false);
  });
});

describe('unwrapList', () => {
  it.each(['data', 'items', 'results', 'content'])('unwraps an array from %s', (key) => {
    const rows = [{ id: 1 }];
    expect(unwrapList({ [key]: rows })).toBe(rows);
  });

  it('returns arrays as-is and wraps other objects', () => {
    const rows = [1, 2];
    expect(unwrapList(rows)).toBe(rows);
    const record = { id: 1 };
    expect(unwrapList(record)).toEqual([record]);
  });

  it('returns an empty list for null and primitives', () => {
    expect(unwrapList(null)).toEqual([]);
    expect(unwrapList(undefined)).toEqual([]);
    expect(unwrapList('rows')).toEqual([]);
    expect(unwrapList(42)).toEqual([]);
  });
});

describe('unwrapRecord', () => {
  it('unwraps data from a record envelope', () => {
    const record = { id: 1 };
    expect(unwrapRecord({ data: record, meta: { total: 1 } })).toBe(record);
  });

  it('does not unwrap data when extra non-envelope keys are present', () => {
    const payload = { data: { id: 1 }, name: 'x' };
    expect(unwrapRecord(payload)).toBe(payload);
  });

  it('leaves arrays, null data, and primitive payloads unchanged', () => {
    const rows = [{ id: 1 }];
    expect(unwrapRecord(rows)).toBe(rows);
    const payload = { data: null, meta: {} };
    expect(unwrapRecord(payload)).toBe(payload);
    expect(unwrapRecord('record')).toBe('record');
  });
});
