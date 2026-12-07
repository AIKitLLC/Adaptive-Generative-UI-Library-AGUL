import { describe, it, expect } from 'vite-plus/test';
import { extractPathParams, fillPathParams, joinUrl } from './generator.js';

describe('joinUrl', () => {
  it('preserves the version path in the base URL', () => {
    expect(joinUrl('https://example.test/v2', '/pet')).toBe('https://example.test/v2/pet');
  });

  it('keeps one slash at the join', () => {
    expect(joinUrl('https://example.test/v2/', '/pet')).toBe('https://example.test/v2/pet');
  });

  it('returns the path unchanged for an empty base URL', () => {
    expect(joinUrl('', '/pet')).toBe('/pet');
  });
});

describe('fillPathParams', () => {
  it('encodes a value when substituting a path parameter', () => {
    expect(fillPathParams('/pet/{petId}', { petId: 'cat dog/1' })).toBe('/pet/cat%20dog%2F1');
  });

  it('substitutes multiple path parameters', () => {
    expect(fillPathParams('/pet/{petId}/photos/{photoId}', { petId: '12', photoId: '34' })).toBe('/pet/12/photos/34');
  });

  it('leaves an undefined path parameter unchanged', () => {
    expect(fillPathParams('/pet/{petId}/photos/{photoId}', { petId: '12', photoId: undefined })).toBe(
      '/pet/12/photos/{photoId}',
    );
  });
});

describe('extractPathParams', () => {
  it('returns the parameter names in router path order', () => {
    expect(extractPathParams('/pet/:petId/photos/:photoId')).toEqual(['petId', 'photoId']);
  });

  it('returns no parameters for a literal path', () => {
    expect(extractPathParams('/pet/photos')).toEqual([]);
  });
});
