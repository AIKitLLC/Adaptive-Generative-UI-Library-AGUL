// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ToolPart } from '@aikitstudio/agul-chat';
import { ApprovalCard } from './ApprovalCard.js';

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

function mountApproval(tool: ToolPart, onAnswer: (approved: boolean) => void) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(React.createElement(ApprovalCard, { tool, onAnswer }));
  });
  return container;
}

describe('ApprovalCard zero-antd Typography regression (#184)', () => {
  it('renders accessible semantic <strong> reason without antd Typography wrapper and wires Approve/Deny', () => {
    const onAnswer = vi.fn();
    const tool: ToolPart = {
      type: 'tool',
      toolCallId: 'tc-1',
      toolName: 'delete_pet',
      state: 'approval-requested',
      inputText: '{"id":42}',
      input: { id: 42 },
      approval: {
        id: 'apr-1',
        requestReason: 'Delete pet #42 permanently?',
      },
    };

    const el = mountApproval(tool, onAnswer);
    const strong = el.querySelector('[data-testid="agul-chat-approval"] strong');
    expect(strong).not.toBeNull();
    expect(strong?.textContent).toBe('Delete pet #42 permanently?');
    // Must not pull antd Typography DOM wrapper
    expect(el.querySelector('.ant-typography')).toBeNull();

    const approveBtn = el.querySelector<HTMLButtonElement>('[data-testid="agul-chat-approve"]');
    const denyBtn = el.querySelector<HTMLButtonElement>('[data-testid="agul-chat-deny"]');
    expect(approveBtn).not.toBeNull();
    expect(denyBtn).not.toBeNull();

    act(() => {
      denyBtn?.click();
      approveBtn?.click();
    });
    expect(onAnswer).toHaveBeenNthCalledWith(1, false);
    expect(onAnswer).toHaveBeenNthCalledWith(2, true);
  });

  it('renders default <strong> fallback, unknown-tool warning, and answered/expired states cleanly', () => {
    const el = mountApproval(
      {
        type: 'tool',
        toolCallId: 'tc-2',
        toolName: '',
        state: 'approval-requested',
        inputText: '',
        approval: { id: 'apr-2' },
      },
      vi.fn(),
    );
    expect(el.querySelector('strong')?.textContent).toBe('This action needs your approval');
    expect(el.querySelector('[data-testid="agul-chat-approval-unknown"]')).not.toBeNull();
    expect(el.querySelector('.ant-typography')).toBeNull();

    act(() => {
      root?.render(
        React.createElement(ApprovalCard, {
          tool: {
            type: 'tool',
            toolCallId: 'tc-3',
            toolName: 'run_sql',
            state: 'output-available',
            inputText: '{}',
            approval: { id: 'apr-3', approved: true },
          },
          onAnswer: vi.fn(),
        }),
      );
    });
    expect(el.querySelector('[data-testid="agul-chat-approval-answer"]')?.textContent).toBe('You approved this');
  });
});
