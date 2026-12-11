import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from 'antd';
import type { Resource } from '@aikitstudio/agul-core';

const swr = { data: undefined as unknown, error: undefined as unknown, isLoading: false, mutate: vi.fn() };
const navigate = vi.fn();
const remove = vi.fn();

vi.mock('swr', () => ({ default: () => swr }));
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: '7' }) }));
vi.mock('../runtime.js', () => ({
  useAgulRuntime: () => ({
    baseUrl: 'https://api.test',
    schemas: {},
    http: { get: vi.fn(), delete: remove },
    routeBase: '',
    fetch: vi.fn(),
  }),
  useAgulFetcher: () => () => Promise.resolve({}),
  useAgulNavigate: () => navigate,
  useRevalidateList: () => async () => undefined,
}));

import { DetailView } from './DetailView.js';

const html = (node: React.ReactNode) => renderToStaticMarkup(<App>{node}</App>);

const makeResource = (override: Partial<Resource> = {}): Resource =>
  ({
    name: 'pets',
    label: 'Pets',
    paths: { list: '/pets', edit: '/pets/{id}/edit', detail: '/pets/{id}' },
    list: { apiEndpoint: '/pets' },
    detail: { apiEndpoint: '/pets/{id}' },
    remove: { apiEndpoint: '/pets/{id}' },
    recordSchema: undefined,
    ...override,
  }) as unknown as Resource;

beforeEach(() => {
  swr.data = undefined;
  swr.error = undefined;
  swr.isLoading = false;
  swr.mutate = vi.fn();
  navigate.mockReset();
  remove.mockReset();
});

describe('DetailView', () => {
  it('renders a labelled row per field and formats the values by schema', () => {
    swr.data = { data: { id: 7, firstName: 'Ada', price: 1234.5 } };
    const out = html(
      <DetailView
        resource={makeResource({
          recordSchema: { type: 'object', properties: { price: { type: 'number' } } },
        })}
      />,
    );

    expect(out).toContain('data-testid="agul-detail-view"');
    expect(out).toContain('First Name');
    expect(out).toContain('Ada');
    expect(out).toContain('1,234.50');
    expect(out).not.toContain('firstName');
  });

  it('unwraps a data envelope and keeps metric fields out of the field list', () => {
    swr.data = { data: { name: 'Fluffy', revenue: 1200, cost: 300 }, meta: { page: 1 } };
    const out = html(
      <DetailView
        resource={makeResource({
          recordSchema: {
            type: 'object',
            properties: { revenue: { type: 'number' }, cost: { type: 'number' } },
          },
        })}
      />,
    );

    expect(out).toContain('Fluffy');
    // revenue and cost are metrics: one stat each, and not repeated in the field table
    expect(out.match(/Revenue/g)).toHaveLength(1);
    expect(out.match(/Cost/g)).toHaveLength(1);
    expect(out).not.toContain('page');
  });

  it('shows the empty state when the response holds no record', () => {
    swr.data = null;
    const out = html(<DetailView resource={makeResource()} />);

    expect(out).toContain('No data found for this resource');
    expect(out).not.toContain('ant-descriptions');
  });

  it('shows the load error with the server message and a retry button', () => {
    swr.error = { response: { data: { message: 'Pet 7 is gone' } } };
    const out = html(<DetailView resource={makeResource()} />);

    expect(out).toContain('Failed to load data');
    expect(out).toContain('Pet 7 is gone');
    expect(out).toContain('Retry');
  });

  it('renders edit, delete and back only when the resource offers them', () => {
    swr.data = { data: { name: 'Fluffy' } };
    const full = html(<DetailView resource={makeResource()} />);
    expect(full).toContain('data-testid="agul-detail-back"');
    expect(full).toContain('>Edit<');
    expect(full).toContain('data-testid="agul-detail-delete"');

    const bare = html(
      <DetailView
        resource={makeResource({ paths: { detail: '/pets/{id}' }, remove: undefined })}
      />,
    );
    expect(bare).not.toContain('data-testid="agul-detail-back"');
    expect(bare).not.toContain('>Edit<');
    expect(bare).not.toContain('data-testid="agul-detail-delete"');
  });
});
