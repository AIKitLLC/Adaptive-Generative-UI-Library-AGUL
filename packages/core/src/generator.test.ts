import { describe, it, expect } from 'vitest'
import {
  extractPathParams,
  resolveRecordIdField,
  buildRouterPath,
  buildPathParamsFromRecord,
  formatTagName,
  formatPathName,
  groupRoutesByTag,
  generateMenu,
} from './generator.js'

describe('extractPathParams', () => {
  it('extracts path parameters from a React Router path', () => {
    expect(extractPathParams('/api/users/:id')).toEqual(['id'])
    expect(extractPathParams('/api/users/:userId/posts/:postId')).toEqual(['userId', 'postId'])
    expect(extractPathParams('/api/users')).toEqual([])
    expect(extractPathParams('/')).toEqual([])
  })
})

describe('resolveRecordIdField', () => {
  const record = { id: '123', _id: '456', uuid: '789', ID: 'abc', customId: 'xyz' }

  it('returns the param name if it exists on the record', () => {
    expect(resolveRecordIdField(record, 'id')).toBe('id')
    expect(resolveRecordIdField(record, '_id')).toBe('_id')
    expect(resolveRecordIdField(record, 'uuid')).toBe('uuid')
  })

  it('falls back to COMMON_ID_FIELDS when param name not on record', () => {
    expect(resolveRecordIdField(record, 'petId')).toBe('id')
    expect(resolveRecordIdField({ petId: '1' }, 'petId')).toBe('petId')
  })

  it('falls back to first key when no common id field matches', () => {
    expect(resolveRecordIdField({ custom: 'x' }, 'id')).toBe('custom')
  })
})

describe('buildRouterPath', () => {
  it('substitutes path parameters from record', () => {
    expect(buildRouterPath('/api/users/:id', { id: '123' })).toBe('/api/users/123')
    expect(buildRouterPath('/api/users/:userId/posts/:postId', { userId: '1', postId: '2' })).toBe('/api/users/1/posts/2')
  })

  it('uses common id field fallback', () => {
    expect(buildRouterPath('/api/pets/:petId', { id: '42' })).toBe('/api/pets/42')
  })

  it('leaves parameter unsubstituted if value is null/undefined', () => {
    expect(buildRouterPath('/api/users/:id', { id: null })).toBe('/api/users/:id')
    expect(buildRouterPath('/api/users/:id', { id: undefined })).toBe('/api/users/:id')
  })

  it('leaves path unchanged when no params', () => {
    expect(buildRouterPath('/api/users', {})).toBe('/api/users')
  })
})

describe('buildPathParamsFromRecord', () => {
  it('builds OpenAPI path params from record', () => {
    const record = { petId: '123', name: 'Fido' }
    const endpoint = '/pets/{petId}/name/{name}'
    expect(buildPathParamsFromRecord(endpoint, record)).toEqual({ petId: '123', name: 'Fido' })
  })

  it('skips params not in record', () => {
    const record = { petId: '123' }
    const endpoint = '/pets/{petId}/name/{name}'
    expect(buildPathParamsFromRecord(endpoint, record)).toEqual({ petId: '123' })
  })

  it('handles endpoints without path params', () => {
    expect(buildPathParamsFromRecord('/pets', { id: '1' })).toEqual({})
  })
})

describe('formatTagName', () => {
  it('formats tag name with spaces and capitalization', () => {
    expect(formatTagName('user_management')).toBe('User Management')
    expect(formatTagName('pet-store')).toBe('Pet Store')
    expect(formatTagName('single')).toBe('Single')
  })
})

describe('formatPathName', () => {
  it('formats path for display', () => {
    expect(formatPathName('/api/users/:id')).toBe('Api > Users')
    expect(formatPathName('/pets/:petId/visits')).toBe('Pets > Visits')
    expect(formatPathName('/')).toBe('')
  })
})

describe('groupRoutesByTag', () => {
  it('groups routes by tag', () => {
    const routes = [
      { tag: 'users', path: '/users' },
      { tag: 'pets', path: '/pets' },
      { tag: 'users', path: '/users/:id' },
    ]
    const grouped = groupRoutesByTag(routes)
    expect(grouped.users).toHaveLength(2)
    expect(grouped.pets).toHaveLength(1)
  })

  it('uses default tag when not provided', () => {
    const routes = [{ path: '/orphan' }]
    const grouped = groupRoutesByTag(routes)
    expect(grouped.default).toHaveLength(1)
  })
})

describe('generateMenu', () => {
  it('creates menu items from grouped routes', () => {
    const grouped = {
      users: [
        { path: '/users', component: 'list', summary: 'Users' },
        { path: '/users/:id', component: 'detail' },
      ],
      pets: [
        { path: '/pets', component: 'list', summary: 'Pets' },
      ],
    }
    const menu = generateMenu(grouped)
    expect(menu).toHaveLength(2)
    expect(menu[0].label).toBe('Users')
    expect(menu[0].children).toHaveLength(1)
    expect(menu[1].label).toBe('Pets')
    expect(menu[1].children).toHaveLength(1)
  })

  it('excludes non-list routes and routes with params', () => {
    const grouped = {
      users: [
        { path: '/users', component: 'list' },
        { path: '/users/:id', component: 'detail' },
      ],
    }
    const menu = generateMenu(grouped)
    expect(menu[0].children).toHaveLength(1)
    expect(menu[0].children[0].key).toBe('/users')
  })
})
