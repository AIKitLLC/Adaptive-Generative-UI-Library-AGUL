import type { HttpMethod, MenuItem, ParameterObject, ParsedAPI, ParsedEndpoint, SchemaObject } from './types.js';
import { getRequestSchema, getResponseSchema } from './parser.js';
import { buildMenu, buildResources, type Resource } from './resources.js';
import { applyResourceHierarchy, type ResourceHierarchyNode } from './hierarchy.js';
import { dereferenceSchema, findListRows } from './schema.js';
import { canAccessEndpoint, type AccessGrants } from './security.js';
import { streamFormatOf, type StreamFormat } from './stream-format.js';

export * from './stream-format.js';

/**
 * How an operation is presented:
 * - `crud`: wired into a resource's list/detail/create/edit/delete pages
 * - `action`: a form that calls the endpoint and shows the result (streamed if the response streams)
 * - `chat`: a conversation UI over a message-in / reply-out endpoint
 * - `hidden`: not shown
 */
export type UiKind = 'crud' | 'action' | 'chat' | 'hidden';
export const UI_KINDS: readonly UiKind[] = ['crud', 'action', 'chat', 'hidden'];

export interface ChatBinding {
  /** Request body field that carries the user's message. */
  messageField: string;
  /** Request body field that takes prior turns as `[{ role, content }]`. */
  historyField?: string;
  /** Request/response field that keeps a conversation id between turns. */
  sessionField?: string;
  /** Dot path to the reply text in a JSON response (ignored when streaming). */
  replyPath?: string;
}

export type DecisionSource = 'spec' | 'provider' | 'heuristic';

export interface UiDecision {
  operationId: string;
  kind: UiKind;
  label?: string;
  /** Menu group; defaults to the operation's first tag. */
  group?: string;
  chat?: ChatBinding;
  source: DecisionSource;
}

/** What a decision provider sees about one operation: compact enough to send to an LLM. */
export interface OperationSummary {
  operationId: string;
  method: HttpMethod;
  path: string;
  summary?: string;
  description?: string;
  tags: string[];
  queryParams: string[];
  pathParams: string[];
  body?: { contentType: string; fields: FieldSummary[] };
  response?: { contentType: string; stream: StreamFormat; isList: boolean; fields: string[] };
  /** What AGUL would do without the provider. */
  current: { kind: UiKind; chat?: ChatBinding };
}

export interface FieldSummary {
  name: string;
  type: string;
  required: boolean;
  enum?: unknown[];
}

/** A provider's verdict for one operation; anything invalid is dropped during validation. */
export interface ProposedDecision {
  operationId: string;
  kind: UiKind;
  label?: string;
  group?: string;
  chat?: Partial<ChatBinding>;
}

export interface DecisionContext {
  title: string;
  version?: string;
  signal?: AbortSignal;
}

/**
 * Decides how operations are presented. Called once per spec with every operation's summary;
 * may return decisions for any subset. Implementations: {@link createHttpDecisionProvider}
 * (your own decision API, or the AGUL Worker's `/decide` route backed by an LLM) and
 * {@link createLlmDecisionProvider} (any LLM client you pass in).
 */
export interface UiDecisionProvider {
  id: string;
  decide(operations: OperationSummary[], context: DecisionContext): Promise<ProposedDecision[]>;
}

const MESSAGE_FIELDS = ['message', 'prompt', 'question', 'query', 'input', 'text', 'content', 'msg', 'user_message'];
const HISTORY_FIELDS = ['messages', 'history', 'conversation', 'chat_history', 'context'];
const SESSION_FIELDS = ['session_id', 'sessionId', 'conversation_id', 'conversationId', 'thread_id', 'threadId', 'chat_id', 'chatId'];
const REPLY_FIELDS = ['reply', 'answer', 'response', 'output', 'message', 'content', 'text', 'completion', 'reading'];
const CHAT_WORDS = new Set([
  'chat', 'chats', 'message', 'messages', 'ask', 'converse', 'conversation', 'conversations',
  'completion', 'completions', 'reply', 'assistant', 'oracle', 'advice', 'respond', 'response', 'responses',
]);

const CAMEL_SPLIT_RE = /([a-z0-9])([A-Z])/g;
const NON_ALNUM_RE = /[^a-z0-9]+/;

function hasChatWord(text: string): boolean {
  const tokens = text.replace(CAMEL_SPLIT_RE, '$1 $2').toLowerCase().split(NON_ALNUM_RE);
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token && CHAT_WORDS.has(token)) return true;
  }
  return false;
}

function isChatMessageArray(schema: SchemaObject | undefined): boolean {
  const item = schema?.type === 'array' ? schema.items : undefined;
  if (!item) return false;
  if (item.properties && 'role' in item.properties && 'content' in item.properties) return true;
  const oneOf = item.oneOf;
  if (oneOf) {
    for (let i = 0; i < oneOf.length; i += 1) {
      const p = oneOf[i]?.properties;
      if (p && 'role' in p && 'content' in p) return true;
    }
  }
  const anyOf = item.anyOf;
  if (anyOf) {
    for (let i = 0; i < anyOf.length; i += 1) {
      const p = anyOf[i]?.properties;
      if (p && 'role' in p && 'content' in p) return true;
    }
  }
  return false;
}

function isRecordLike(schema: SchemaObject | undefined): schema is SchemaObject {
  return !!schema && (schema.type === 'object' || !!schema.properties);
}

function pickField(schema: SchemaObject | undefined, names: string[], test: (field: SchemaObject) => boolean): string | undefined {
  const properties = schema?.properties;
  if (!properties) return undefined;
  for (let i = 0; i < names.length; i += 1) {
    const target = names[i]!;
    if (target in properties && test(properties[target]!)) return target;
  }
  for (let i = 0; i < names.length; i += 1) {
    const targetLower = names[i]!.toLowerCase();
    for (const key in properties) {
      if (key.toLowerCase() === targetLower && test(properties[key]!)) return key;
    }
  }
  return undefined;
}

function requestContentType(endpoint: ParsedEndpoint): string | undefined {
  const content = endpoint.requestBody?.content;
  if (!content) return undefined;
  for (const key in content) return key;
  return undefined;
}

function responseContentType(endpoint: ParsedEndpoint): string | undefined {
  const responses = endpoint.responses;
  if (!responses) return undefined;
  for (const code in responses) {
    if (code.charCodeAt(0) === 50 /* '2' */) {
      const content = responses[code]?.content;
      if (!content) return undefined;
      for (const key in content) return key;
      return undefined;
    }
  }
  return undefined;
}

/**
 * Detects message-in / reply-out endpoints and works out which fields carry what. Requires a JSON body
 * with a message field (or an OpenAI-style `messages: [{ role, content }]` array), a chat-like name, and a
 * reply: a stream, a reply-ish response field, or `choices`.
 */
export function detectChatBinding(endpoint: ParsedEndpoint, schemas: Record<string, SchemaObject>): ChatBinding | undefined {
  if (endpoint.method !== 'post') return undefined;
  const contentType = requestContentType(endpoint);
  if (contentType && !contentType.includes('json')) return undefined;
  const rawReq = getRequestSchema(endpoint.requestBody);
  if (!rawReq) return undefined;

  const stream = streamFormatOf(endpoint);
  if (
    stream === 'none' &&
    !hasChatWord(endpoint.path) &&
    !hasChatWord(endpoint.operationId) &&
    !(endpoint.summary && hasChatWord(endpoint.summary))
  ) {
    return undefined;
  }

  const body = dereferenceSchema(rawReq, schemas);
  if (!isRecordLike(body)) return undefined;

  const conversationField = pickField(body, ['messages', 'conversation', 'history'], isChatMessageArray);
  const messageField =
    pickField(body, MESSAGE_FIELDS, (field) => field.type === 'string' || !field.type) ?? conversationField;
  if (!messageField) return undefined;

  const response = dereferenceSchema(getResponseSchema(endpoint.responses ?? {}) ?? undefined, schemas);
  const replyPath = pickField(response, REPLY_FIELDS, (field) => field.type === 'string' || !field.type);
  const hasChoices = response?.properties?.choices?.type === 'array';
  if (stream === 'none' && !replyPath && !hasChoices) return undefined;

  return {
    messageField,
    historyField:
      messageField === conversationField
        ? conversationField
        : pickField(body, HISTORY_FIELDS, (field) => field.type === 'array'),
    sessionField:
      pickField(body, SESSION_FIELDS, () => true) ?? pickField(response, SESSION_FIELDS, () => true),
    replyPath: replyPath ?? (hasChoices ? 'choices.0.message.content' : undefined),
  };
}

function readExtensionKind(endpoint: ParsedEndpoint): UiKind | undefined {
  const value = endpoint.extensions?.['x-agul-view'];
  return typeof value === 'string' && (UI_KINDS as readonly string[]).includes(value) ? (value as UiKind) : undefined;
}

function readExtensionChat(endpoint: ParsedEndpoint): Partial<ChatBinding> | undefined {
  const value = endpoint.extensions?.['x-agul-chat'];
  return value && typeof value === 'object' ? (value as Partial<ChatBinding>) : undefined;
}

function crudOperationIds(resources: Resource[]): Set<string> {
  const ids = new Set<string>();
  for (const resource of resources) {
    for (const operation of [resource.list, resource.detail, resource.create, resource.update, resource.remove]) {
      if (operation) ids.add(operation.operationId);
    }
  }
  return ids;
}

interface CachedHeuristicBuild {
  api: ParsedAPI;
  resources: Resource[];
  nonCrudCount: number;
}

const heuristicBuildCache = new WeakMap<Map<string, UiDecision>, CachedHeuristicBuild>();

/**
 * Decisions AGUL makes on its own: `x-agul-view` / `x-agul-chat` from the spec first, then
 * CRUD wiring from the resource model, then chat detection, and an action page for the rest.
 */
export function heuristicDecisions(api: ParsedAPI): Map<string, UiDecision> {
  const decisions = new Map<string, UiDecision>();
  const forced = new Set<string>();
  const byId = new Map<string, ParsedEndpoint>();

  for (const endpoint of api.endpoints) {
    byId.set(endpoint.operationId, endpoint);
    const kind = readExtensionKind(endpoint);
    if (kind && kind !== 'crud') {
      forced.add(endpoint.operationId);
      const chat = kind === 'chat' ? mergeChat(detectChatBinding(endpoint, api.schemas), readExtensionChat(endpoint)) : undefined;
      decisions.set(endpoint.operationId, {
        operationId: endpoint.operationId,
        kind: kind === 'chat' && !chat ? 'action' : kind,
        chat,
        source: 'spec',
      });
    }
  }

  // a non-streaming POST that creates rows of a listed resource is CRUD even if it carries a message field
  const initialResources = buildResources(api, { exclude: forced });
  const listedCreates = new Set<string>();
  for (const resource of initialResources) {
    if (resource.list && resource.create) listedCreates.add(resource.create.operationId);
  }

  const forcedBeforeChat = forced.size;
  for (const endpoint of api.endpoints) {
    if (decisions.has(endpoint.operationId)) continue;
    if (listedCreates.has(endpoint.operationId) && streamFormatOf(endpoint) === 'none') continue;
    const chat = detectChatBinding(endpoint, api.schemas);
    if (chat && readExtensionKind(endpoint) !== 'crud') {
      forced.add(endpoint.operationId);
      decisions.set(endpoint.operationId, { operationId: endpoint.operationId, kind: 'chat', chat, source: 'heuristic' });
    }
  }

  // Reuse initialResources when chat detection added no new exclusions (avoids a full 2nd buildResources pass).
  const resources = forced.size === forcedBeforeChat ? initialResources : buildResources(api, { exclude: forced });
  const crud = crudOperationIds(resources);
  let droppedCreateOnly = false;
  const keptResources: Resource[] = [];
  for (const resource of resources) {
    if (isCreateOnly(resource) && !createEchoesRecord(resource, api, byId)) {
      crud.delete(resource.create!.operationId);
      droppedCreateOnly = true;
    } else {
      keptResources.push(resource);
    }
  }

  let hasPinnedNonResourceCrud = false;
  for (const endpoint of api.endpoints) {
    if (decisions.has(endpoint.operationId)) continue;
    const pinned = readExtensionKind(endpoint) === 'crud';
    if (crud.has(endpoint.operationId) || pinned) {
      if (pinned && !crud.has(endpoint.operationId)) hasPinnedNonResourceCrud = true;
      decisions.set(endpoint.operationId, { operationId: endpoint.operationId, kind: 'crud', source: pinned ? 'spec' : 'heuristic' });
      continue;
    }
    decisions.set(endpoint.operationId, {
      operationId: endpoint.operationId,
      kind: endpoint.deprecated ? 'hidden' : 'action',
      source: 'heuristic',
    });
  }

  if (!hasPinnedNonResourceCrud) {
    let nonCrudCount = 0;
    for (const d of decisions.values()) if (d.kind !== 'crud') nonCrudCount += 1;
    heuristicBuildCache.set(decisions, {
      api,
      resources: droppedCreateOnly ? keptResources : resources,
      nonCrudCount,
    });
  }

  return decisions;
}

function isCreateOnly(resource: Resource): boolean {
  return !!resource.create && !resource.list && !resource.detail && !resource.update && !resource.remove;
}

/**
 * A POST with no other operations on its path is a "create" only if it answers with the kind of record
 * it was sent (`POST /orders` → Order). `POST /readings/draw` → Reading is an action.
 */
function createEchoesRecord(resource: Resource, api: ParsedAPI, byId: Map<string, ParsedEndpoint>): boolean {
  const endpoint = byId.get(resource.create!.operationId);
  const body = resource.create!.schema;
  const response = endpoint && dereferenceSchema(getResponseSchema(endpoint.responses ?? {}) ?? undefined, api.schemas);
  if (!body || !response?.properties) return !response;
  if (body.title && response.title) return body.title === response.title;
  const bodyKeys = new Set(Object.keys(body.properties ?? {}));
  const responseKeys = Object.keys(response.properties);
  const shared = responseKeys.filter((key) => bodyKeys.has(key)).length;
  const union = new Set([...bodyKeys, ...responseKeys]).size;
  return union > 0 && shared / union >= 0.6;
}

function mergeChat(base: ChatBinding | undefined, override: Partial<ChatBinding> | undefined): ChatBinding | undefined {
  const merged = { ...base, ...override };
  return merged.messageField ? (merged as ChatBinding) : undefined;
}

function fieldSummaries(schema: SchemaObject | undefined): FieldSummary[] {
  const required = new Set(schema?.required ?? []);
  return Object.entries(schema?.properties ?? {}).map(([name, field]) => ({
    name,
    type: field.type ?? (field.properties ? 'object' : 'any'),
    required: required.has(name),
    ...(field.enum ? { enum: field.enum.slice(0, 12) } : {}),
  }));
}

function paramNames(parameters: ParameterObject[] | undefined, location: ParameterObject['in']): string[] {
  return (parameters ?? []).filter((param) => param.in === location).map((param) => param.name);
}

export function summarizeOperations(api: ParsedAPI, decisions: Map<string, UiDecision>): OperationSummary[] {
  return api.endpoints.map((endpoint) => {
    const body = dereferenceSchema(getRequestSchema(endpoint.requestBody) ?? undefined, api.schemas);
    const response = dereferenceSchema(getResponseSchema(endpoint.responses ?? {}) ?? undefined, api.schemas);
    const rows = findListRows(response);
    const current = decisions.get(endpoint.operationId);
    return {
      operationId: endpoint.operationId,
      method: endpoint.method,
      path: endpoint.path,
      summary: endpoint.summary,
      description: endpoint.description?.slice(0, 300),
      tags: endpoint.tags ?? [],
      queryParams: paramNames(endpoint.parameters, 'query'),
      pathParams: paramNames(endpoint.parameters, 'path'),
      body: body ? { contentType: requestContentType(endpoint) ?? 'application/json', fields: fieldSummaries(body) } : undefined,
      response: response || streamFormatOf(endpoint) !== 'none'
        ? {
            contentType: responseContentType(endpoint) ?? 'application/json',
            stream: streamFormatOf(endpoint),
            isList: !!rows,
            fields: Object.keys((rows?.schema ?? response)?.properties ?? {}).slice(0, 30),
          }
        : undefined,
      current: { kind: current?.kind ?? 'action', chat: current?.chat },
    };
  });
}

/**
 * Merges provider proposals into the heuristic decisions. Spec decisions are never overridden;
 * proposals naming unknown operations, unknown kinds, or chat fields the body doesn't have are dropped.
 */
export function mergeDecisions(
  api: ParsedAPI,
  base: Map<string, UiDecision>,
  proposals: ProposedDecision[],
): Map<string, UiDecision> {
  const merged = new Map(base);
  const endpoints = new Map(api.endpoints.map((endpoint) => [endpoint.operationId, endpoint]));

  for (const proposal of proposals) {
    const endpoint = endpoints.get(proposal?.operationId);
    const existing = merged.get(proposal?.operationId);
    if (!endpoint || !existing || existing.source === 'spec') continue;
    if (!(UI_KINDS as readonly string[]).includes(proposal.kind)) continue;

    let chat: ChatBinding | undefined;
    if (proposal.kind === 'chat') {
      chat = validateChat(endpoint, api, mergeChat(detectChatBinding(endpoint, api.schemas), stripEmpty(proposal.chat)));
      if (!chat) continue;
    }

    merged.set(endpoint.operationId, {
      operationId: endpoint.operationId,
      kind: proposal.kind,
      label: proposal.label?.trim() || undefined,
      group: proposal.group?.trim() || undefined,
      chat,
      source: 'provider',
    });
  }

  return merged;
}

function stripEmpty(chat: Partial<ChatBinding> | undefined): Partial<ChatBinding> | undefined {
  if (!chat) return undefined;
  return Object.fromEntries(Object.entries(chat).filter(([, value]) => typeof value === 'string' && value.trim())) as Partial<ChatBinding>;
}

function validateChat(endpoint: ParsedEndpoint, api: ParsedAPI, chat: ChatBinding | undefined): ChatBinding | undefined {
  const body = dereferenceSchema(getRequestSchema(endpoint.requestBody) ?? undefined, api.schemas);
  const fields = body?.properties ?? {};
  if (!chat || !(chat.messageField in fields)) return undefined;
  return {
    messageField: chat.messageField,
    historyField: chat.historyField && chat.historyField in fields ? chat.historyField : undefined,
    sessionField: chat.sessionField,
    replyPath: chat.replyPath,
  };
}

/** Runs providers in order (later ones override earlier ones); a failing provider is skipped. */
export async function resolveDecisions(
  api: ParsedAPI,
  providers: UiDecisionProvider[],
  options: { signal?: AbortSignal; onError?: (provider: UiDecisionProvider, error: unknown) => void } = {},
): Promise<Map<string, UiDecision>> {
  let decisions = heuristicDecisions(api);
  for (const provider of providers) {
    try {
      const proposals = await provider.decide(summarizeOperations(api, decisions), {
        title: api.title,
        version: api.version,
        signal: options.signal,
      });
      decisions = mergeDecisions(api, decisions, Array.isArray(proposals) ? proposals : []);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      options.onError?.(provider, error);
    }
  }
  return decisions;
}

/** A page for an operation that isn't part of CRUD wiring. */
export interface OperationPage {
  operationId: string;
  kind: 'action' | 'chat';
  label: string;
  group: string;
  /** Router path of the page (`/_/<operationId>`). */
  path: string;
  method: HttpMethod;
  apiEndpoint: string;
  summary?: string;
  description?: string;
  parameters: ParameterObject[];
  /** Dereferenced request body schema. */
  body?: SchemaObject;
  contentType?: string;
  /** Dereferenced success response schema. */
  response?: SchemaObject;
  stream: StreamFormat;
  chat?: ChatBinding;
  /** Text of the submit button, from `x-agul-submit` (e.g. "Confirm and send"). Renderers default to "Run". */
  submitLabel?: string;
  decidedBy: DecisionSource;
}

export interface UiPlan {
  decisions: Map<string, UiDecision>;
  resources: Resource[];
  pages: OperationPage[];
  menu: MenuItem[];
  /** Multi-level resource hierarchy tree (explicit config override or inferred from nested REST paths). */
  hierarchy: ResourceHierarchyNode[];
}

/** Longest slug kept for a page path. Why: an operationId comes from the spec, which can be untrusted. */
const SLUG_MAX = 200;

function slug(text: string): string {
  // cut first, and trim the dashes by hand: `/-+$/` backtracks on each dash run, which is quadratic
  const dashed = text.slice(0, SLUG_MAX).replace(/[^a-zA-Z0-9_-]+/g, '-');
  let start = 0;
  let end = dashed.length;
  while (start < end && dashed[start] === '-') start += 1;
  while (end > start && dashed[end - 1] === '-') end -= 1;
  return dashed.slice(start, end) || 'op';
}

function humanizeOperation(endpoint: ParsedEndpoint): string {
  if (endpoint.summary) return endpoint.summary;
  return endpoint.operationId
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (char) => char.toUpperCase());
}

function readSubmitLabel(endpoint: ParsedEndpoint): string | undefined {
  const value = endpoint.extensions?.['x-agul-submit'];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export interface PlanOptions {
  /** What the signed-in user may do; operations they can't call are left out of pages, buttons and menu. */
  grants?: AccessGrants;
  /** Optional declarative multi-level hierarchy override (e.g. org -> projects -> work_items / agents). */
  hierarchy?: readonly ResourceHierarchyNode[];
}

/** Turns decisions into resources (CRUD pages), operation pages (action/chat) and the menu. */
export function planUi(
  api: ParsedAPI,
  decisions: Map<string, UiDecision> = heuristicDecisions(api),
  options: PlanOptions = {},
): UiPlan {
  const nonCrud = new Set<string>();
  for (const decision of decisions.values()) {
    if (decision.kind !== 'crud') nonCrud.add(decision.operationId);
  }
  const byId = new Map(api.endpoints.map((endpoint) => [endpoint.operationId, endpoint]));
  const allowed = (operationId: string | undefined) => {
    const endpoint = operationId ? byId.get(operationId) : undefined;
    return !endpoint || canAccessEndpoint(endpoint, api.securitySchemes ?? {}, options.grants);
  };
  const cachedHeuristic = heuristicBuildCache.get(decisions);
  const rawResources =
    cachedHeuristic && cachedHeuristic.api === api && cachedHeuristic.nonCrudCount === nonCrud.size
      ? cachedHeuristic.resources
      : buildResources(api, { exclude: nonCrud });
  const gatedResources = options.grants
    ? rawResources
        .map((resource) => restrictResource(resource, allowed))
        .filter((resource): resource is Resource => !!resource)
    : rawResources;
  const { resources, hierarchy } = applyResourceHierarchy(gatedResources, options.hierarchy);
  const used = new Set<string>();
  // dashes already tried per base path, so k ids with the same slug cost O(k), not O(k²); a base never
  // ends in '-' (slug trims it), so one base's suffixed path can't be another base
  const nextDash = new Map<string, number>();

  const pages: OperationPage[] = [];
  for (const endpoint of api.endpoints) {
    const decision = decisions.get(endpoint.operationId);
    if (!decision || (decision.kind !== 'action' && decision.kind !== 'chat')) continue;
    if (!allowed(endpoint.operationId)) continue;
    const base = `/_/${slug(endpoint.operationId)}`;
    let dashes = nextDash.get(base) ?? 0;
    let path = base + '-'.repeat(dashes);
    while (used.has(path)) {
      path += '-';
      dashes += 1;
    }
    nextDash.set(base, dashes + 1);
    used.add(path);

    pages.push({
      operationId: endpoint.operationId,
      kind: decision.kind,
      label: decision.label ?? humanizeOperation(endpoint),
      group: decision.group ?? endpoint.tags?.[0] ?? 'default',
      path,
      method: endpoint.method,
      apiEndpoint: endpoint.path,
      summary: endpoint.summary,
      description: endpoint.description,
      parameters: endpoint.parameters ?? [],
      body: dereferenceSchema(getRequestSchema(endpoint.requestBody) ?? undefined, api.schemas),
      contentType: requestContentType(endpoint),
      response: dereferenceSchema(getResponseSchema(endpoint.responses ?? {}) ?? undefined, api.schemas),
      stream: streamFormatOf(endpoint),
      chat: decision.chat,
      submitLabel: readSubmitLabel(endpoint),
      decidedBy: decision.source,
    });
  }

  const tagOrder = new Map(api.tags.map((tag, index) => [tag, index]));
  const menu = buildNavigation(resources, pages)
    .map((group, index) => ({ group, rank: tagOrder.get(group.key) ?? api.tags.length + index }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ group }) => group);
  return { decisions, resources, pages, menu, hierarchy };
}

/** Drops the operations (and their pages) the user may not call; `undefined` when nothing is left. */
function restrictResource(resource: Resource, allowed: (operationId: string | undefined) => boolean): Resource | undefined {
  const keep = <T extends { operationId: string }>(operation: T | undefined) =>
    operation && allowed(operation.operationId) ? operation : undefined;
  const list = keep(resource.list);
  const detail = keep(resource.detail);
  const create = keep(resource.create);
  const update = keep(resource.update);
  const remove = keep(resource.remove);
  const paths = {
    list: list ? resource.paths.list : undefined,
    detail: detail ? resource.paths.detail : undefined,
    create: create ? resource.paths.create : undefined,
    edit: update ? resource.paths.edit : undefined,
  };
  if (!paths.list && !paths.detail && !paths.create && !paths.edit) return undefined;
  return { ...resource, list, detail, create, update, remove, paths };
}

/** CRUD menu plus action/chat pages, grouped by tag; chat pages first in their group. */
export function buildNavigation(resources: Resource[], pages: OperationPage[]): MenuItem[] {
  const menu = buildMenu(resources);
  const byKey = new Map(menu.map((group) => [group.key, group]));

  const ordered = [...pages].sort((a, b) => Number(b.kind === 'chat') - Number(a.kind === 'chat'));
  for (const page of ordered) {
    let group = byKey.get(page.group);
    if (!group) {
      group = { key: page.group, label: page.group.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase()), children: [] };
      byKey.set(page.group, group);
      menu.push(group);
    }
    group.children!.push({ key: page.path, label: page.kind === 'chat' ? `💬 ${page.label}` : page.label });
  }

  return menu;
}

