/**
 * Chrome Prompt API (Gemini Nano) as an AGUL decision provider.
 *
 * Chrome ships an on-device language model behind the Prompt API
 * (https://developer.chrome.com/docs/ai/prompt-api). AGUL's decision layer
 * already accepts any LLM through `createLlmDecisionProvider`, so the only
 * missing piece is a `complete` callback that runs the request on the
 * browser's own model: no server, no API key, nothing leaves the machine.
 * Where the API or the model is unavailable the provider is never offered
 * and the demo keeps the built-in rules.
 */

import { createLlmDecisionProvider, withDecisionCache } from '@aikitstudio/agul-react';
import type { LlmCompletionRequest, UiDecisionProvider } from '@aikitstudio/agul-react';

/** The slice of the Prompt API this file uses (not yet in TypeScript's DOM lib). */
interface PromptSession {
  prompt(input: string, options?: { responseConstraint?: unknown; signal?: AbortSignal }): Promise<string>;
  destroy(): void;
}

interface LanguageModelFactory {
  availability(options?: { languages?: string[] }): Promise<string>;
  create(options?: {
    systemPrompt?: string;
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    signal?: AbortSignal;
  }): Promise<PromptSession>;
}

function languageModel(): LanguageModelFactory | undefined {
  const factory = (globalThis as { LanguageModel?: LanguageModelFactory }).LanguageModel;
  return typeof factory?.create === 'function' && typeof factory?.availability === 'function'
    ? factory
    : undefined;
}

export type ChromePromptStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable';

/** Whether Chrome's built-in model can decide layouts (downloading it first if needed). */
export async function chromePromptStatus(): Promise<ChromePromptStatus> {
  const factory = languageModel();
  if (!factory) return 'unavailable';
  try {
    const status = await factory.availability();
    // Early builds answered 'readily' / 'after-download'; map them onto the current words.
    if (status === 'available' || status === 'readily') return 'available';
    if (status === 'downloadable' || status === 'after-download') return 'downloadable';
    if (status === 'downloading') return 'downloading';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

async function completeWithChromePrompt(request: LlmCompletionRequest): Promise<string> {
  const factory = languageModel();
  if (!factory) throw new Error('Chrome Prompt API is not available in this browser');

  let session: PromptSession;
  try {
    session = await factory.create({
      initialPrompts: [{ role: 'system', content: request.system }],
      signal: request.signal,
    });
  } catch {
    // Early builds took a flat `systemPrompt` option instead of initialPrompts.
    session = await factory.create({ systemPrompt: request.system, signal: request.signal });
  }

  try {
    try {
      return await session.prompt(request.prompt, {
        responseConstraint: request.schema,
        signal: request.signal,
      });
    } catch {
      // Builds without structured output: the decision parser already
      // tolerates fenced / prose-wrapped JSON, so ask again unconstrained.
      return await session.prompt(request.prompt, { signal: request.signal });
    }
  } finally {
    session.destroy();
  }
}

/** A decision provider backed by Chrome's on-device Gemini Nano, cached in localStorage. */
export function createChromePromptDecisionProvider(): UiDecisionProvider {
  const provider = createLlmDecisionProvider({
    id: 'chrome prompt api (gemini nano)',
    complete: completeWithChromePrompt,
  });
  return withDecisionCache(provider, {
    get: (key) => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value),
  });
}
