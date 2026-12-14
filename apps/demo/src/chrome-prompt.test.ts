import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { OperationSummary } from '@aikitstudio/agul-react';
import { chromePromptStatus, createChromePromptDecisionProvider } from './chrome-prompt.js';

const operations: OperationSummary[] = [
  {
    operationId: 'askAssistant',
    method: 'post',
    path: '/assistant/ask',
    tags: [],
    queryParams: [],
    pathParams: [],
    current: { kind: 'action' },
  },
];

const context = { title: 'Demo API', version: '1.0.0' };

function installLanguageModel(promptImpl: (input: string, options?: unknown) => Promise<string>) {
  const create = vi.fn(async () => ({
    prompt: vi.fn(promptImpl),
    destroy: vi.fn(),
  }));
  vi.stubGlobal('LanguageModel', { availability: async () => 'available', create });
  return create;
}

afterEach(() => {
  vi.unstubAllGlobals();
  if (typeof localStorage !== 'undefined') localStorage.clear();
});

describe('chrome prompt status', () => {
  it('is unavailable when the browser has no Prompt API', async () => {
    await expect(chromePromptStatus()).resolves.toBe('unavailable');
  });

  it('maps early availability words onto the current ones', async () => {
    vi.stubGlobal('LanguageModel', { availability: async () => 'readily', create: vi.fn() });
    await expect(chromePromptStatus()).resolves.toBe('available');
  });
});

describe('chrome prompt decision provider', () => {
  it('parses the model answer into decisions', async () => {
    installLanguageModel(async () =>
      [
        '```json',
        '{"decisions":[{"operationId":"askAssistant","kind":"chat","label":"Ask",'
          + '"group":"","messageField":"message","historyField":"","sessionField":"","replyPath":""}]}',
        '```',
      ].join('\n'),
    );
    const provider = createChromePromptDecisionProvider();
    const decisions = await provider.decide(operations, context);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ operationId: 'askAssistant', kind: 'chat' });
    expect(decisions[0]?.chat?.messageField).toBe('message');
  });

  it('retries without a response constraint when the build rejects it', async () => {
    const create = installLanguageModel(async (_input, options) => {
      if ((options as { responseConstraint?: unknown } | undefined)?.responseConstraint) {
        throw new Error('responseConstraint not supported');
      }
      return '{"decisions":[]}';
    });
    const provider = createChromePromptDecisionProvider();
    await expect(provider.decide(operations, context)).resolves.toEqual([]);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
