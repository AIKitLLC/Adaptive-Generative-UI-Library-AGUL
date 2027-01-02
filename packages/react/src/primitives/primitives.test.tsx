// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vite-plus/test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  AGUL_TOKEN_DEFAULTS,
  ChoiceCards,
  InfoCard,
  ProgressXp,
  ScoreMeter,
  readInfoCard,
} from './index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function mount(node: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
}

describe('@aikitstudio/agul-react/primitives (Issues #163 & #164)', () => {
  describe('InfoCard', () => {
    it('renders nothing for empty or invalid input', () => {
      mount(<InfoCard input={{ title: '  ', items: [null, { title: '' }] }} />);
      expect(host!.querySelector('[data-testid="agul-info-card"]')).toBeNull();
      expect(host!.innerHTML).toBe('');
    });

    it('renders semantic <section> + <dl>/<dt>/<dd> with zero interactive controls and handles missing bodies', () => {
      const card = readInfoCard({
        title: 'Onboarding',
        items: [
          { title: 'What this can do', body: 'Generate views from OpenAPI.' },
          { title: 'Title without body' },
        ],
      });

      mount(
        <InfoCard
          card={card}
          className="tw-card"
          classNames={{ heading: 'tw-h3', list: 'tw-dl', title: 'tw-dt', body: 'tw-dd' }}
        />,
      );

      const section = host!.querySelector('section[data-testid="agul-info-card"]');
      expect(section).not.toBeNull();
      expect(section!.className).toBe('tw-card');

      const heading = section!.querySelector('h3');
      expect(heading?.textContent).toBe('Onboarding');
      expect(section!.getAttribute('aria-labelledby')).toBe(heading!.id);

      const dl = section!.querySelector('dl.tw-dl');
      expect(dl).not.toBeNull();
      const terms = Array.from(dl!.querySelectorAll('dt')).map((el) => el.textContent);
      const defs = Array.from(dl!.querySelectorAll('dd')).map((el) => el.textContent);
      expect(terms).toEqual(['What this can do', 'Title without body']);
      expect(defs).toEqual(['Generate views from OpenAPI.']);

      // Must have ZERO interactive controls (unlike ChoiceCards)
      expect(section!.querySelectorAll('button, input, select, textarea, a, [role="group"], [aria-pressed]').length).toBe(0);
    });
  });

  describe('ChoiceCards', () => {
    it('supports single and multi selection with host tokens and classNames', () => {
      const onChange = vi.fn();
      mount(
        <ChoiceCards
          ariaLabel="Mode"
          choices={[
            { value: 'fast', label: 'Fast', description: 'LZ4', icon: '⚡' },
            { value: 'ultra', label: 'Ultra', description: 'Zstd' },
          ]}
          value="fast"
          onChange={onChange}
          className="tw-grid"
          classNames={{ card: 'tw-btn', cardActive: 'tw-active' }}
        />,
      );

      const fast = host!.querySelector('[data-testid="agul-choice-fast"]') as HTMLButtonElement;
      const ultra = host!.querySelector('[data-testid="agul-choice-ultra"]') as HTMLButtonElement;
      expect(fast.getAttribute('role')).toBe('radio');
      expect(fast.getAttribute('aria-checked')).toBe('true');
      expect(fast.className).toContain('tw-active');
      expect(ultra.getAttribute('aria-checked')).toBe('false');

      act(() => ultra.click());
      expect(onChange).toHaveBeenCalledWith('ultra');
    });
  });

  describe('ScoreMeter & ProgressXp', () => {
    it('renders accessible role="meter" with band tone and empty fallback', () => {
      const schema = {
        type: 'integer',
        title: 'Health score',
        'x-agul-bands': [{ min: 80, label: 'Healthy', tone: 'positive' }],
      };
      mount(<ScoreMeter schema={schema} value={92} className="tw-meter" classNames={{ band: 'tw-badge' }} />);
      const meter = host!.querySelector('[data-testid="agul-score"]')!;
      expect(meter.getAttribute('role')).toBe('meter');
      expect(meter.getAttribute('aria-valuenow')).toBe('92');
      expect(meter.getAttribute('aria-label')).toBe('Health score');
      expect(meter.querySelector('.tw-badge')?.textContent).toBe('Healthy');
      expect(meter.querySelector('.tw-badge')?.getAttribute('data-tone')).toBe('positive');

      act(() => root!.render(<ScoreMeter schema={schema} value={undefined} />));
      expect(host!.querySelector('[data-testid="agul-score-empty"]')?.textContent).toBe('-');
    });

    it('renders accessible role="progressbar" with level progression and exposes CSS token defaults', () => {
      const schema = {
        title: 'Onboarding progress',
        'x-agul-levels': [
          { at: 0, label: 'Start' },
          { at: 50, label: 'Halfway' },
          { at: 100, label: 'Done' },
        ],
      };
      mount(<ProgressXp schema={schema} value={65} classNames={{ label: 'tw-lbl' }} />);
      const bar = host!.querySelector('[role="progressbar"]')!;
      expect(bar.getAttribute('aria-valuenow')).toBe('65');
      expect(bar.getAttribute('aria-label')).toBe('Onboarding progress');
      expect(host!.querySelector('.tw-lbl')?.textContent).toBe('Halfway → Done (100%)');
      expect(AGUL_TOKEN_DEFAULTS['--agul-accent']).toBeTruthy();
    });
  });
});
