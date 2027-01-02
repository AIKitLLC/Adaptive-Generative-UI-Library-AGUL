import { describe, expect, it } from 'vite-plus/test';
import { createChatClient } from './client.js';
import { isMultiStreamActive } from './frame-scheduler.js';
import { fakeFetch, ids, openStream, sse } from './fake-server.test-helpers.js';

const url = 'https://agent.test/chat';

function installManualRaf() {
  const origRaf = globalThis.requestAnimationFrame;
  const origCancel = globalThis.cancelAnimationFrame;
  const scheduled = new Map<number, FrameRequestCallback>();
  let nextId = 1;

  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextId++;
    scheduled.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id: number) => {
    scheduled.delete(id);
  };

  return {
    drainAll() {
      let guard = 0;
      while (scheduled.size > 0 && guard < 100) {
        const entries = [...scheduled.entries()];
        scheduled.clear();
        for (const [, cb] of entries) cb(0);
        guard += 1;
      }
    },
    restore() {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    },
  };
}

describe('multi-stream active counter balance & run-finish compaction (#184)', () => {
  it('balances trackActiveStream back to idle on HTTP errors, network failures, aborts, and reset()', async () => {
    expect(isMultiStreamActive()).toBe(false);

    // 1. Concurrent streams where one succeeds, one returns HTTP 500, one throws network error, one is stopped, one is reset
    const okClient = createChatClient({ url, fetch: fakeFetch([sse([{ delta: 'ok' }])]).fetch, createId: ids() });
    const httpErrClient = createChatClient({
      url,
      fetch: fakeFetch([Response.json({ error: { message: 'boom' } }, { status: 500 })]).fetch,
      createId: ids(),
    });
    const netErrClient = createChatClient({ url, fetch: fakeFetch([]).fetch, createId: ids() });
    const stopClient = createChatClient({ url, fetch: fakeFetch([openStream([{ delta: 'half' }])]).fetch, createId: ids() });
    const resetClient = createChatClient({ url, fetch: fakeFetch([openStream([{ delta: 'gone' }])]).fetch, createId: ids() });

    const pOk = okClient.send('a');
    const pHttp = httpErrClient.send('b');
    const pNet = netErrClient.send('c');
    const pStop = stopClient.send('d');
    const pReset = resetClient.send('e');

    await new Promise((r) => setTimeout(r, 10));
    expect(isMultiStreamActive()).toBe(true);

    stopClient.stop();
    resetClient.reset();

    await Promise.all([pOk, pHttp, pNet, pStop, pReset]);

    expect(okClient.getState().status).toBe('ready');
    expect(httpErrClient.getState().status).toBe('error');
    expect(netErrClient.getState().status).toBe('error');
    expect(stopClient.getState().status).toBe('ready');
    expect(resetClient.getState().messages).toEqual([]);
    // Critical invariant: every active stream decremented cleanly in try/finally
    expect(isMultiStreamActive()).toBe(false);
  });

  it('compacts history on batched run-finish under multi-stream frame coalescing', async () => {
    const raf = installManualRaf();
    try {
      const serverA = fakeFetch([
        sse([{ delta: 'reply-1' }]),
        sse([{ delta: 'reply-2' }]),
        sse([{ delta: 'reply-3' }]),
      ]);
      const serverB = fakeFetch([openStream([{ delta: 'holding-stream' }])]);

      const clientA = createChatClient({
        url,
        fetch: serverA.fetch,
        createId: ids(),
        coalesceFrames: true,
        compactHistory: { maxMessages: 4, maxTotalChars: 4096 },
      });
      const clientB = createChatClient({
        url,
        fetch: serverB.fetch,
        createId: ids(),
        coalesceFrames: true,
      });

      // Keep clientB open so clientA runs under isMultiStreamActive() === true
      const holdB = clientB.send('hold');
      await new Promise((r) => setTimeout(r, 5));

      await clientA.send('turn 1');
      raf.drainAll();
      await clientA.send('turn 2');
      raf.drainAll();
      await clientA.send('turn 3');
      raf.drainAll();

      expect(clientA.getState().status).toBe('ready');
      expect(clientA.getState().messages.length).toBeLessThanOrEqual(4);

      clientB.stop();
      await holdB;
      raf.drainAll();
      expect(isMultiStreamActive()).toBe(false);
    } finally {
      raf.restore();
    }
  });
});
