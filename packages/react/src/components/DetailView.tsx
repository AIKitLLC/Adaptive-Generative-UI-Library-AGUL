import React from 'react';
import { Card, Descriptions, Button, Space, Popconfirm, Skeleton, Alert, App, Breadcrumb } from 'antd';
import { EditOutlined, DeleteOutlined, ArrowLeftOutlined, FolderOpenOutlined } from '@ant-design/icons';
import { useParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import {
  buildApiUrl,
  buildPathParamsFromRecord,
  buildRouterPath,
  getResourceAncestors,
  planRecord,
  type Resource,
} from '@aikitstudio/agul-core';
import { useAgulFetcher, useAgulNavigate, useAgulRuntime, useRevalidateList } from '../runtime.js';
import { describeApiError } from '../http/errors.js';
import { preloadChildResources, resolveChildParams } from '../http/preload.js';
import { formatLabel, unwrapRecord } from './format.js';
import { renderValue } from './values.js';
import { StatRow } from './present/StatRow.js';

interface DetailViewProps {
  resource: Resource;
}

export const DetailView: React.FC<DetailViewProps> = ({ resource }) => {
  const detail = resource.detail!;
  const {
    baseUrl,
    http,
    resources = [],
    defaultPageSize,
    dataCacheTtlMs = 30_000,
    preloadNextLevel = true,
    preloadConcurrency = 3,
  } = useAgulRuntime();
  const { mutate: globalMutate } = useSWRConfig();
  const fetcher = useAgulFetcher();
  const navigate = useAgulNavigate();
  const revalidate = useRevalidateList(resource);
  const params = useParams();
  const { message } = App.useApp();

  const apiUrl = buildApiUrl(baseUrl, detail.apiEndpoint, params);
  const { data, error, isLoading, mutate } = useSWR(apiUrl, fetcher);
  const record = unwrapRecord(data) as Record<string, unknown> | undefined;

  const ancestors = React.useMemo(
    () => (resources.length ? getResourceAncestors(resource.key, resources) : []),
    [resource.key, resources],
  );
  const childResources = React.useMemo(() => {
    if (!resource.childLinks?.length || !resources.length) return [];
    const byKey = new Map(resources.map((r) => [r.key, r]));
    return resource.childLinks
      .map((link) => ({ link, target: byKey.get(link.childKey) }))
      .filter((entry): entry is { link: NonNullable<Resource['childLinks']>[number]; target: Resource } => !!entry.target?.paths.list);
  }, [resource.childLinks, resources]);

  // Parallel 1-hop child resource preloading as soon as the parent record loads
  React.useEffect(() => {
    if (!preloadNextLevel || !record || !childResources.length) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void preloadChildResources({
        parentResource: resource,
        parentRecord: record,
        routeParams: params,
        resources,
        baseUrl,
        http,
        mutate: globalMutate,
        ttlMs: dataCacheTtlMs,
        concurrency: preloadConcurrency,
        defaultPageSize,
        signal: controller.signal,
      });
    }, 40);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    preloadNextLevel,
    record,
    childResources.length,
    resource,
    params,
    resources,
    baseUrl,
    http,
    globalMutate,
    dataCacheTtlMs,
    preloadConcurrency,
    defaultPageSize,
  ]);

  const handleBack = () => {
    if (resource.paths.list) navigate(buildRouterPath(resource.paths.list, params));
    else navigate(-1);
  };

  const handleDelete = async () => {
    const remove = resource.remove!;
    try {
      const pathParams = { ...buildPathParamsFromRecord(remove.apiEndpoint, record ?? {}), ...params };
      await http.delete(buildApiUrl(baseUrl, remove.apiEndpoint, pathParams));
      message.success('Deleted successfully');
      await revalidate(params);
      handleBack();
    } catch (err) {
      message.error(`Delete failed — ${describeApiError(err).message}`);
    }
  };

  let body: React.ReactNode;
  if (isLoading) {
    body = <Skeleton active paragraph={{ rows: 6 }} />;
  } else if (error) {
    body = (
      <Alert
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
    );
  } else if (!record || typeof record !== 'object') {
    body = <Alert type="warning" showIcon title="No data found for this resource" />;
  } else {
    const properties = resource.recordSchema?.properties;
    const { metrics } = planRecord(record, resource.recordSchema);
    const inStats = new Set(metrics.map((field) => field.key));
    body = (
      <>
        {childResources.length > 0 && (
          <Space wrap style={{ marginBottom: 16 }} data-testid="agul-detail-children">
            {childResources.map(({ link, target }) => {
              const childParams = resolveChildParams(record, params, link.paramMap, resource.idParam);
              const targetPath = buildRouterPath(target.paths.list!, childParams);
              if (targetPath.includes(':')) return null;
              return (
                <Button
                  key={link.childKey}
                  icon={<FolderOpenOutlined />}
                  data-testid={`agul-child-${target.key}`}
                  onClick={() => navigate(targetPath)}
                >
                  {link.label}
                </Button>
              );
            })}
          </Space>
        )}
        <StatRow record={record} metrics={metrics} />
        <Descriptions
          bordered
          column={1}
          items={Object.entries(record)
            .filter(([key]) => !inStats.has(key))
            .map(([key, value]) => ({
              key,
              label: formatLabel(key),
              children: renderValue(value, key, properties?.[key]),
            }))}
        />
      </>
    );
  }

  return (
    <Card
      data-testid="agul-detail-view"
      title={
        <Space>
          {(resource.paths.list || resource.idParam) && (
            <Button
              type="text"
              icon={<ArrowLeftOutlined />}
              aria-label="Back"
              onClick={handleBack}
              data-testid="agul-detail-back"
            />
          )}
          {detail.summary ?? resource.label}
        </Space>
      }
      extra={
        record && (
          <Space>
            {resource.paths.edit && (
              <Button
                type="primary"
                icon={<EditOutlined />}
                onClick={() => navigate(buildRouterPath(resource.paths.edit!, params), { state: { record } })}
              >
                Edit
              </Button>
            )}
            {resource.remove && (
              <Popconfirm
                title="Delete this item?"
                description="This can't be undone."
                onConfirm={handleDelete}
                okText="Yes"
                okButtonProps={{ danger: true }}
                cancelText="No"
              >
                <Button danger icon={<DeleteOutlined />} data-testid="agul-detail-delete">
                  Delete
                </Button>
              </Popconfirm>
            )}
          </Space>
        )
      }
    >
      {ancestors.length > 1 && (
        <Breadcrumb
          style={{ marginBottom: 12 }}
          data-testid="agul-detail-breadcrumb"
          items={ancestors.map((anc, idx) => {
            const isLast = idx === ancestors.length - 1;
            const path = anc.paths.list ? buildRouterPath(anc.paths.list, params) : undefined;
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
      {body}
    </Card>
  );
};
