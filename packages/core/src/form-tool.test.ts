import { describe, it, expect } from 'vite-plus/test';
import { AGUL_FORM_TOOL_NAME, agulFormToolInputSchema, readFormToolInput } from './form-tool.js';

const schema = {
  type: 'object',
  title: 'Sick day',
  properties: { date: { type: 'string', format: 'date' }, reason: { type: 'string' } },
  required: ['date'],
};

describe('readFormToolInput', () => {
  it('reads schema, title, description and submit label', () => {
    expect(readFormToolInput({ schema, title: 'Take a day off', description: 'One line', submitLabel: 'Send' })).toEqual({
      schema,
      title: 'Take a day off',
      description: 'One line',
      submitLabel: 'Send',
    });
  });

  it('falls back to the schema title and description', () => {
    const input = readFormToolInput({ schema: { ...schema, description: 'From schema' } });
    expect(input?.title).toBe('Sick day');
    expect(input?.description).toBe('From schema');
    expect(input?.submitLabel).toBeUndefined();
  });

  it('accepts a schema sent as a JSON string', () => {
    expect(readFormToolInput({ schema: JSON.stringify(schema) })?.schema.properties).toEqual(schema.properties);
  });

  it('adds type object when the model left it out', () => {
    expect(readFormToolInput({ schema: { properties: { a: { type: 'string' } } } })?.schema.type).toBe('object');
  });

  it('returns undefined for input it cannot draw', () => {
    expect(readFormToolInput(undefined)).toBeUndefined();
    expect(readFormToolInput('text')).toBeUndefined();
    expect(readFormToolInput({})).toBeUndefined();
    expect(readFormToolInput({ schema: '{not json' })).toBeUndefined();
    expect(readFormToolInput({ schema: { type: 'object', properties: {} } })).toBeUndefined();
    expect(readFormToolInput({ schema: { type: 'array', properties: { a: {} } } })).toBeUndefined();
    expect(readFormToolInput({ schema: [] })).toBeUndefined();
  });

  it('ignores blank text fields', () => {
    expect(readFormToolInput({ schema: { properties: { a: {} } }, title: '  ', submitLabel: '' })).toEqual({
      schema: { properties: { a: {} }, type: 'object' },
      title: undefined,
      description: undefined,
      submitLabel: undefined,
    });
  });
});

describe('agulFormToolInputSchema', () => {
  it('requires schema and names the tool', () => {
    expect(agulFormToolInputSchema.required).toEqual(['schema']);
    expect(AGUL_FORM_TOOL_NAME).toBe('agul_form');
  });

  it('refuses a schema that alone would draw too much, such as many choice-card fields', () => {
    const cards = { type: 'string', 'x-agul-widget': 'choice-cards', enum: Array.from({ length: 200 }, (_, i) => `c${i}`) };
    const properties = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`f${i}`, cards]));
    expect(readFormToolInput({ schema: { type: 'object', properties } })).toBeUndefined();
    expect(readFormToolInput({ schema: { type: 'object', properties: { f: cards } } })).toBeDefined();
  });
});
