import { describe, expect, it } from 'vite-plus/test';
import {
  emitAlienTouchDesktop,
  mapHarnessRpcEvent,
  normalizeChord,
  planDesktopApp,
  solveSplitLayout,
  validateDesktopSpec,
} from './index';

describe('@aikitstudio/agul-desktop', () => {
  it('plans a valid multi-pane native desktop spec with codegraph and team panes', () => {
    const spec = planDesktopApp({
      id: 'alien-studio',
      title: 'Alien Studio Desktop',
      capabilities: ['chat', 'codegraph', 'agent-team', 'terminal'],
      resources: [{ name: 'Sessions', kind: 'crud' }],
    });
    expect(validateDesktopSpec(spec)).toEqual([]);
    expect(spec.panes.some((p) => p.kind === 'codegraph-view')).toBe(true);
    expect(spec.panes.some((p) => p.kind === 'agent-team')).toBe(true);
    expect(spec.panes.some((p) => p.kind === 'terminal')).toBe(true);
    expect(spec.panes.some((p) => p.id === 'res-sessions')).toBe(true);
  });

  it('normalizes key chords deterministically', () => {
    expect(normalizeChord('Shift + Cmd + G')).toBe('cmd+shift+g');
    expect(normalizeChord('mod+k')).toBe('mod+k');
  });

  it('catches duplicate pane ids, conflicts, invalid ratios, min sizes, and missing transport', () => {
    const spec = planDesktopApp({ id: 'bad', title: 'Bad App' });
    spec.transport.command = '  ';
    spec.panes.push({ ...spec.panes[0], minWidth: 80 });
    spec.keybindings.push({ id: 'dup', chord: 'mod + k', action: 'other', scope: 'global' });
    if (spec.layout.type === 'split') {
      spec.layout.ratio = 1.5;
      spec.layout.first = { type: 'leaf', paneId: 'nonexistent' };
    }
    const codes = new Set(validateDesktopSpec(spec).map((i) => i.code));
    expect(codes.has('missing-transport-command')).toBe(true);
    expect(codes.has('duplicate-pane-id')).toBe(true);
    expect(codes.has('min-size-violation')).toBe(true);
    expect(codes.has('duplicate-keychord')).toBe(true);
    expect(codes.has('invalid-split-ratio')).toBe(true);
    expect(codes.has('missing-pane-ref')).toBe(true);
  });

  it('solves nested split rectangles respecting minimum pane dimensions', () => {
    const spec = planDesktopApp({ id: 'layout', title: 'Layout', capabilities: ['codegraph', 'agent-team'] });
    const rects = solveSplitLayout(spec.layout, 1440, 900, spec.panes);
    expect(rects.length).toBeGreaterThanOrEqual(4);
    const totalArea = rects.reduce((acc, r) => acc + r.w * r.h, 0);
    expect(totalArea).toBe(1440 * 900);
    const files = rects.find((r) => r.paneId === 'files');
    expect(files && files.w >= 200).toBe(true);
  });

  it('maps alien-harness RPC events and fails closed on malformed JSON', () => {
    expect(mapHarnessRpcEvent('{"type":"agent_start"}').kind).toBe('status-busy');
    expect(mapHarnessRpcEvent('{"type":"agent_settled"}').kind).toBe('status-idle');
    expect(mapHarnessRpcEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'hello' },
    })).toMatchObject({ kind: 'chat-stream', text: 'hello' });
    expect(mapHarnessRpcEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'thinking_delta', delta: 'plan' },
    })).toMatchObject({ kind: 'chat-reasoning', text: 'plan' });
    expect(mapHarnessRpcEvent({
      type: 'tool_execution_end',
      toolName: 'read',
      toolCallId: 'c1',
      isError: false,
    })).toMatchObject({ kind: 'tool-activity', ok: true, toolName: 'read' });
    expect(mapHarnessRpcEvent({
      type: 'approval_request',
      id: 'ap1',
      toolName: 'bash',
      summary: 'Run tests',
    })).toMatchObject({ kind: 'approval-modal', targetPane: 'approval-sheet' });
    expect(mapHarnessRpcEvent('{bad json').kind).toBe('invalid');
    expect(mapHarnessRpcEvent('   ').kind).toBe('ignore');
    expect(mapHarnessRpcEvent({ type: 'unknown_event' }).kind).toBe('ignore');
  });

  it('emits deterministic pure 7-bit ASCII Alien .aln desktop code', () => {
    const spec = planDesktopApp({
      id: 'alien-desktop',
      title: 'Alien Native Desktop',
      capabilities: ['chat', 'codegraph', 'agent-team'],
    });
    const out1 = emitAlienTouchDesktop(spec);
    const out2 = emitAlienTouchDesktop(spec);
    expect(out1).toBe(out2);
    expect(out1).toContain('(module agul_desktop.alien_desktop');
    expect(out1).toContain('resolve-keybind-action');
    expect([...out1].every((ch) => ch.charCodeAt(0) <= 127)).toBe(true);
  });
});
