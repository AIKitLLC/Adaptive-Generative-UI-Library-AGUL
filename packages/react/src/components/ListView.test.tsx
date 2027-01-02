// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vite-plus/test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App } from 'antd';
import type { Resource, SchemaObject } from '@aikitstudio/agul-core';
import { AgulRuntimeProvider, type AgulRuntime } from '../runtime.js';
import { ListView } from './ListView.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const swrState: {
  data: { rows: Record<string, unknown>[]; total?: number } | undefined;
  error: unknown;
  isLoading: boolean;
  isValidating: boolean;
} = {
  data: undefined,
  error: undefined,
  isLoading: false,
  isValidating: false,
};

vi.mock('swr', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    default: () => ({
      data: swrState.data,
      error: swrState.error,
      isLoading: swrState.isLoading,
      isValidating: swrState.isValidating,
      mutate: async () => undefined,
    }),
    useSWRConfig: () => ({
      mutate: async () => undefined,
    }),
  };
});

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

const stubRuntime = {
  baseUrl: 'https://api.example.test',
  schemas: {},
  http: {
    get: async () => ({ data: [] }),
    delete: async () => ({ data: {} }),
  } as unknown as AgulRuntime['http'],
  fetch: globalThis.fetch,
  routeBase: '',
  resources: [],
} satisfies AgulRuntime;

const wideSchema: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    petName: { type: 'string' },
    statusCode: { type: 'string', enum: ['available', 'pending', 'sold'] },
    unitPrice: { type: 'number' },
    isVaccinated: { type: 'boolean' },
    shelterCity: { type: 'string' },
    seventhColumn: { type: 'string' },
    nestedMeta: { type: 'object', properties: { note: { type: 'string' } } },
    tagsList: { type: 'array', items: { type: 'string' } },
  },
};

function makeResource(overrides: Partial<Resource> = {}): Resource {
  return {
    key: overrides.key ?? 'pets',
    tag: 'pets',
    label: 'Pets',
    idParam: 'id',
    list: {
      method: 'get',
      apiEndpoint: '/pets',
      operationId: 'listPets',
      parameters: [
        { name: 'status', in: 'query', schema: { type: 'string', enum: ['available', 'sold'] } },
        { name: 'ownerName', in: 'query', schema: { type: 'string' } },
      ],
    },
    detail: { method: 'get', apiEndpoint: '/pets/{id}', operationId: 'getPet' },
    create: { method: 'post', apiEndpoint: '/pets', operationId: 'createPet' },
    update: { method: 'put', apiEndpoint: '/pets/{id}', operationId: 'updatePet' },
    remove: { method: 'delete', apiEndpoint: '/pets/{id}', operationId: 'deletePet' },
    recordSchema: wideSchema,
    paths: {
      list: '/pets',
      detail: '/pets/:id',
      create: '/pets/new',
      edit: '/pets/:id/edit',
    },
    ...overrides,
  };
}

function renderListMarkup(
  resource: Resource,
  result: { rows?: Record<string, unknown>[]; total?: number; error?: unknown; isLoading?: boolean },
): string {
  swrState.data = result.rows !== undefined ? { rows: result.rows, total: result.total } : undefined;
  swrState.error = result.error;
  swrState.isLoading = result.isLoading ?? false;
  swrState.isValidating = false;

  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/pets']}>
      <App>
        <AgulRuntimeProvider value={stubRuntime}>
          <Routes>
            <Route path="/pets" element={<ListView resource={resource} />} />
          </Routes>
        </AgulRuntimeProvider>
      </App>
    </MemoryRouter>,
  );
}

function mountList(
  resource: Resource,
  result: { rows?: Record<string, unknown>[]; total?: number; error?: unknown; isLoading?: boolean },
) {
  swrState.data = result.rows !== undefined ? { rows: result.rows, total: result.total } : undefined;
  swrState.error = result.error;
  swrState.isLoading = result.isLoading ?? false;
  swrState.isValidating = false;

  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <MemoryRouter initialEntries={['/pets']}>
        <App>
          <AgulRuntimeProvider value={stubRuntime}>
            <Routes>
              <Route path="/pets" element={<ListView resource={resource} />} />
            </Routes>
          </AgulRuntimeProvider>
        </App>
      </MemoryRouter>,
    );
  });
}

function setInputValue(el: HTMLInputElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  proto?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('ListView (Issue #62)', () => {
  it('derives at most 6 primitive columns with sentence-case labels and excludes object/array properties', () => {
    const resource = makeResource({ key: 'pets-schema-cols' });
    const html = renderListMarkup(resource, {
      rows: [
        {
          id: 1,
          petName: 'Fluffy',
          statusCode: 'available',
          unitPrice: 45,
          isVaccinated: true,
          shelterCity: 'Austin',
          seventhColumn: 'ShouldNotShow',
          nestedMeta: { note: 'hidden' },
          tagsList: ['cute'],
        },
      ],
    });

    expect(html).toContain('data-testid="agul-list-view"');
    expect(html).toContain('Id');
    expect(html).toContain('Pet name');
    expect(html).toContain('Status code');
    expect(html).toContain('Unit price');
    expect(html).toContain('Is vaccinated');
    expect(html).toContain('Shelter city');
    expect(html).not.toContain('Seventh column');
    expect(html).not.toContain('Nested meta');
    expect(html).not.toContain('Tags list');
    expect(html).toContain('Fluffy');
  });

  it('falls back to sample-row primitive keys when recordSchema is absent', () => {
    const resource = makeResource({
      key: 'pets-sample-fallback',
      recordSchema: undefined,
    });
    const html = renderListMarkup(resource, {
      rows: [
        {
          id: 42,
          nickName: 'Mochi',
          breedInfo: { group: 'hound' },
          weightKg: 8.5,
        },
      ],
    });

    expect(html).toContain('Id');
    expect(html).toContain('Nick name');
    expect(html).toContain('Weight kg');
    expect(html).toContain('Mochi');
    expect(html).not.toContain('Breed info');
  });

  it('renders empty state with Add the first one when create path exists, and omits it when read-only', () => {
    const writable = makeResource({ key: 'pets-empty-writable' });
    const writableHtml = renderListMarkup(writable, { rows: [] });
    expect(writableHtml).toContain('No pets yet');
    expect(writableHtml).toContain('Add the first one');

    const readOnly = makeResource({
      key: 'pets-empty-readonly',
      create: undefined,
      paths: { list: '/pets' },
    });
    const readOnlyHtml = renderListMarkup(readOnly, { rows: [] });
    expect(readOnlyHtml).toContain('No pets yet');
    expect(readOnlyHtml).not.toContain('Add the first one');
  });

  it('renders filtered empty state and Clear filters action when search yields zero matches', () => {
    const resource = makeResource({ key: 'pets-filtered-empty' });
    mountList(resource, {
      rows: [{ id: 1, petName: 'Fluffy', statusCode: 'available' }],
    });

    expect(host!.textContent).toContain('Fluffy');
    const search = host!.querySelector('[data-testid="agul-list-search"]') as HTMLInputElement;
    expect(search).not.toBeNull();

    act(() => setInputValue(search, 'does-not-exist'));
    expect(host!.textContent).toContain('Nothing matches the search or filters');
    expect(host!.textContent).toContain('Clear filters');
    expect(host!.textContent).not.toContain('No pets yet');
  });

  it('renders loading state without empty-state CTA and renders error alert with Retry on failure', () => {
    const loadingResource = makeResource({ key: 'pets-loading' });
    const loadingHtml = renderListMarkup(loadingResource, { isLoading: true });
    expect(loadingHtml).toContain('ant-spin-spinning');
    expect(loadingHtml).not.toContain('No pets yet');

    const errorResource = makeResource({ key: 'pets-error' });
    const errorHtml = renderListMarkup(errorResource, { error: new Error('network down') });
    expect(errorHtml).toContain('Failed to load data');
    expect(errorHtml).toContain('Retry');
  });

  it('renders View, Edit, Delete actions conditionally and exposes accessible aria-labels on toolbar controls', () => {
    const full = makeResource({ key: 'pets-full-actions' });
    const fullHtml = renderListMarkup(full, {
      rows: [{ id: 7, petName: 'Snowball', statusCode: 'available' }],
    });
    expect(fullHtml).toContain('data-testid="agul-action-view-7"');
    expect(fullHtml).toContain('data-testid="agul-action-edit-7"');
    expect(fullHtml).toContain('data-testid="agul-action-delete-7"');
    expect(fullHtml).toContain('Create New');
    expect(fullHtml).toContain('aria-label="Search Pets"');
    expect(fullHtml).toContain('aria-label="Refresh"');
    expect(fullHtml).toContain('aria-label="Status"');
    expect(fullHtml).toContain('aria-label="Owner name"');

    const viewOnly = makeResource({
      key: 'pets-view-only',
      create: undefined,
      update: undefined,
      remove: undefined,
      paths: { list: '/pets', detail: '/pets/:id' },
    });
    const viewOnlyHtml = renderListMarkup(viewOnly, {
      rows: [{ id: 7, petName: 'Snowball' }],
    });
    expect(viewOnlyHtml).toContain('data-testid="agul-action-view-7"');
    expect(viewOnlyHtml).not.toContain('data-testid="agul-action-edit-7"');
    expect(viewOnlyHtml).not.toContain('data-testid="agul-action-delete-7"');
    expect(viewOnlyHtml).not.toContain('Create New');

    const noActions = makeResource({
      key: 'pets-no-actions',
      detail: undefined,
      create: undefined,
      update: undefined,
      remove: undefined,
      paths: { list: '/pets' },
    });
    const noActionsHtml = renderListMarkup(noActions, {
      rows: [{ id: 7, petName: 'Snowball' }],
    });
    expect(noActionsHtml).not.toContain('>Actions<');
    expect(noActionsHtml).not.toContain('agul-action-');
  });
});
