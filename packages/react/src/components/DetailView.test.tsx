import { describe, it, expect, vi } from 'vite-plus/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App } from 'antd';
import type { Resource, SchemaObject } from '@aikitstudio/agul-core';
import { DetailView } from './DetailView.js';

const state: { data: unknown; error: unknown; isLoading: boolean } = {
  data: undefined,
  error: undefined,
  isLoading: false,
};

vi.mock('swr', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    default: () => ({
      data: state.data,
      error: state.error,
      isLoading: state.isLoading,
      mutate: async () => undefined,
    }),
  };
});

const schema: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    name: { type: 'string' },
    status: { type: 'string', enum: ['available', 'pending', 'sold'], description: 'Availability' },
    price: { type: 'number' },
    notes: { type: 'string' },
  },
};

const petResource: Resource = {
  key: 'pets',
  tag: 'pets',
  label: 'Pet',
  idParam: 'id',
  list: { method: 'get', apiEndpoint: '/pets', operationId: 'listPets' },
  detail: { method: 'get', apiEndpoint: '/pets/{id}', operationId: 'getPet', summary: 'Pet detail' },
  update: { method: 'put', apiEndpoint: '/pets/{id}', operationId: 'updatePet' },
  remove: { method: 'delete', apiEndpoint: '/pets/{id}', operationId: 'deletePet' },
  recordSchema: schema,
  paths: { list: '/pets', detail: '/pets/:id', edit: '/pets/:id/edit' },
};

const fluffy = { id: 7, name: 'Fluffy', status: 'available', price: 1234.5, notes: '' };

function renderDetail(resource: Resource, result: { data?: unknown; error?: unknown; isLoading?: boolean }): string {
  state.data = result.data;
  state.error = result.error;
  state.isLoading = result.isLoading ?? false;
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/pets/7']}>
      <App>
        <Routes>
          <Route path="/pets/:id" element={<DetailView resource={resource} />} />
        </Routes>
      </App>
    </MemoryRouter>,
  );
}

describe('DetailView', () => {
  it('renders the title, the field labels and the formatted values', () => {
    const html = renderDetail(petResource, { data: fluffy });
    const price = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(1234.5);
    expect(html).toContain('data-testid="agul-detail-view"');
    expect(html).toContain('Pet detail');
    expect(html).toContain('Name');
    expect(html).toContain('Fluffy');
    expect(html).toContain('Status');
    expect(html).toContain('ant-tag');
    expect(html).toContain('available');
    expect(html).toContain(price);
    expect(html).not.toContain('No data found');
  });

  it('offers Edit, Delete and Back only when the resource declares them', () => {
    const html = renderDetail(petResource, { data: fluffy });
    expect(html).toContain('Edit</span>');
    expect(html).toContain('data-testid="agul-detail-delete"');
    expect(html).toContain('data-testid="agul-detail-back"');

    const readOnly: Resource = {
      key: 'pets',
      tag: 'pets',
      label: 'Pet',
      detail: petResource.detail,
      recordSchema: schema,
      paths: { detail: '/pets/:id' },
    };
    const bare = renderDetail(readOnly, { data: fluffy });
    expect(bare).not.toContain('Edit</span>');
    expect(bare).not.toContain('agul-detail-delete');
    expect(bare).not.toContain('agul-detail-back');
  });

  it('keeps Back when only the list path, or only the id parameter, is declared', () => {
    const listOnly: Resource = {
      key: 'pets',
      tag: 'pets',
      label: 'Pet',
      list: petResource.list,
      detail: petResource.detail,
      recordSchema: schema,
      paths: { list: '/pets', detail: '/pets/:id' },
    };
    expect(renderDetail(listOnly, { data: fluffy })).toContain('agul-detail-back');

    const idOnly: Resource = {
      key: 'pets',
      tag: 'pets',
      label: 'Pet',
      idParam: 'id',
      detail: petResource.detail,
      recordSchema: schema,
      paths: { detail: '/pets/:id' },
    };
    expect(renderDetail(idOnly, { data: fluffy })).toContain('agul-detail-back');
  });

  it('shows the loading skeleton while the record is on its way', () => {
    const html = renderDetail(petResource, { isLoading: true });
    expect(html).toContain('ant-skeleton');
    expect(html).not.toContain('No data found');
  });

  it('shows the empty state instead of an empty card when the response has no record', () => {
    const html = renderDetail(petResource, { data: null });
    expect(html).toContain('No data found for this resource');
    expect(html).not.toContain('data-testid="agul-detail-delete"');
  });

  it('shows the load failure and a retry action on an error', () => {
    const html = renderDetail(petResource, { error: new Error('boom') });
    expect(html).toContain('Failed to load data');
    expect(html).toContain('Retry');
    expect(html).not.toContain('Fluffy');
  });
});
