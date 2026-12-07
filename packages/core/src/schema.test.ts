import { describe, it, expect } from 'vitest'
import { dereferenceSchema, findListRows, getListItemSchema } from './schema.js'

describe('findListRows', () => {
  const schemas: Record<string, SchemaObject> = {}

  it('returns the array items directly when schema is an array', () => {
    const result = findListRows({ type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } })
    expect(result).toEqual({ path: [], schema: { type: 'object', properties: { id: { type: 'string' } } } })
  })

  it('finds array under conventional envelope keys (data, items, results, etc.)', () => {
    for (const key of ['data', 'items', 'results', 'content', 'entries', 'records', 'values', 'nodes', 'edges']) {
      const result = findListRows({
        type: 'object',
        properties: { [key]: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } } }
      })
      expect(result).toEqual({ path: [key], schema: { type: 'object', properties: { id: { type: 'string' } } } })
    }
  })

  it('finds the only array-of-objects property when no envelope key matches', () => {
    const result = findListRows({
      type: 'object',
      properties: { calls: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } }, page: { type: 'number' } }
    })
    expect(result).toEqual({ path: ['calls'], schema: { type: 'object', properties: { id: { type: 'string' } } } })
  })

  it('returns undefined when no array-of-objects is found', () => {
    const result = findListRows({ type: 'object', properties: { name: { type: 'string' }, count: { type: 'number' } } })
    expect(result).toBeUndefined()
  })

  it('handles one level of nested object wrapping the array', () => {
    const result = findListRows({
      type: 'object',
      properties: { topic_list: { type: 'object', properties: { topics: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } } } }
    })
    expect(result).toEqual({ path: ['topic_list', 'topics'], schema: { type: 'object' } })
  })

  it('does not recurse deeper than one level when nested=false', () => {
    const result = findListRows({
      type: 'object',
      properties: { outer: { type: 'object', properties: { inner: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } } } } }
    }, false)
    expect(result).toBeUndefined()
  })

  it('returns undefined for empty schema', () => {
    expect(findListRows({})).toBeUndefined()
  })

  it('returns undefined for non-object schema', () => {
    expect(findListRows('string' as any)).toBeUndefined()
  })
})

describe('getListItemSchema', () => {
  it('returns the item schema when findListRows succeeds', () => {
    const itemSchema = { type: 'object', properties: { id: { type: 'string' } } }
    const result = getListItemSchema({ type: 'array', items: itemSchema })
    expect(result).toEqual(itemSchema)
  })

  it('returns undefined when findListRows fails', () => {
    const result = getListItemSchema({ type: 'object', properties: { name: { type: 'string' } } })
    expect(result).toBeUndefined()
  })
})

describe('dereferenceSchema', () => {
  const schemas = {
    Pet: { type: 'object', properties: { name: { type: 'string' } } },
    PetWithRef: { $ref: '#/components/schemas/Pet' },
    PetAllOf: { allOf: [{ $ref: '#/components/schemas/Pet' }, { type: 'object', properties: { age: { type: 'integer' } } }] },
    Recursive: { type: 'object', properties: { pet: { $ref: '#/components/schemas/Recursive' } } }
  }

  it('resolves a simple $ref', () => {
    const result = dereferenceSchema({ $ref: '#/components/schemas/Pet' }, schemas)
    expect(result).toEqual({ type: 'object', properties: { name: { type: 'string' } } })
  })

  it('merges allOf with $ref', () => {
    const result = dereferenceSchema({ $ref: '#/components/schemas/PetAllOf' }, schemas)
    expect(result).toEqual({ type: 'object', properties: { name: { type: 'string' }, age: { type: 'integer' } } })
  })

  it('handles max ref depth', () => {
    const result = dereferenceSchema({ $ref: '#/components/schemas/Recursive' }, schemas, 1)
    expect(result).toEqual({ type: 'object', title: 'Recursive' })
  })

  it('returns undefined for undefined input', () => {
    expect(dereferenceSchema(undefined, schemas)).toBeUndefined()
  })
})
