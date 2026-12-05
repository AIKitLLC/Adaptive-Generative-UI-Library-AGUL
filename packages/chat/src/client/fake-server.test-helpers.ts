// Test helpers only (imported by *.test.ts): a fake fetch that records requests and answers from a script.
export interface Recorded {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
  headers: Headers;
}

export type Reply = Response | ((signal: AbortSignal) => Response);

export function fakeFetch(replies: Reply[]) {
  const requests: Recorded[] = [];
  const fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    requests.push({ url: href, init, body: JSON.parse(typeof init.body === 'string' ? init.body : '{}'), headers: new Headers(init.headers) });
    const reply = replies.shift();
    if (!reply) throw new TypeError('fetch failed');
    return typeof reply === 'function' ? reply(init.signal!) : reply;
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}

export const sse = (events: unknown[], headers: Record<string, string> = {}) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream', ...headers },
  });

/** A stream that sends `first`, then stays open until the request is aborted. */
export function openStream(first: unknown[]): (signal: AbortSignal) => Response {
  return (signal) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const event of first) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
          signal.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    );
}

export const ids = () => {
  let n = 0;
  return () => `id${(n += 1)}`;
};
