import { describe, it, expect } from 'vite-plus/test';
import type { GeneratedUIConfig } from '../generate-ui.js';
import { toToolResult } from './to-tool-result.js';

function minimalConfig(): GeneratedUIConfig {
  return {
    baseUrl: 'https://api.example.test',
    api: { title: 'Example', version: '1.0.0', baseUrl: 'https://api.example.test', basePath: '', tags: [] },
    routeCount: 0,
    menu: [],
    resources: [],
    pages: [],
    decisions: {},
    routes: [],
    embed: { react: '', install: '' },
  };
}

describe('toToolResult', () => {
  it('returns one text block containing the same JSON as structuredContent', () => {
    const result = toToolResult(minimalConfig());

    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe('text');
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  });

  it('drops undefined fields from both text and structuredContent', () => {
    const input = minimalConfig();
    input.previewUrl = undefined;
    input.decisionInput = undefined;

    const result = toToolResult(input);

    expect(result.structuredContent).not.toHaveProperty('previewUrl');
    expect(result.structuredContent).not.toHaveProperty('decisionInput');
    expect(result.content[0].text).not.toContain('previewUrl');
    expect(result.content[0].text).not.toContain('decisionInput');
  });

  it('returns structuredContent as a copy of the input', () => {
    const input = minimalConfig();
    const result = toToolResult(input);

    result.structuredContent.baseUrl = 'https://changed.example.test';

    expect(input.baseUrl).toBe('https://api.example.test');
  });

  it('pretty-prints the text JSON with two-space indentation', () => {
    const result = toToolResult(minimalConfig());

    expect(result.content[0].text).toContain('\n');
    expect(result.content[0].text).toContain('\n  "baseUrl":');
  });
});
