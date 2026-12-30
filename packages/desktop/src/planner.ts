import type {
  DesktopAppSpec,
  DesktopPaneSpec,
  DesktopValidationIssue,
  KeyChord,
  PlanDesktopInput,
  SolvedPaneRect,
  SplitNodeSpec,
} from './types';

const MIN_PANE_DIM = 120;

export function normalizeChord(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .split('+')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .sort((a, b) => {
      const rank = (k: string): number => {
        if (k === 'mod' || k === 'cmd' || k === 'meta') return 0;
        if (k === 'ctrl' || k === 'control') return 1;
        if (k === 'alt' || k === 'opt' || k === 'option') return 2;
        if (k === 'shift') return 3;
        return 4;
      };
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      return a.localeCompare(b);
    })
    .join('+');
}

function buildDefaultPanes(input: PlanDesktopInput): DesktopPaneSpec[] {
  const caps = new Set((input.capabilities ?? []).map((c) => c.toLowerCase()));
  const panes: DesktopPaneSpec[] = [
    {
      id: 'files',
      title: 'Workspace',
      kind: 'file-tree',
      region: 'left',
      minWidth: 200,
      minHeight: 240,
      closable: true,
    },
    {
      id: 'chat',
      title: 'Agent Chat',
      kind: 'chat-thread',
      region: 'center',
      minWidth: 360,
      minHeight: 240,
      closable: false,
    },
    {
      id: 'diff',
      title: 'Code & Diff',
      kind: 'code-diff',
      region: 'right',
      minWidth: 280,
      minHeight: 240,
      closable: true,
    },
    {
      id: 'approval',
      title: 'Approval Guard',
      kind: 'approval-sheet',
      region: 'modal',
      minWidth: 320,
      minHeight: 160,
      closable: false,
    },
    {
      id: 'palette',
      title: 'Command Palette',
      kind: 'command-palette',
      region: 'modal',
      minWidth: 360,
      minHeight: 180,
      closable: true,
    },
  ];

  if (caps.has('codegraph')) {
    panes.push({
      id: 'codegraph',
      title: 'CodeGraph',
      kind: 'codegraph-view',
      region: 'right',
      minWidth: 280,
      minHeight: 200,
      closable: true,
      requiresMode: 'plan',
    });
  }
  if (caps.has('agent-team') || caps.has('subagents')) {
    panes.push({
      id: 'team',
      title: 'Agent Team',
      kind: 'agent-team',
      region: 'bottom',
      minWidth: 280,
      minHeight: 160,
      closable: true,
    });
  }
  if (caps.has('terminal')) {
    panes.push({
      id: 'terminal',
      title: 'Terminal',
      kind: 'terminal',
      region: 'bottom',
      minWidth: 300,
      minHeight: 160,
      closable: true,
      requiresMode: 'act',
    });
  }

  for (const res of input.resources ?? []) {
    const rid = `res-${res.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}`;
    if (!panes.some((p) => p.id === rid)) {
      panes.push({
        id: rid,
        title: res.name,
        kind: res.kind === 'chat' ? 'chat-thread' : res.kind === 'action' ? 'action-cards' : 'form-sheet',
        region: 'right',
        minWidth: 260,
        minHeight: 180,
        closable: true,
        sourceContract: `resource:${res.name}`,
      });
    }
  }

  for (const ex of input.extraPanes ?? []) {
    if (!panes.some((p) => p.id === ex.id)) {
      panes.push({
        id: ex.id,
        title: ex.title,
        kind: ex.kind,
        region: ex.region ?? 'right',
        minWidth: 220,
        minHeight: 160,
        closable: true,
        sourceContract: ex.sourceContract,
      });
    }
  }

  return panes;
}

export function planDesktopApp(input: PlanDesktopInput): DesktopAppSpec {
  const panes = buildDefaultPanes(input);
  const rightIds = panes.filter((p) => p.region === 'right').map((p) => p.id);
  const bottomIds = panes.filter((p) => p.region === 'bottom').map((p) => p.id);

  const rightNode: SplitNodeSpec =
    rightIds.length >= 2
      ? {
          type: 'split',
          id: 'split-right-stack',
          direction: 'vertical',
          ratio: 0.58,
          first: { type: 'leaf', paneId: rightIds[0] },
          second: { type: 'leaf', paneId: rightIds[1] },
        }
      : { type: 'leaf', paneId: rightIds[0] ?? 'diff' };

  const centerRight: SplitNodeSpec = {
    type: 'split',
    id: 'split-center-right',
    direction: 'horizontal',
    ratio: 0.54,
    first: { type: 'leaf', paneId: 'chat' },
    second: rightNode,
  };

  const mainArea: SplitNodeSpec =
    bottomIds.length > 0
      ? {
          type: 'split',
          id: 'split-main-bottom',
          direction: 'vertical',
          ratio: 0.72,
          first: centerRight,
          second: { type: 'leaf', paneId: bottomIds[0] },
        }
      : centerRight;

  const layout: SplitNodeSpec = {
    type: 'split',
    id: 'split-root',
    direction: 'horizontal',
    ratio: 0.2,
    first: { type: 'leaf', paneId: 'files' },
    second: mainArea,
  };

  const keybindings: KeyChord[] = [
    { id: 'kb-palette', chord: 'Mod+K', action: 'palette.toggle', scope: 'global' },
    { id: 'kb-sidebar', chord: 'Mod+B', action: 'pane.toggle:files', scope: 'global' },
    { id: 'kb-drawer', chord: 'Mod+J', action: 'drawer.toggle', scope: 'global' },
    { id: 'kb-graph', chord: 'Mod+Shift+G', action: 'pane.focus:codegraph', scope: 'global' },
    { id: 'kb-approve', chord: 'Mod+Enter', action: 'approval.confirm', scope: 'modal', paneId: 'approval' },
    { id: 'kb-deny', chord: 'Escape', action: 'modal.dismiss', scope: 'modal' },
  ];

  const caps = input.capabilities ?? ['chat', 'read', 'grep', 'find', 'edit', 'codegraph', 'agent-team'];

  return {
    id: input.id,
    title: input.title,
    target: input.target ?? 'alien-touch-macos',
    version: '0.2.0',
    minWindowWidth: 960,
    minWindowHeight: 600,
    transport: {
      kind: input.transport?.kind ?? 'alien-harness-rpc',
      command: input.transport?.command ?? 'alien-harness',
      args: input.transport?.args ?? ['--mode', 'rpc'],
      socketPath: input.transport?.socketPath,
      capabilities: input.transport?.capabilities ?? caps,
    },
    panes,
    layout,
    keybindings,
    menuBar: [
      { menu: 'File', label: 'Command Palette', action: 'palette.toggle', chord: 'Mod+K' },
      { menu: 'View', label: 'Toggle Workspace', action: 'pane.toggle:files', chord: 'Mod+B' },
      { menu: 'View', label: 'Toggle Bottom Drawer', action: 'drawer.toggle', chord: 'Mod+J' },
      { menu: 'View', label: 'Focus CodeGraph', action: 'pane.focus:codegraph', chord: 'Mod+Shift+G' },
    ],
    statusBar: [
      { id: 'sb-mode', label: 'Mode', align: 'left', binding: 'session.mode' },
      { id: 'sb-state', label: 'Agent', align: 'left', binding: 'agent.state' },
      { id: 'sb-cost', label: 'Cost', align: 'right', binding: 'ledger.totalUsd' },
      { id: 'sb-cache', label: 'Cache', align: 'right', binding: 'ledger.hitRatePct' },
    ],
  };
}

function collectLayoutRefs(node: SplitNodeSpec, path: string, paneIds: Set<string>, issues: DesktopValidationIssue[]): void {
  if (node.type === 'leaf') {
    if (!paneIds.has(node.paneId)) {
      issues.push({
        code: 'missing-pane-ref',
        message: `Layout references unknown pane "${node.paneId}"`,
        path,
      });
    }
    return;
  }
  if (!(node.ratio > 0 && node.ratio < 1)) {
    issues.push({
      code: 'invalid-split-ratio',
      message: `Split "${node.id}" ratio ${node.ratio} must be strictly between 0 and 1`,
      path,
    });
  }
  collectLayoutRefs(node.first, `${path}.first`, paneIds, issues);
  collectLayoutRefs(node.second, `${path}.second`, paneIds, issues);
}

export function validateDesktopSpec(spec: DesktopAppSpec): DesktopValidationIssue[] {
  const issues: DesktopValidationIssue[] = [];

  if (!spec.transport.command || spec.transport.command.trim().length === 0) {
    issues.push({
      code: 'missing-transport-command',
      message: 'Desktop transport requires a non-empty executable command',
      path: 'transport.command',
    });
  }

  if (spec.panes.length === 0) {
    issues.push({
      code: 'empty-panes',
      message: 'Desktop spec must declare at least one pane',
      path: 'panes',
    });
    return issues;
  }

  const paneIds = new Set<string>();
  for (let i = 0; i < spec.panes.length; i++) {
    const p = spec.panes[i];
    if (paneIds.has(p.id)) {
      issues.push({
        code: 'duplicate-pane-id',
        message: `Duplicate pane id "${p.id}"`,
        path: `panes[${i}].id`,
      });
    } else {
      paneIds.add(p.id);
    }
    if (p.minWidth < MIN_PANE_DIM || p.minHeight < MIN_PANE_DIM) {
      issues.push({
        code: 'min-size-violation',
        message: `Pane "${p.id}" minimum size (${p.minWidth}x${p.minHeight}) must be >= ${MIN_PANE_DIM}px`,
        path: `panes[${i}]`,
      });
    }
  }

  collectLayoutRefs(spec.layout, 'layout', paneIds, issues);

  const chordSeen = new Set<string>();
  for (let i = 0; i < spec.keybindings.length; i++) {
    const kb = spec.keybindings[i];
    const key = `${kb.scope}:${kb.paneId ?? '*'}:${normalizeChord(kb.chord)}`;
    if (chordSeen.has(key)) {
      issues.push({
        code: 'duplicate-keychord',
        message: `Conflicting key chord "${kb.chord}" in scope "${kb.scope}"`,
        path: `keybindings[${i}]`,
      });
    } else {
      chordSeen.add(key);
    }
  }

  return issues;
}

function splitMinSize(node: SplitNodeSpec, panes: Map<string, DesktopPaneSpec>, dir: 'horizontal' | 'vertical'): number {
  if (node.type === 'leaf') {
    const p = panes.get(node.paneId);
    if (!p) return MIN_PANE_DIM;
    return dir === 'horizontal' ? p.minWidth : p.minHeight;
  }
  const a = splitMinSize(node.first, panes, dir);
  const b = splitMinSize(node.second, panes, dir);
  return node.direction === dir ? a + b : Math.max(a, b);
}

export function solveSplitLayout(
  node: SplitNodeSpec,
  width: number,
  height: number,
  panes: DesktopPaneSpec[] = [],
  originX = 0,
  originY = 0
): SolvedPaneRect[] {
  const w = Math.max(0, Math.round(width));
  const h = Math.max(0, Math.round(height));
  const paneMap = new Map(panes.map((p) => [p.id, p]));

  const visit = (cur: SplitNodeSpec, x: number, y: number, cw: number, ch: number): SolvedPaneRect[] => {
    if (cur.type === 'leaf') {
      return [{ paneId: cur.paneId, x, y, w: cw, h: ch }];
    }
    const ratio = Math.min(0.9, Math.max(0.1, cur.ratio));
    if (cur.direction === 'horizontal') {
      const minA = splitMinSize(cur.first, paneMap, 'horizontal');
      const minB = splitMinSize(cur.second, paneMap, 'horizontal');
      let firstW = Math.round(cw * ratio);
      if (cw >= minA + minB) {
        firstW = Math.min(Math.max(firstW, minA), cw - minB);
      } else {
        firstW = Math.round(cw * (minA / Math.max(1, minA + minB)));
      }
      const secondW = Math.max(0, cw - firstW);
      return [
        ...visit(cur.first, x, y, firstW, ch),
        ...visit(cur.second, x + firstW, y, secondW, ch),
      ];
    }
    const minA = splitMinSize(cur.first, paneMap, 'vertical');
    const minB = splitMinSize(cur.second, paneMap, 'vertical');
    let firstH = Math.round(ch * ratio);
    if (ch >= minA + minB) {
      firstH = Math.min(Math.max(firstH, minA), ch - minB);
    } else {
      firstH = Math.round(ch * (minA / Math.max(1, minA + minB)));
    }
    const secondH = Math.max(0, ch - firstH);
    return [
      ...visit(cur.first, x, y, cw, firstH),
      ...visit(cur.second, x, y + firstH, cw, secondH),
    ];
  };

  return visit(node, originX, originY, w, h);
}
