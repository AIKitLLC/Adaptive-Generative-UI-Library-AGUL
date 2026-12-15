import type { AxiosInstance } from 'axios';
import { unwrapList } from '../components/format.js';

export type ListRow = Record<string, unknown>;

export interface ListPage {
  rows: ListRow[];
  total?: number;
}

/**
 * Normalizes a list API response + optional `X-Total-Count` header into a standard `ListPage`.
 * Supports common REST pagination envelopes (`total`, `totalCount`, `count`, `pagination.total`, `meta.total`).
 */
export function toListPage(body: unknown, totalHeader: unknown, rowsPath: string[] = []): ListPage {
  const located = rowsPath.reduce<unknown>(
    (node, key) => (node && typeof node === 'object' ? (node as ListRow)[key] : undefined),
    body,
  );
  const rows = Array.isArray(located) ? located : unwrapList(body);
  const envelope = body && typeof body === 'object' ? (body as ListRow) : {};
  const pagination =
    envelope.pagination && typeof envelope.pagination === 'object' ? (envelope.pagination as ListRow) : undefined;
  const meta = envelope.meta && typeof envelope.meta === 'object' ? (envelope.meta as ListRow) : undefined;
  const rawTotal =
    totalHeader ??
    envelope.total ??
    envelope.totalCount ??
    envelope.count ??
    pagination?.total ??
    pagination?.totalCount ??
    meta?.total ??
    meta?.totalCount;
  const total = rawTotal === undefined || rawTotal === null || rawTotal === '' ? Number.NaN : Number(rawTotal);
  return {
    rows: rows.filter((row): row is ListRow => !!row && typeof row === 'object'),
    total: Number.isFinite(total) && total >= 0 ? total : undefined,
  };
}

export async function fetchListPage(http: AxiosInstance, url: string, rowsPath: string[] = []): Promise<ListPage> {
  const res = await http.get(url);
  return toListPage(res.data, res.headers?.['x-total-count'], rowsPath);
}
