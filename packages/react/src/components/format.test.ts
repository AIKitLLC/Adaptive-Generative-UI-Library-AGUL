import { describe, it, expect } from 'vite-plus/test';
import {
  formatLabel,
  formatCellValue,
  isHttpUrl,
  isImageUrl,
  unwrapList,
  unwrapRecord,
} from './format.js';

describe('formatLabel', () => {
  it('splits camelCase, snake_case and kebab-case into consistent sentence case (Issue #70)', () => {
    expect(formatLabel('firstName')).toBe('First name');
    expect(formatLabel('created_at')).toBe('Created at');
    expect(formatLabel('user-id')).toBe('User id');
    expect(formatLabel('petId')).toBe('Pet id');
    expect(formatLabel('')).toBe('');
  });

  it('preserves uppercase acronyms while sentence-casing following words', () => {
    expect(formatLabel('userID')).toBe('User ID');
    expect(formatLabel('apiURL')).toBe('Api URL');
    expect(formatLabel('HTMLParser')).toBe('HTML parser');
    expect(formatLabel('ID')).toBe('ID');
  });
});

describe('formatCellValue', () => {
  it('shows a dash for nothing', () => {
    expect(formatCellValue(null)).toBe('-');
    expect(formatCellValue(undefined)).toBe('-');
    expect(formatCellValue('')).toBe('-');
  });

  it('shows booleans as words, objects as JSON and numbers as text', () => {
    expect(formatCellValue(true)).toBe('Yes');
    expect(formatCellValue(false)).toBe('No');
    expect(formatCellValue({ id: 1 })).toBe('{"id":1}');
    expect(formatCellValue(0)).toBe('0');
    expect(formatCellValue(42)).toBe('42');
  });
});

describe('isHttpUrl', () => {
  it('accepts http and https only', () => {
    expect(isHttpUrl('https://example.com/a')).toBe(true);
    expect(isHttpUrl('HTTP://example.com')).toBe(true);
    expect(isHttpUrl('ftp://example.com/a.png')).toBe(false);
    expect(isHttpUrl('example.com/a.png')).toBe(false);
    expect(isHttpUrl('/a.png')).toBe(false);
  });
});

describe('isImageUrl', () => {
  it('accepts an http image path, with or without a query string', () => {
    expect(isImageUrl('https://example.com/photo.JPG')).toBe(true);
    expect(isImageUrl('https://example.com/logo.webp?v=2')).toBe(true);
    expect(isImageUrl('https://example.com/pic.jpeg')).toBe(true);
  });

  it('refuses other extensions and non-URLs', () => {
    expect(isImageUrl('https://example.com/doc.pdf')).toBe(false);
    expect(isImageUrl('photo.png')).toBe(false);
  });
});

describe('unwrapList', () => {
  it('returns a plain array as it is', () => {
    expect(unwrapList([1, 2])).toEqual([1, 2]);
    expect(unwrapList([])).toEqual([]);
  });

  it('finds the array inside each envelope key', () => {
    expect(unwrapList({ data: [1] })).toEqual([1]);
    expect(unwrapList({ items: [2] })).toEqual([2]);
    expect(unwrapList({ results: [3] })).toEqual([3]);
    expect(unwrapList({ content: [4] })).toEqual([4]);
  });

  it('wraps an object with no array key, and gives nothing for a primitive', () => {
    expect(unwrapList({ name: 'x' })).toEqual([{ name: 'x' }]);
    expect(unwrapList(null)).toEqual([]);
    expect(unwrapList(7)).toEqual([]);
    expect(unwrapList('text')).toEqual([]);
  });
});

describe('unwrapRecord', () => {
  it('unwraps a data envelope with envelope keys only', () => {
    expect(unwrapRecord({ data: { id: 1 }, meta: { page: 1 } })).toEqual({ id: 1 });
    expect(unwrapRecord({ data: { id: 1 }, links: {}, success: true })).toEqual({ id: 1 });
  });

  it('leaves a record with an extra key alone', () => {
    const record = { data: { id: 1 }, name: 'x' };
    expect(unwrapRecord(record)).toBe(record);
  });

  it('leaves arrays, null and primitives alone', () => {
    const array = [{ id: 1 }];
    expect(unwrapRecord(array)).toBe(array);
    expect(unwrapRecord(null)).toBeNull();
    expect(unwrapRecord('x')).toBe('x');
    expect(unwrapRecord({ data: [1, 2] })).toEqual({ data: [1, 2] });
  });
});
