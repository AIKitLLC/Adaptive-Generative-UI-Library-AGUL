// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vite-plus/test';
import { MarkdownContent } from './MarkdownContent.js';

describe('MarkdownContent RT-2 GFM/Math/Footnote/Image/Autolink rendering', () => {
  it('renders task lists, display/inline math, footnotes, bare autolinks, and safe images while blocking unsafe images', () => {
    const doc = [
      '- [x] Completed item',
      '- [ ] Pending item',
      '',
      'See https://aikit.studio/docs and \\(E=mc^2\\)[^1].',
      '',
      'Logo ![AGUL](https://aikit.studio/logo.png) Evil ![bad](javascript:alert(1))',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '[^1]: Verified footnote body',
      '',
    ].join('\n');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      act(() => {
        root.render(<MarkdownContent text={doc} done={true} />);
      });

      // Task list checkboxes
      const checkboxes = container.querySelectorAll('input[type="checkbox"]');
      expect(checkboxes).toHaveLength(2);
      expect((checkboxes[0] as HTMLInputElement).checked).toBe(true);
      expect((checkboxes[1] as HTMLInputElement).checked).toBe(false);

      // Bare autolink
      const link = container.querySelector('a[href="https://aikit.studio/docs"]');
      expect(link).not.toBeNull();

      // Safe image rendered; hostile javascript: image stripped to plain alt text
      const imgs = container.querySelectorAll('img');
      expect(imgs).toHaveLength(1);
      expect(imgs[0]?.getAttribute('src')).toBe('https://aikit.studio/logo.png');
      expect(imgs[0]?.getAttribute('alt')).toBe('AGUL');
      expect(container.textContent).toContain('bad');

      // Inline math & display math block
      expect(container.querySelector('[data-math="inline"]')?.textContent).toBe('E=mc^2');
      expect(container.querySelector('pre[data-math="display"]')?.textContent).toContain('a^2 + b^2 = c^2');

      // Footnote ref & definition
      expect(container.querySelector('sup[data-footnote-ref="1"]')?.textContent).toBe('[1]');
      expect(container.querySelector('[data-footnote-def="1"]')?.textContent).toContain('Verified footnote body');
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  });
});
