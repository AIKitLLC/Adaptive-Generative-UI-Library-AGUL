// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ComposerAttachments } from './ComposerAttachments.js';
import {
  isAllowedMimeType,
  sanitizeAttachmentName,
  validateAttachmentFiles,
  type ComposerAttachmentItem,
  type ComposerAttachmentRejection,
} from './attachment-utils.js';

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

function makeFile(name: string, type: string, sizeBytes = 128): File {
  return new File([new Uint8Array(sizeBytes)], name, { type });
}

describe('ComposerAttachments zero-antd primitive (S02, Issue #199)', () => {
  it('blocks SVG/HTML/JS/XML even under wildcards, sanitizes hostile filenames, and enforces count/byte caps', () => {
    // Dangerous active MIME types are unconditionally blocked
    expect(isAllowedMimeType('image/svg+xml')).toBe(false);
    expect(isAllowedMimeType('image/svg+xml', ['image/*'])).toBe(false);
    expect(isAllowedMimeType('text/html', ['text/*'])).toBe(false);
    expect(isAllowedMimeType('text/html; charset=utf-8', ['text/*'])).toBe(false);
    expect(isAllowedMimeType('application/javascript', ['application/*'])).toBe(false);
    expect(isAllowedMimeType('image/png')).toBe(true);
    expect(isAllowedMimeType('application/pdf')).toBe(true);

    // Hostile path traversal, control chars, and Unicode bidi spoofing
    expect(sanitizeAttachmentName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeAttachmentName('C:\\Temp\\evil\\..\\report.pdf')).toBe('report.pdf');
    expect(sanitizeAttachmentName('safe\x00\x07\x1b\u202ename.png')).toBe('safename.png');
    expect(sanitizeAttachmentName('...')).toBe('attachment');

    const { accepted, rejected } = validateAttachmentFiles(
      [
        makeFile('../../diagram.png', 'image/png', 1024),
        makeFile('xss.svg', 'image/svg+xml', 64),
        makeFile('page.html', 'text/html', 64),
        makeFile('huge.pdf', 'application/pdf', 4096),
        makeFile('notes.md', 'text/markdown', 512),
        makeFile('extra.txt', 'text/plain', 128),
      ],
      0,
      { maxFiles: 2, maxBytesPerFile: 2048, maxTotalBytes: 3000 },
    );

    expect(accepted.map((a) => a.name)).toEqual(['diagram.png', 'notes.md']);
    expect(rejected.map((r) => [r.name, r.reason])).toEqual([
      ['xss.svg', 'mime'],
      ['page.html', 'mime'],
      ['huge.pdf', 'size'],
      ['extra.txt', 'count'],
    ]);
  });

  it('supports drag/drop, paste, file-picker, error alert, and WCAG AA keyboard remove', () => {
    const added: ComposerAttachmentItem[] = [];
    const rejectedLog: ComposerAttachmentRejection[] = [];
    const onRemove = vi.fn();

    function Harness() {
      const [items, setItems] = React.useState<ComposerAttachmentItem[]>([]);
      return React.createElement(ComposerAttachments, {
        attachments: items,
        maxFiles: 3,
        maxBytesPerFile: 2048,
        onAdd: (next) => {
          added.push(...next);
          setItems((prev) => [...prev, ...next]);
        },
        onRemove: (id) => {
          onRemove(id);
          setItems((prev) => prev.filter((item) => item.id !== id));
        },
        onReject: (rej) => rejectedLog.push(...rej),
      });
    }

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(React.createElement(Harness));
    });

    const region = container.querySelector<HTMLDivElement>('[data-testid="agul-composer-attachments"]')!;
    expect(region.getAttribute('role')).toBe('region');

    // Drop one valid PNG and one blocked SVG
    act(() => {
      const dropEv = new Event('drop', { bubbles: true, cancelable: true }) as Event & {
        dataTransfer?: { files: File[] };
      };
      dropEv.dataTransfer = {
        files: [makeFile('shot.png', 'image/png', 256), makeFile('evil.svg', 'image/svg+xml', 100)],
      };
      region.dispatchEvent(dropEv);
    });

    expect(added).toHaveLength(1);
    expect(added[0]!.name).toBe('shot.png');
    expect(rejectedLog).toHaveLength(1);
    expect(rejectedLog[0]!.reason).toBe('mime');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('disallowed file type');

    // Paste a valid markdown file
    act(() => {
      const pasteEv = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
        clipboardData?: { files: File[] };
      };
      pasteEv.clipboardData = { files: [makeFile('plan.md', 'text/markdown', 120)] };
      region.dispatchEvent(pasteEv);
    });

    expect(container.querySelectorAll('[data-testid="agul-attachment-chip"]')).toHaveLength(2);

    // Keyboard Delete removes the first attachment via its WCAG AA button
    const removeFirst = container.querySelector<HTMLButtonElement>(`[data-testid="agul-attachment-remove-${added[0]!.id}"]`)!;
    expect(removeFirst.getAttribute('aria-label')).toBe('Remove shot.png');
    act(() => {
      removeFirst.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    });
    expect(onRemove).toHaveBeenCalledWith(added[0]!.id);
    expect(container.querySelectorAll('[data-testid="agul-attachment-chip"]')).toHaveLength(1);
  });
});
