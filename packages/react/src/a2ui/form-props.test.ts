import { describe, it, expect } from 'vite-plus/test';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import { bindingPath, initialValues, mergeValues, plainValues, readAgulFormProps } from './form-props.js';
import { AGUL_CATALOG_ID, agulFormDefinition, createAgulCatalog } from './index.js';

const schema = { type: 'object', properties: { name: { type: 'string' } } };
const action = { event: { name: 'save' } };

describe('readAgulFormProps', () => {
  it('reads a good form', () => {
    expect(readAgulFormProps({ schema, value: { '@path': '/f' }, action })).toMatchObject({ ok: true, valuePath: '/f', action });
  });

  it('flags what it cannot draw, without throwing', () => {
    for (const bad of [undefined, null, 5, [], { schema: 'x', value: { '@path': '/f' }, action }, { schema: { properties: { a: null } }, value: { '@path': '/f' }, action }]) {
      expect(readAgulFormProps(bad).ok).toBe(false);
    }
    expect(readAgulFormProps({ schema, action })).toMatchObject({ ok: false, message: expect.stringContaining('value') });
    expect(readAgulFormProps({ schema, value: { '@path': '/f' } })).toMatchObject({ ok: false, message: expect.stringContaining('action') });
  });
});

describe('value helpers', () => {
  it('reads 1.0 and 0.9 bindings', () => {
    expect(bindingPath({ '@path': '/a' })).toBe('/a');
    expect(bindingPath({ path: '/b' })).toBe('/b');
    expect(bindingPath({ '@path': 5 })).toBeUndefined();
    expect(bindingPath('/a')).toBeUndefined();
  });

  it('keeps only plain JSON', () => {
    expect(plainValues({ a: 1, b: undefined, c: () => 1, d: [1, 'x'] })).toEqual({ a: 1, d: [1, 'x'] });
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(plainValues(loop)).toEqual({});
    expect(initialValues('text')).toEqual({});
  });
});

describe('createAgulCatalog', () => {
  it('holds AgulForm under the AGUL catalog id', () => {
    const catalog = createAgulCatalog();
    expect(catalog.id).toBe(AGUL_CATALOG_ID);
    expect([...catalog.components.keys()]).toEqual(['AgulForm']);
  });

  it('adds AgulForm to the basic catalog under the host id', () => {
    const catalog = createAgulCatalog({ id: 'https://example.com/catalog.json', base: basicCatalog });
    expect(catalog.id).toBe('https://example.com/catalog.json');
    expect(catalog.components.has('AgulForm')).toBe(true);
    expect(catalog.components.has('Button')).toBe(true);
    expect(catalog.functions.size).toBe(basicCatalog.functions.size);
  });

  it('gives agents the JSON definition of AgulForm', () => {
    const definition = JSON.stringify(agulFormDefinition());
    expect(definition).toContain('"schema"');
    expect(definition).toContain('"value"');
    expect(definition).toContain('"action"');
    expect(definition).toContain('DataBinding');
  });
});

describe('mergeValues', () => {
  it('keeps stored keys the form does not draw', () => {
    expect(mergeValues({ id: 42, name: 'a' }, { name: 'b' })).toEqual({ id: 42, name: 'b' });
  });

  it('drops a field the user cleared', () => {
    expect(mergeValues({ id: 42, name: 'a' }, { name: undefined })).toEqual({ id: 42 });
  });

  it('starts empty when nothing usable is stored', () => {
    expect(mergeValues('x', { name: 'b' })).toEqual({ name: 'b' });
    expect(mergeValues(undefined, null)).toEqual({});
  });
});

describe('forbidden value paths', () => {
  it('refuses paths the data model would reject on submit', () => {
    for (const path of ['/__proto__', '/constructor/x', '/a/prototype']) {
      expect(readAgulFormProps({ schema, value: { '@path': path }, action }).ok).toBe(false);
    }
  });
});
