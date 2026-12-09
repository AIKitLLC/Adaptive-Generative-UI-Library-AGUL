import { describe, it, expect } from 'vite-plus/test';
import { oncePerFlight, reportOnce, respondWithValues } from './respond.js';
import { readAgulCopilotToolCall } from './tool-call.js';

describe('respond', () => {
  it('sends the submitted values once, as the values object', async () => {
    const calls: unknown[] = [];
    let release: () => void = () => undefined;
    const respond = (result: unknown) => {
      calls.push(result);
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    };
    const send = oncePerFlight((values: Record<string, unknown>) => respondWithValues(respond, values));
    const first = send({ date: '2026-12-10' });
    const second = send({ date: '2026-12-10' });
    release();
    expect(await Promise.all([first, second])).toEqual([true, false]);
    expect(calls).toEqual([{ date: '2026-12-10' }]);
  });

  it('never answers twice, even after the first answer finished', async () => {
    const calls: unknown[] = [];
    const send = oncePerFlight((values: Record<string, unknown>) => respondWithValues(async (r) => void calls.push(r), values));
    expect(await send({ a: 1 })).toBe(true);
    expect(await send({ a: 2 })).toBe(false);
    expect(calls).toEqual([{ a: 1 }]);
  });

  it('lets the user retry after a failed answer', async () => {
    let fail = true;
    const send = oncePerFlight(async () => {
      if (fail) throw new Error('offline');
    });
    await expect(send()).rejects.toThrow('offline');
    fail = false;
    expect(await send()).toBe(true);
  });

  it('fails clearly when the call no longer waits', async () => {
    await expect(respondWithValues(undefined, { a: 1 })).rejects.toThrow('no longer waiting');
  });

  it('reports a form that cannot be drawn once per call, as an error result', () => {
    const calls: unknown[] = [];
    const respond = async (result: unknown) => {
      calls.push(result);
    };
    for (const args of [null, 'text', [], { schema: { type: 'string' } }]) {
      const view = readAgulCopilotToolCall({ name: 'agul_form', toolCallId: 'bad-1', status: 'executing', args, respond });
      expect(view.kind).toBe('error');
      if (view.kind === 'error' && view.report) reportOnce(view.report.toolCallId, view.message, respond);
    }
    expect(calls).toHaveLength(1);
    expect(String(calls[0])).toMatch(/^Error: The model sent a form AGUL cannot draw/);
  });

  it('does not throw when respond throws, and tries again on a later render', () => {
    let tries = 0;
    const respond = () => {
      tries += 1;
      throw new Error('gone');
    };
    expect(reportOnce('bad-2', 'x', respond)).toBe(false);
    expect(reportOnce('bad-2', 'x', respond)).toBe(false);
    expect(tries).toBe(2);
    expect(reportOnce('bad-3', 'x', undefined)).toBe(false);
  });
});
