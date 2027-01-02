export { AGULRenderer, createAGULFromSpec, createAGULFromJsonSchema, parseSpecText } from './AGULRenderer.js';
export type { AGULRendererProps } from './AGULRenderer.js';

export {
  configureAgulAuth,
  createAgulHttp,
  withProxy,
  agulHttp,
  agulFetcher,
  resolveAuthHeaders,
  createAgulFetch,
} from './http/client.js';
export { useAgulAuth, AuthMenu, SignInModal, SignInPanel } from './auth/AuthUi.js';
export type { AgulAuthOptions, AgulOAuthOptions, AgulAuthState, SignInReason } from './auth/controller.js';
export { AgulSessionStore, signRequest, isApiUrl, describeUser, grantsFromCredentials } from './auth/session.js';
export type { AgulCredential, AgulCredentials, AgulAuthStorage, AgulUser } from './auth/session.js';
export { startAuthorization, completeAuthorization, requestToken, refreshCredential, discoverOidc, pkceChallenge } from './auth/oauth.js';
export type { GetAuthHeaders, AgulAuthConfig } from './http/client.js';

export { PluginProvider, useAgulPlugins } from './plugins/PluginContext.js';
export { resolveFieldPlugin } from './plugins/registry.js';
export { choiceCardsPlugin, gameWidgetPlugins, progressXpPlugin, scoreMeterPlugin } from './plugins/game-widgets.js';
export { ChoiceCards } from './components/widgets/ChoiceCards.js';
export { ScoreMeter } from './components/widgets/ScoreMeter.js';
export { ProgressXp } from './components/widgets/ProgressXp.js';
export { InfoCard, type InfoCardProps, type InfoCardClassNames } from './primitives/InfoCard.js';
export { AGUL_TOKEN_DEFAULTS, type AgulTokenName } from './primitives/tokens.js';
export {
  AGUL_DARK_TOKENS,
  AGUL_HIGH_CONTRAST_TOKENS,
  createAgulThemeVars,
  type AgulThemePreset,
} from './primitives/themes.js';
export { PromptChips, type PromptChipsProps, type PromptSuggestion } from './primitives/PromptChips.js';
export { ThoughtChain, type ThoughtChainProps, type ThoughtStep, type ThoughtStepStatus } from './primitives/ThoughtChain.js';
export { MessageActions, type MessageActionsProps, type MessageFeedback } from './primitives/MessageActions.js';
export { Callout, type CalloutProps, type CalloutTone } from './primitives/Callout.js';
export { MarkdownContent, type MarkdownContentProps, type CustomTagRenderer } from './components/chat/MarkdownContent.js';
export { readSchemaExtension, readSchemaWidget, readWizardConfig } from './plugins/schema-extensions.js';
export type {
  AgulFieldPlugin,
  AgulFieldRenderContext,
  AgulWizardConfig,
  AgulWizardStep,
} from './plugins/types.js';

export {
  AgulRuntimeProvider,
  useAgulRuntime,
  useAgulFetcher,
  useAgulNavigate,
  useRevalidateList,
} from './runtime.js';
export type { AgulRuntime } from './runtime.js';

export { AppLayout } from './components/AppLayout.js';
export { ActionView } from './components/ActionView.js';
export type { ActionViewProps } from './components/ActionView.js';
export type { ActionAppearance, ActionOutcome } from './components/ActionResult.js';
export { ChatView } from './components/ChatView.js';
export type { ChatViewProps, ChatAttachment, ChatObservabilityHooks } from './components/ChatView.js';
export type { ToolCallRenderer } from './components/chat/MessageBubble.js';
export { ResultView } from './components/ResultView.js';
export { readStream, extractChunkText } from './http/stream.js';
export { clearSpecCache } from './http/spec-cache.js';
export { toListPage, fetchListPage } from './http/list-page.js';
export type { ListPage, ListRow } from './http/list-page.js';
export {
  preloadNextLevelResources,
  preloadChildResources,
  resolveChildParams,
  selectNextLevelResources,
  clearPreloadRegistry,
} from './http/preload.js';
export type { PreloadResourcesOptions } from './http/preload.js';
export { ListView } from './components/ListView.js';
export { DetailView } from './components/DetailView.js';
export { FormView } from './components/FormView.js';

export {
  parseOpenAPI,
  parseOpenAPISync,
  parseJsonSchema,
  wrapJsonSchemaAsOpenAPI,
  generateRoutes,
  groupRoutesByTag,
  generateMenu,
  buildApiUrl,
  getCrudOperations,
  getResourceRoot,
  routesShareResource,
  resolveRef,
  getResponseSchema,
  getRequestSchema,
  buildResources,
  buildMenu,
  inferResourceHierarchy,
  applyResourceHierarchy,
  getResourceAncestors,
  planUi,
  heuristicDecisions,
  resolveDecisions,
  mergeDecisions,
  summarizeOperations,
  createHttpDecisionProvider,
  createLlmDecisionProvider,
  withDecisionCache,
  DECISION_JSON_SCHEMA,
  DECISION_SYSTEM_PROMPT,
  buildDecisionPrompt,
  parseDecisionResponse,
  dereferenceSchema,
  joinUrl,
  parseListQueryBindings,
  withFallbackPagination,
  getDefaultListQueryState,
  buildListApiUrl,
  buildListQueryString,
  canAccessEndpoint,
  grantsFromClaims,
  decodeJwt,
  isPublicOperation,
  requiredRoles,
  readInfoCard,
} from '@aikitstudio/agul-core';

export type {
  AgulInfoCard,
  AgulInfoItem,
  ParsedAPI,
  ParsedEndpoint,
  RouteConfig,
  SchemaObject,
  MenuItem,
  ComponentType,
  HttpMethod,
  JsonSchemaInputOptions,
  ListQueryParamBinding,
  ListQueryState,
  Resource,
  ResourceOperation,
  ResourcePaths,
  ResourceHierarchyNode,
  ResolvedHierarchyLink,
  UiKind,
  UiDecision,
  UiDecisionProvider,
  ProposedDecision,
  OperationSummary,
  OperationPage,
  UiPlan,
  ChatBinding,
  StreamFormat,
  LlmCompletionRequest,
  SecurityScheme,
  OAuthFlow,
  OAuthFlows,
  AccessGrants,
  PlanOptions,
} from '@aikitstudio/agul-core';
