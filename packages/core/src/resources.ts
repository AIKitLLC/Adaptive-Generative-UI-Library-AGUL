import type {
  HttpMethod,
  MenuItem,
  ParameterObject,
  ParsedAPI,
  ParsedEndpoint,
  SchemaObject,
} from './types.js';
import { getRequestSchema, getResponseSchema } from './parser.js';
import {
  dereferenceSchema,
  findListRows,
  isPrimitiveSchema,
  resolveListRowSchema,
  unwrapRecordVariant,
} from './schema.js';
import { PATH_PARAM, trimTrailingSlashes } from './text.js';
import type { ResolvedHierarchyLink } from './hierarchy.js';

export interface ResourceOperation {
  method: HttpMethod;
  apiEndpoint: string;
  operationId: string;
  summary?: string;
  description?: string;
  parameters?: ParameterObject[];
  /** Response schema for list/detail, request body schema for create/update (dereferenced). */
  schema?: SchemaObject;
  /** Media type of the request body (create/update), e.g. `application/x-www-form-urlencoded`. */
  contentType?: string;
  /** List only: property path from the response body to the rows array (`[]` = body is the array). */
  rowsPath?: string[];
}

export interface ResourcePaths {
  list?: string;
  detail?: string;
  create?: string;
  edit?: string;
}

/**
 * A REST resource assembled from the endpoints that act on it.
 * `list` absent + `detail` without `idParam` means a singleton (e.g. GET /store/inventory).
 */
export interface Resource {
  key: string;
  tag: string;
  label: string;
  idParam?: string;
  list?: ResourceOperation;
  detail?: ResourceOperation;
  create?: ResourceOperation;
  update?: ResourceOperation;
  remove?: ResourceOperation;
  recordSchema?: SchemaObject;
  /** React Router paths of the generated pages. */
  paths: ResourcePaths;
  /** Parent resource key when part of a multi-level hierarchy (inferred or configured). */
  parentKey?: string;
  /** Direct 1-hop child resource keys (e.g. projects under orgs, work-items under projects). */
  childKeys?: string[];
  /** Resolved 1-hop child resource links with display labels and parent-to-child param mappings. */
  childLinks?: ResolvedHierarchyLink[];
}

interface EndpointGroup {
  key: string;
  collection: Partial<Record<HttpMethod, ParsedEndpoint>>;
  item: Partial<Record<HttpMethod, ParsedEndpoint>>;
  idParam?: string;
}

const ITEM_SUFFIX = /\/\{([^{}]+)\}$/;
const STATIC_LAST_SEGMENT = /\/[^/{}]+$/;

/** Grouping key for an API path: no trailing slash (Django REST) or format suffix (`/calls.json`). */
function normalizePath(apiPath: string): string {
  return trimTrailingSlashes(apiPath).replace(/\.(json|xml)$/i, '') || '/';
}

export function toRouterPath(apiPath: string): string {
  return apiPath.replace(PATH_PARAM, ':$1');
}

function groupEndpoints(endpoints: ParsedEndpoint[]): Map<string, EndpointGroup> {
  const groups = new Map<string, EndpointGroup>();
  const groupFor = (key: string) => {
    let group = groups.get(key);
    if (!group) {
      group = { key, collection: {}, item: {} };
      groups.set(key, group);
    }
    return group;
  };

  for (const endpoint of endpoints) {
    const path = normalizePath(endpoint.path);
    const match = path.match(ITEM_SUFFIX);
    if (match) {
      const group = groupFor(path.slice(0, -match[0].length));
      group.item[endpoint.method] = endpoint;
      group.idParam = match[1];
    } else {
      groupFor(path).collection[endpoint.method] = endpoint;
    }
  }

  return groups;
}

function toOperation(
  endpoint: ParsedEndpoint | undefined,
  schema: SchemaObject | undefined,
  extra: Partial<ResourceOperation> = {},
): ResourceOperation | undefined {
  if (!endpoint) return undefined;
  return {
    method: endpoint.method,
    apiEndpoint: endpoint.path,
    operationId: endpoint.operationId,
    summary: endpoint.summary,
    description: endpoint.description,
    parameters: endpoint.parameters,
    schema,
    ...extra,
  };
}

const PREFERRED_BODY_TYPES = ['application/json', 'application/x-www-form-urlencoded', 'multipart/form-data'];

function requestContentType(endpoint: ParsedEndpoint | undefined): string | undefined {
  const types = Object.keys(endpoint?.requestBody?.content ?? {});
  return PREFERRED_BODY_TYPES.find((type) => types.includes(type)) ?? types[0];
}

function hasFormFields(schema: SchemaObject | undefined): boolean {
  return !!schema && Object.keys(schema.properties ?? {}).length > 0;
}

const VERSION_SEGMENT = /^v\d+([a-z]+\d*)?$/i;
const PREFIX_SEGMENT = /^(api|apis|rest|public)$/i;

/** A readable name for an API path: version prefixes (`/api/v1`, `/apis/apps/v1`) and path params left out. */
function humanize(text: string): string {
  const segments = text.split('/').filter((segment) => segment && !segment.startsWith('{'));
  let lastVersion = -1;
  segments.forEach((segment, index) => {
    if (VERSION_SEGMENT.test(segment)) lastVersion = index;
  });
  let meaningful = lastVersion >= 0 && lastVersion < segments.length - 1 ? segments.slice(lastVersion + 1) : segments;
  while (meaningful.length > 1 && PREFIX_SEGMENT.test(meaningful[0])) meaningful = meaningful.slice(1);
  return meaningful
    .join('/')
    .split(/[/_.-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function hasPrimitiveColumns(schema: SchemaObject | undefined): boolean {
  const props = schema?.properties;
  if (!props) return false;
  for (const key in props) {
    if (isPrimitiveSchema(props[key])) return true;
  }
  return false;
}

function pickBestRecordSchema(candidates: ReadonlyArray<SchemaObject | undefined>): SchemaObject | undefined {
  for (const raw of candidates) {
    const unwrapped = unwrapRecordVariant(raw);
    if (hasPrimitiveColumns(unwrapped)) return unwrapped;
  }
  for (const raw of candidates) {
    if (raw) return raw;
  }
  return undefined;
}

export interface BuildResourcesOptions {
  /** Operation ids to leave out of CRUD wiring (they get action/chat pages or are hidden). */
  exclude?: ReadonlySet<string>;
}

export function buildResources(parsed: ParsedAPI, options: BuildResourcesOptions = {}): Resource[] {
  const { schemas } = parsed;
  const endpoints = options.exclude?.size
    ? parsed.endpoints.filter((endpoint) => !options.exclude!.has(endpoint.operationId))
    : parsed.endpoints;
  const deref = (schema: SchemaObject | null | undefined) =>
    dereferenceSchema(schema ?? undefined, schemas);
  const responseOf = (endpoint?: ParsedEndpoint) =>
    endpoint ? deref(getResponseSchema(endpoint.responses ?? {})) : undefined;
  const bodyOf = (endpoint?: ParsedEndpoint) => {
    const schema = endpoint ? deref(getRequestSchema(endpoint.requestBody)) : undefined;
    if (hasFormFields(schema)) return schema;
    return [...(schema?.oneOf ?? []), ...(schema?.anyOf ?? [])].find(hasFormFields);
  };
  const writeOperation = (endpoint?: ParsedEndpoint) => {
    const schema = bodyOf(endpoint);
    return schema ? toOperation(endpoint, schema, { contentType: requestContentType(endpoint) }) : undefined;
  };

  const groups = groupEndpoints(endpoints);
  const borrowed = new Set<string>();
  const resources: Resource[] = [];

  for (const group of groups.values()) {
    const listEndpoint = group.collection.get;
    if (!listEndpoint) continue;

    const rawResponse = getResponseSchema(listEndpoint.responses ?? {}) ?? undefined;
    const response = deref(rawResponse);
    if (isPrimitiveSchema(response)) continue;
    // an undocumented GET with nothing else on its path (`/user/logout`) is an action, not a list
    if (!response && !hasItemOperations(group) && !group.collection.post) continue;

    let rows = findListRows(response);
    let rowSchema = unwrapRecordVariant(rows?.schema);
    // Bounded envelope walk (Issue #64): if the 3-hop deref stopped before reaching row columns,
    // follow only the envelope/array `$ref` chain without expanding sibling subtrees.
    if (rawResponse && !hasPrimitiveColumns(rowSchema)) {
      const deepRows = resolveListRowSchema(rawResponse, schemas);
      if (deepRows && (!rows || hasPrimitiveColumns(deepRows.schema))) {
        rows = deepRows;
        rowSchema = deepRows.schema;
      }
    }
    const isSingleton = !!response && !rows && (response.type === 'object' || !!response.properties);

    let source = group;
    if (!isSingleton && !hasItemOperations(group) && STATIC_LAST_SEGMENT.test(group.key)) {
      const parent = groups.get(group.key.replace(STATIC_LAST_SEGMENT, ''));
      const parentRecord = parent && (responseOf(parent.item.get) ?? bodyOf(parent.collection.post));
      if (parent && rowSchema?.title && parentRecord?.title === rowSchema.title) {
        source = parent;
        borrowed.add(parent.key);
      }
    }

    resources.push(
      isSingleton
        ? assembleSingleton(group, response!)
        : assemble(group, source, {
            list: toOperation(listEndpoint, response, { rowsPath: rows?.path ?? [] }),
            rowSchema,
          }),
    );
  }

  for (const group of groups.values()) {
    if (group.collection.get || borrowed.has(group.key) || group.key.includes('{')) continue;
    if (!hasItemOperations(group) && !bodyOf(group.collection.post)) continue;
    resources.push(assemble(group, group, {}));
  }

  return resources;

  function hasItemOperations(group: EndpointGroup): boolean {
    return Object.keys(group.item).length > 0;
  }

  function assembleSingleton(group: EndpointGroup, response: SchemaObject): Resource {
    const endpoint = group.collection.get!;
    return {
      key: group.key,
      tag: endpoint.tags?.[0] ?? 'default',
      label: endpoint.summary ?? humanize(group.key),
      detail: toOperation(endpoint, response),
      recordSchema: response,
      paths: { detail: toRouterPath(group.key) },
    };
  }

  function assemble(
    group: EndpointGroup,
    source: EndpointGroup,
    extra: { list?: ResourceOperation; rowSchema?: SchemaObject },
  ): Resource {
    const base = toRouterPath(group.key);
    const idParam = source.idParam;
    const detailEndpoint = source.item.get;
    const createEndpoint = group.collection.post ?? source.collection.post;
    const updateEndpoint =
      source.item.put ??
      source.item.patch ??
      source.collection.put ??
      source.collection.patch ??
      source.item.post;

    const detail = toOperation(detailEndpoint, responseOf(detailEndpoint));
    const create = writeOperation(createEndpoint);
    const update = idParam ? writeOperation(updateEndpoint) : undefined;
    const remove = toOperation(source.item.delete, undefined);

    const primary = extra.list ?? detail ?? create;
    const tagSource = group.collection.get ?? detailEndpoint ?? createEndpoint;

    return {
      key: group.key,
      tag: tagSource?.tags?.[0] ?? 'default',
      label: primary?.summary ?? humanize(group.key),
      idParam,
      list: extra.list,
      detail,
      create,
      update,
      remove,
      recordSchema: pickBestRecordSchema([detail?.schema, extra.rowSchema, update?.schema, create?.schema]),
      paths: {
        list: extra.list ? base : undefined,
        detail: detail && idParam ? `${base}/:${idParam}` : undefined,
        create: create ? `${base}/new` : undefined,
        edit: update ? `${base}/:${idParam}/edit` : undefined,
      },
    };
  }
}

/**
 * Sidebar menu grouped by tag. Entries under nested paths (`/orgs/:org/members`) carry `params`
 * so the UI can ask for them; entries needing no params come first within each tag.
 */
export function buildMenu(resources: Resource[]): MenuItem[] {
  const byTag = new Map<string, MenuItem[]>();

  for (const resource of resources) {
    const target = resource.paths.list ?? (resource.idParam ? resource.paths.create : resource.paths.detail);
    if (!target) continue;

    const label = resource.list || !resource.idParam ? resource.label : resource.create?.summary ?? `Create ${resource.label}`;
    const params = [...target.matchAll(/:([^/]+)/g)].map((match) => match[1]);
    const items = byTag.get(resource.tag) ?? [];
    items.push(params.length > 0 ? { key: target, label, params } : { key: target, label });
    byTag.set(resource.tag, items);
  }

  for (const items of byTag.values()) {
    items.sort((a, b) => (a.params?.length ?? 0) - (b.params?.length ?? 0));
  }

  return [...byTag].map(([tag, children]) => ({ key: tag, label: humanize(tag), children }));
}
