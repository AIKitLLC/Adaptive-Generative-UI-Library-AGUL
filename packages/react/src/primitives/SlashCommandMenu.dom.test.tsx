// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createAgulThemeVars } from './themes.js';
import { SlashCommandMenu } from './SlashCommandMenu.js';
import { filterSlashCommands, type SlashCommandItem } from './slash-utils.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  root = null;
  container?.remove();
  container = null;
});

const COMMANDS: SlashCommandItem[] = [
  { id: 'fix', command: '/fix', label: 'Fix issues', description: 'Repair failing tests', keywords: ['debug', 'patch'] },
  { id: 'explain', command: '/explain', label: 'Explain code', description: 'Walk through selected lines' },
  { id: 'disabled-cmd', command: '/admin', label: 'Admin reset', disabled: true },
  { id: 'test', command: '/test', label: 'Run tests', description: 'Execute test suite', shortcut: '⌘T' },
  { id: 'find', command: '/find', label: 'Find references', description: 'Locate symbol callers' },
];

describe('SlashCommandMenu zero-antd primitive (S09, Issue #199)', () => {
  it('filters deterministically with prefix-first ranking, bounded maxVisible, and zero-ReDoS O(N) safety', () => {
    const hits = filterSlashCommands(COMMANDS, '/fi', 8);
    expect(hits.map((c) => c.id)).toEqual(['fix', 'find']);

    // Keyword substring match works cleanly
    expect(filterSlashCommands(COMMANDS, 'patch', 8).map((c) => c.id)).toEqual(['fix']);

    // Bounded maxVisible
    expect(filterSlashCommands(COMMANDS, '', 2)).toHaveLength(2);

    // Hostile 20k-char query stays bounded & linear (< 50 ms)
    const manyItems: SlashCommandItem[] = Array.from({ length: 500 }, (_, i) => ({
      id: `c-${i}`,
      command: `/cmd${i}`,
      label: `Command ${i}`,
    }));
    const t0 = performance.now();
    const res = filterSlashCommands(manyItems, '/' + 'a+'.repeat(10_000), 5);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(res).toEqual([]);
  });

  it('implements role=listbox, aria-activedescendant, Arrow/Home/End/Enter/Escape nav, and theme tokens', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        React.createElement(SlashCommandMenu, {
          items: COMMANDS,
          query: '',
          open: true,
          onSelect,
          onClose,
          style: createAgulThemeVars('dark'),
        }),
      );
    });

    const listbox = container.querySelector<HTMLDivElement>('[data-testid="agul-slash-menu"]')!;
    expect(listbox.getAttribute('role')).toBe('listbox');
    expect(listbox.getAttribute('aria-activedescendant')).toBe('agul-slash-menu-opt-fix');

    const options = container.querySelectorAll('[role="option"]');
    expect(options).toHaveLength(5);
    expect(options[0]!.getAttribute('aria-selected')).toBe('true');
    expect(options[2]!.getAttribute('aria-disabled')).toBe('true');

    // ArrowDown: fix (0) -> explain (1) -> skips disabled admin (2) -> test (3)
    act(() => {
      listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    expect(listbox.getAttribute('aria-activedescendant')).toBe('agul-slash-menu-opt-explain');

    act(() => {
      listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    expect(listbox.getAttribute('aria-activedescendant')).toBe('agul-slash-menu-opt-test');

    // Enter selects active option ('test')
    act(() => {
      listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]![0]).toMatchObject({ id: 'test', command: '/test' });

    // End jumps to last enabled ('find'), Home returns to first enabled ('fix')
    act(() => {
      listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    });
    expect(listbox.getAttribute('aria-activedescendant')).toBe('agul-slash-menu-opt-find');

    act(() => {
      listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    });
    expect(listbox.getAttribute('aria-activedescendant')).toBe('agul-slash-menu-opt-fix');

    // Escape closes menu
    act(() => {
      listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Clicking a disabled item must not trigger onSelect
    act(() => {
      (options[2] as HTMLElement).click();
    });
    expect(onSelect).toHaveBeenCalledTimes(1);

    // open=false unmounts listbox cleanly
    act(() => {
      root?.render(
        React.createElement(SlashCommandMenu, {
          items: COMMANDS,
          query: '',
          open: false,
          onSelect,
          onClose,
        }),
      );
    });
    expect(container.querySelector('[data-testid="agul-slash-menu"]')).toBeNull();
  });
});
