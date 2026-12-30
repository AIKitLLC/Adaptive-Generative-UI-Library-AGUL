import React from 'react';
import { Table, Button, Space, Popconfirm, Card, Input, Select, Alert, Empty, Tooltip, Pagination, Segmented, Breadcrumb, type TableColumnsType, App } from 'antd';
import { EyeOutlined, EditOutlined, DeleteOutlined, PlusOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons';
import { useParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import {
  buildApiUrl,
  buildListApiUrl,
  buildPathParamsFromRecord,
  buildRouterPath,
  getDefaultListQueryState,
  getResourceAncestors,
  isPrimitiveSchema,
  parseListQueryBindings,
  planRows,
  resolveRecordIdField,
  withFallbackPagination,
  type ListQueryParamBinding,
  type ListQueryState,
  type Resource,
} from '@aikitstudio/agul-core';
import { useAgulNavigate, useAgulRuntime, useRevalidateList } from '../runtime.js';
import { describeApiError } from '../http/errors.js';
import { fetchListPage, type ListRow } from '../http/list-page.js';
import { prefetchListPage } from '../http/preload.js';
import { formatLabel } from './format.js';
import { renderValue } from './values.js';
import { CardGrid } from './present/CardGrid.js';
import { TimelineView } from './present/TimelineView.js';

type Row = ListRow;
type ListMode = 'table' | 'cards' | 'timeline';

interface ListViewProps {
  resource: Resource;
}

const MAX_COLUMNS = 6;
const SEARCH_DEBOUNCE_MS = 300;
const MAX_REMEMBERED_LISTS = 64;

/** Bounded LRU list state per list (resource + path params) so "back" returns to the same page without leaking memory. */
const rememberedState = new Map<string, ListQueryState>();

function getRememberedState(key: string): ListQueryState | undefined {
  const existing = rememberedState.get(key);
  if (!existing) return undefined;
  rememberedState.delete(key);
  rememberedState.set(key, existing);
  return existing;
}

function setRememberedState(key: string, value: ListQueryState): void {
  if (rememberedState.has(key)) {
    rememberedState.delete(key);
  } else if (rememberedState.size >= MAX_REMEMBERED_LISTS) {
    const oldest = rememberedState.keys().next().value;
    if (oldest !== undefined) rememberedState.delete(oldest);
  }
  rememberedState.set(key, value);
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return 1;
  if (b === undefined || b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

export const ListView: React.FC<ListViewProps> = ({ resource }) => {
  const list = resource.list!;
  const { baseUrl, http, resources = [], defaultPageSize, dataCacheTtlMs = 30_000 } = useAgulRuntime();
  const ancestors = React.useMemo(
    () => (resource.parentKey && resources.length ? getResourceAncestors(resource.key, resources) : []),
    [resource.parentKey, resource.key, resources],
  );
  const { mutate: globalMutate } = useSWRConfig();
  const navigate = useAgulNavigate();
  const revalidate = useRevalidateList(resource);
  const routeParams = useParams();
  const { message } = App.useApp();

  const queryBindings = React.useMemo(
    () => withFallbackPagination(parseListQueryBindings(list.parameters)),
    [list.parameters],
  );
  const hasServerPagination = queryBindings.some((b) => b.role === 'page' || b.role === 'offset');
  const searchBinding = queryBindings.find((b) => b.role === 'search');
  const filterBindings = queryBindings.filter((b) => b.role === 'filter');

  const stateKey = `${resource.key}|${JSON.stringify(routeParams)}`;
  const [queryState, setQueryState] = React.useState<ListQueryState>(() => {
    const saved = getRememberedState(stateKey);
    if (saved) return saved;
    const defaults = getDefaultListQueryState(queryBindings);
    return defaultPageSize ? { ...defaults, pageSize: defaultPageSize } : defaults;
  });
  React.useEffect(() => {
    setRememberedState(stateKey, queryState);
  }, [stateKey, queryState]);
  const [selectedKeys, setSelectedKeys] = React.useState<React.Key[]>([]);
  const [bulkDeleting, setBulkDeleting] = React.useState(false);

  // typing in server-side search or text filters waits for a pause before querying
  const requestState = useDebounced(queryState, SEARCH_DEBOUNCE_MS);
  const effectiveState =
    requestState.page === queryState.page && requestState.pageSize === queryState.pageSize ? requestState : queryState;

  const listUrl = buildListApiUrl(baseUrl, list.apiEndpoint, queryBindings, effectiveState, routeParams);
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    listUrl,
    (url: string) => fetchListPage(http, url, list.rowsPath),
    { keepPreviousData: true, dedupingInterval: dataCacheTtlMs },
  );

  const rows = React.useMemo(
    () =>
      (data?.rows ?? []).map((row, index): Row => {
        const idField = resolveRecordIdField(row, resource.idParam ?? 'id');
        return { ...row, key: String(row[idField] ?? index) };
      }),
    [data, resource.idParam],
  );

  const filteredRows = React.useMemo(() => {
    const query = queryState.search.trim().toLowerCase();
    if (searchBinding || !query) return rows;
    return rows.filter((row) =>
      Object.values(row).some((value) => value !== null && typeof value !== 'object' && String(value).toLowerCase().includes(query)),
    );
  }, [rows, queryState.search, searchBinding]);

  const visibleRows = React.useMemo(() => {
    if (hasServerPagination) return filteredRows;
    const start = (queryState.page - 1) * queryState.pageSize;
    return filteredRows.slice(start, start + queryState.pageSize);
  }, [filteredRows, queryState.page, queryState.pageSize, hasServerPagination]);

  const total = hasServerPagination
    ? data?.total ??
      (queryState.page - 1) * queryState.pageSize +
        rows.length +
        (rows.length === queryState.pageSize ? 1 : 0)
    : filteredRows.length;

  // Background prefetch page + 1 into SWR for server-paginated lists so "Next Page" renders at 0 ms.
  React.useEffect(() => {
    if (!hasServerPagination || !data || isLoading) return;
    if (effectiveState.page * effectiveState.pageSize >= total) return;
    const nextState: ListQueryState = { ...effectiveState, page: effectiveState.page + 1 };
    const nextUrl = buildListApiUrl(baseUrl, list.apiEndpoint, queryBindings, nextState, routeParams);
    if (nextUrl === listUrl) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void prefetchListPage({
        url: nextUrl,
        http,
        rowsPath: list.rowsPath,
        mutate: globalMutate,
        ttlMs: dataCacheTtlMs,
        signal: controller.signal,
      });
    }, 60);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    hasServerPagination,
    data,
    isLoading,
    effectiveState,
    total,
    baseUrl,
    list.apiEndpoint,
    list.rowsPath,
    queryBindings,
    routeParams,
    listUrl,
    http,
    globalMutate,
    dataCacheTtlMs,
  ]);

  const deleteRecord = React.useCallback(
    async (record: Row) => {
      const remove = resource.remove!;
      const pathParams = { ...routeParams, ...buildPathParamsFromRecord(remove.apiEndpoint, record) };
      await http.delete(buildApiUrl(baseUrl, remove.apiEndpoint, pathParams));
    },
    [resource.remove, routeParams, http, baseUrl],
  );

  const handleDelete = React.useCallback(
    async (record: Row) => {
      try {
        await deleteRecord(record);
        message.success('Deleted');
        setSelectedKeys((keys) => keys.filter((key) => key !== record.key));
        await revalidate(routeParams);
      } catch (err) {
        message.error(`Delete failed — ${describeApiError(err).message}`);
      }
    },
    [deleteRecord, revalidate, routeParams, message],
  );

  const handleBulkDelete = async () => {
    const targets = rows.filter((row) => selectedKeys.includes(row.key as string));
    setBulkDeleting(true);
    const failures: string[] = [];
    for (const record of targets) {
      try {
        await deleteRecord(record);
      } catch (err) {
        failures.push(`${String(record.key)}: ${describeApiError(err).message}`);
      }
    }
    setBulkDeleting(false);
    setSelectedKeys([]);
    await revalidate(routeParams);
    if (failures.length === 0) message.success(`Deleted ${targets.length} item${targets.length === 1 ? '' : 's'}`);
    else message.error(`${failures.length} of ${targets.length} deletes failed — ${failures[0]}`);
  };

  const goToRecord = React.useCallback(
    (path: string | undefined, record: Row) => {
      if (!path) return;
      const target = buildRouterPath(path, { ...routeParams, ...record });
      if (!target.includes(':')) navigate(target, { state: { record } });
    },
    [routeParams, navigate],
  );

  const schemaProperties = resource.recordSchema?.properties;
  // Only depend on sample row when the schema does not declare properties (keeps Table columns referentially stable)
  const sampleRow = schemaProperties ? undefined : rows[0];

  const columns = React.useMemo<TableColumnsType<Row>>(() => {
    const keys = schemaProperties
      ? Object.keys(schemaProperties).filter((key) => isPrimitiveSchema(schemaProperties[key]))
      : Object.keys(sampleRow ?? {}).filter((key) => key !== 'key' && (sampleRow![key] === null || typeof sampleRow![key] !== 'object'));

    const dataColumns: TableColumnsType<Row> = keys.slice(0, MAX_COLUMNS).map((key) => ({
      title: formatLabel(key),
      dataIndex: key,
      key,
      ellipsis: true,
      sorter: (a: Row, b: Row) => compareValues(a[key], b[key]),
      render: (value: unknown) => renderValue(value, key, schemaProperties?.[key], { compact: true }),
    }));

    const { paths, remove } = resource;
    if (!paths.detail && !paths.edit && !remove) return dataColumns;

    return [
      ...dataColumns,
      {
        title: 'Actions',
        key: 'actions',
        fixed: 'right',
        width: 220,
        render: (_: unknown, record: Row) => (
          <Space size="small" onClick={(event) => event.stopPropagation()}>
            {paths.detail && (
              <Button
                type="link"
                size="small"
                icon={<EyeOutlined />}
                data-testid={`agul-action-view-${record.key}`}
                onClick={() => goToRecord(paths.detail, record)}
              >
                View
              </Button>
            )}
            {paths.edit && (
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                data-testid={`agul-action-edit-${record.key}`}
                onClick={() => goToRecord(paths.edit, record)}
              >
                Edit
              </Button>
            )}
            {remove && (
              <Popconfirm
                title="Delete this item?"
                description="This can't be undone."
                onConfirm={() => handleDelete(record)}
                okText="Yes"
                okButtonProps={{ danger: true }}
                cancelText="No"
              >
                <Button
                  type="link"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  data-testid={`agul-action-delete-${record.key}`}
                >
                  Delete
                </Button>
              </Popconfirm>
            )}
          </Space>
        ),
      },
    ];
  }, [resource, schemaProperties, sampleRow, goToRecord, handleDelete]);

  // Cards / timeline are offered when the rows suit them; the table stays the default unless the
  // schema pins a view with `x-agul-present`.
  const rowPlan = React.useMemo(() => planRows(rows, resource.recordSchema), [rows, resource.recordSchema]);
  const offeredMode = rowPlan.kind === 'cards' || rowPlan.kind === 'timeline' ? rowPlan.kind : undefined;
  const [chosenMode, setChosenMode] = React.useState<ListMode | undefined>(undefined);
  const pinnedMode = resource.recordSchema?.['x-agul-present'] === offeredMode ? offeredMode : undefined;
  const mode: ListMode = offeredMode ? chosenMode ?? pinnedMode ?? 'table' : 'table';
  const openDetail = resource.paths.detail ? (record: Row) => goToRecord(resource.paths.detail, record) : undefined;

  const pagination = React.useMemo(
    () => ({
      current: queryState.page,
      pageSize: queryState.pageSize,
      total,
      showSizeChanger: true,
      pageSizeOptions: ['10', '20', '50', '100'],
      showQuickJumper: total > queryState.pageSize * 2,
      showTotal: (count: number, range: [number, number]) =>
        count > 0 ? `${range[0]}–${range[1]} of ${count} items` : 'Total 0 items',
      onChange: (page: number, pageSize?: number) =>
        setQueryState((current) => ({
          ...current,
          page: pageSize && pageSize !== current.pageSize ? 1 : page,
          pageSize: pageSize ?? current.pageSize,
        })),
    }),
    [queryState.page, queryState.pageSize, total],
  );

  const updateQueryState = (patch: Partial<ListQueryState>) => {
    setQueryState((current) => ({ ...current, page: 1, ...patch }));
  };

  const createButton = resource.paths.create && (
    <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate(buildRouterPath(resource.paths.create!, routeParams))}>
      Create New
    </Button>
  );
  const filtered = !!queryState.search.trim() || Object.values(queryState.filters).some(Boolean);

  return (
    <Card data-testid="agul-list-view" title={resource.label} extra={createButton}>
      {ancestors.length > 1 && (
        <Breadcrumb
          style={{ marginBottom: 12 }}
          data-testid="agul-list-breadcrumb"
          items={ancestors.map((anc, idx) => {
            const isLast = idx === ancestors.length - 1;
            const path = anc.paths.list ? buildRouterPath(anc.paths.list, routeParams) : undefined;
            return {
              title:
                !isLast && path && !path.includes(':') ? (
                  <a
                    href={path}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(path);
                    }}
                  >
                    {anc.label}
                  </a>
                ) : (
                  anc.label
                ),
            };
          })}
        />
      )}
      <Space wrap style={{ marginBottom: 16 }}>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Search"
          aria-label={`Search ${resource.label}`}
          value={queryState.search}
          data-testid="agul-list-search"
          onChange={(event) => updateQueryState({ search: event.target.value })}
          style={{ width: 240 }}
        />
        {filterBindings.map((binding) => (
          <FilterControl
            key={binding.name}
            binding={binding}
            value={queryState.filters[binding.name]}
            onChange={(value) => updateQueryState({ filters: { ...queryState.filters, [binding.name]: value } })}
          />
        ))}
        <Tooltip title="Refresh">
          <Button
            icon={<ReloadOutlined spin={isValidating && !isLoading} />}
            aria-label="Refresh"
            onClick={() => mutate()}
            data-testid="agul-list-refresh"
          />
        </Tooltip>
        {offeredMode && (
          <Segmented<ListMode>
            data-testid="agul-list-mode"
            value={mode}
            onChange={setChosenMode}
            options={[
              { label: 'Table', value: 'table' },
              { label: offeredMode === 'cards' ? 'Cards' : 'Timeline', value: offeredMode },
            ]}
          />
        )}
        {resource.remove && selectedKeys.length > 0 && (
          <Popconfirm
            title={`Delete ${selectedKeys.length} selected item${selectedKeys.length === 1 ? '' : 's'}?`}
            description="This can't be undone."
            onConfirm={handleBulkDelete}
            okText="Delete"
            okButtonProps={{ danger: true }}
          >
            <Button danger icon={<DeleteOutlined />} loading={bulkDeleting} data-testid="agul-list-bulk-delete">
              Delete selected ({selectedKeys.length})
            </Button>
          </Popconfirm>
        )}
      </Space>
      {error && (
        <Alert
          style={{ marginBottom: 16 }}
          type="error"
          showIcon
          title="Failed to load data"
          description={describeApiError(error).message}
          action={
            <Button size="small" onClick={() => mutate()}>
              Retry
            </Button>
          }
        />
      )}
      {(!error || data) && mode !== 'table' && (
        <>
          {mode === 'cards' ? (
            <CardGrid rows={visibleRows} plan={rowPlan} onOpen={openDetail} rowKey={(row) => String(row.key)} />
          ) : (
            <TimelineView rows={visibleRows} plan={rowPlan} onOpen={openDetail} />
          )}
          <Pagination style={{ marginTop: 16, textAlign: 'right' }} {...pagination} />
        </>
      )}
      {(!error || data) && mode === 'table' && (
        <Table
          data-testid="agul-list-table"
          columns={columns}
          dataSource={visibleRows}
          loading={isLoading}
          rowSelection={
            resource.remove ? { selectedRowKeys: selectedKeys, onChange: setSelectedKeys, preserveSelectedRowKeys: false } : undefined
          }
          onRow={(record) =>
            resource.paths.detail
              ? { onDoubleClick: () => goToRecord(resource.paths.detail, record), style: { cursor: 'pointer' } }
              : {}
          }
          locale={{
            emptyText: isLoading ? (
              <div style={{ height: 120 }} />
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={filtered ? 'Nothing matches the search or filters' : `No ${resource.label.toLowerCase()} yet`}
              >
                {filtered ? (
                  <Button onClick={() => updateQueryState({ search: '', filters: {} })}>Clear filters</Button>
                ) : (
                  resource.paths.create && (
                    <Button icon={<PlusOutlined />} onClick={() => navigate(buildRouterPath(resource.paths.create!, routeParams))}>
                      Add the first one
                    </Button>
                  )
                )}
              </Empty>
            ),
          }}
          pagination={pagination}
          scroll={{ x: 'max-content' }}
        />
      )}
    </Card>
  );
};

function FilterControl({
  binding,
  value,
  onChange,
}: {
  binding: ListQueryParamBinding;
  value?: string;
  onChange: (value: string) => void;
}) {
  const label = formatLabel(binding.name);
  const options = binding.schema?.enum ?? (binding.schema?.type === 'boolean' ? ['true', 'false'] : undefined);

  if (options?.length) {
    return (
      <Select
        allowClear
        value={value || undefined}
        placeholder={label}
        aria-label={label}
        data-testid={`agul-list-filter-${binding.name}`}
        style={{ minWidth: 160 }}
        options={options.map((option) => ({ value: String(option), label: String(option) }))}
        onChange={(next) => onChange(next ?? '')}
      />
    );
  }

  return (
    <Input
      allowClear
      value={value}
      placeholder={label}
      aria-label={label}
      data-testid={`agul-list-filter-${binding.name}`}
      style={{ width: 180 }}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
