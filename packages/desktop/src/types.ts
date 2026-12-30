export type DesktopTarget =
  | 'alien-touch-macos'
  | 'alien-touch-linux'
  | 'alien-touch-wasm';

export type DesktopPaneKind =
  | 'chat-thread'
  | 'code-diff'
  | 'terminal'
  | 'approval-sheet'
  | 'action-cards'
  | 'agent-team'
  | 'job-queue'
  | 'deliverables'
  | 'command-palette'
  | 'file-tree'
  | 'codegraph-view'
  | 'inspector'
  | 'form-sheet';

export type SplitDirection = 'horizontal' | 'vertical';

export type DockRegion = 'left' | 'center' | 'right' | 'bottom' | 'modal';

export type KeyChordScope = 'global' | 'pane' | 'modal';

export interface KeyChord {
  id: string;
  chord: string;
  action: string;
  scope: KeyChordScope;
  paneId?: string;
}

export interface DesktopTransportSpec {
  kind: 'alien-harness-rpc' | 'acp-jsonrpc' | 'mcp-stdio';
  command: string;
  args: string[];
  socketPath?: string;
  capabilities: string[];
}

export interface DesktopPaneSpec {
  id: string;
  title: string;
  kind: DesktopPaneKind;
  region: DockRegion;
  minWidth: number;
  minHeight: number;
  closable: boolean;
  requiresMode?: 'plan' | 'act' | 'architect' | 'review';
  sourceContract?: string;
}

export interface SplitLeafSpec {
  type: 'leaf';
  paneId: string;
}

export interface SplitBranchSpec {
  type: 'split';
  id: string;
  direction: SplitDirection;
  ratio: number;
  first: SplitNodeSpec;
  second: SplitNodeSpec;
}

export type SplitNodeSpec = SplitLeafSpec | SplitBranchSpec;

export interface MenuBarItemSpec {
  menu: string;
  label: string;
  action: string;
  chord?: string;
}

export interface StatusBarSegmentSpec {
  id: string;
  label: string;
  align: 'left' | 'right';
  binding: string;
}

export interface DesktopAppSpec {
  id: string;
  title: string;
  target: DesktopTarget;
  version: string;
  minWindowWidth: number;
  minWindowHeight: number;
  transport: DesktopTransportSpec;
  panes: DesktopPaneSpec[];
  layout: SplitNodeSpec;
  keybindings: KeyChord[];
  menuBar: MenuBarItemSpec[];
  statusBar: StatusBarSegmentSpec[];
}

export interface DesktopValidationIssue {
  code:
    | 'duplicate-pane-id'
    | 'missing-pane-ref'
    | 'duplicate-keychord'
    | 'invalid-split-ratio'
    | 'min-size-violation'
    | 'missing-transport-command'
    | 'empty-panes';
  message: string;
  path: string;
}

export interface SolvedPaneRect {
  paneId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type DesktopRpcPatchKind =
  | 'chat-stream'
  | 'chat-reasoning'
  | 'chat-message-end'
  | 'approval-modal'
  | 'tool-activity'
  | 'agent-team'
  | 'status-busy'
  | 'status-idle'
  | 'ignore'
  | 'invalid';

export interface DesktopRpcPatch {
  kind: DesktopRpcPatchKind;
  targetPane: DesktopPaneKind | 'status-bar' | 'none';
  eventType: string;
  text?: string;
  toolName?: string;
  callId?: string;
  ok?: boolean;
  busy?: boolean;
  rawError?: string;
}

export interface PlanDesktopInput {
  id: string;
  title: string;
  target?: DesktopTarget;
  capabilities?: string[];
  extraPanes?: Array<{
    id: string;
    title: string;
    kind: DesktopPaneKind;
    region?: DockRegion;
    sourceContract?: string;
  }>;
  resources?: Array<{
    name: string;
    kind: 'crud' | 'action' | 'chat';
  }>;
  transport?: Partial<DesktopTransportSpec>;
}
