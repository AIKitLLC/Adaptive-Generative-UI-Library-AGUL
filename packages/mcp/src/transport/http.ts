import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { createAGULMcpServer } from '../server.js';
import { isAllowedHost, isAllowedOrigin, LOOPBACK_HOSTNAMES } from './host-check.js';

export interface AGULHttpOptions {
  /** Port to listen on; 0 picks a free one. Default 3333. */
  port?: number;
  /** Interface to bind. Default 127.0.0.1, so nothing outside this machine can reach it. */
  host?: string;
  /** Extra hostnames allowed in the Host / Origin headers, e.g. a tunnel's hostname. Loopback names are always allowed. */
  allowedHosts?: string[];
  /** URL path of the MCP endpoint. Default /mcp. */
  path?: string;
  /** Maximum request body size in bytes before returning HTTP 413. Default 4 MiB. */
  maxBodyBytes?: number;
  /** HTTP server `requestTimeout` in ms. Default 30_000. */
  requestTimeoutMs?: number;
  /** HTTP server `headersTimeout` in ms. Default 10_000. */
  headersTimeoutMs?: number;
}

export const DEFAULT_HTTP_PORT = 3333;
export const DEFAULT_MAX_BODY_BYTES = 4 * 1024 * 1024;
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const DEFAULT_HEADERS_TIMEOUT_MS = 10_000;

function sendJsonRpcError(res: ServerResponse, status: number, message: string): void {
  if (res.headersSent || res.writableEnded) return;
  res.writeHead(status, {
    'content-type': 'application/json',
    ...(status === 413 ? { connection: 'close' } : {}),
  });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

async function readBoundedJsonBody(
  req: IncomingMessage,
  maxBodyBytes: number,
): Promise<{ ok: true; body: unknown } | { ok: false; status: number; message: string }> {
  const clHeader = req.headers['content-length'];
  if (clHeader !== undefined) {
    const rawLen = Array.isArray(clHeader) ? clHeader[0] : clHeader;
    const contentLength = Number(rawLen);
    if (!Number.isFinite(contentLength) || contentLength < 0) {
      req.resume();
      return { ok: false, status: 400, message: 'Invalid Content-Length header' };
    }
    if (contentLength > maxBodyBytes) {
      req.resume();
      return { ok: false, status: 413, message: `Payload too large (max ${maxBodyBytes} bytes)` };
    }
  }

  return await new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const done = (result: { ok: true; body: unknown } | { ok: false; status: number; message: string }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      total += buf.byteLength;
      if (total > maxBodyBytes) {
        req.pause();
        done({ ok: false, status: 413, message: `Payload too large (max ${maxBodyBytes} bytes)` });
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (settled) return;
      if (total === 0) {
        done({ ok: true, body: undefined });
        return;
      }
      try {
        done({ ok: true, body: JSON.parse(Buffer.concat(chunks, total).toString('utf8')) });
      } catch {
        done({ ok: false, status: 400, message: 'Invalid JSON request body' });
      }
    });
    req.on('error', () => {
      done({ ok: false, status: 400, message: 'Request stream failed' });
    });
  });
}

/**
 * Serves AGUL over MCP Streamable HTTP in stateless mode: every request gets a fresh server and
 * transport, so nothing is kept between calls. Resolves once the server is listening.
 */
export async function startAGULHttpServer(options: AGULHttpOptions = {}): Promise<Server> {
  const path = options.path ?? '/mcp';
  const allowed = [...LOOPBACK_HOSTNAMES, ...(options.allowedHosts ?? [])];
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;

  const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      sendJsonRpcError(res, 400, 'Invalid request URL');
      return;
    }
    if (pathname !== path) {
      sendJsonRpcError(res, 404, 'Not found');
      return;
    }
    if (!isAllowedHost(req.headers.host, allowed)) {
      sendJsonRpcError(res, 403, 'Host not allowed');
      return;
    }
    const originHeader = Array.isArray(req.headers.origin) ? req.headers.origin[0] : req.headers.origin;
    if (!isAllowedOrigin(originHeader, allowed)) {
      sendJsonRpcError(res, 403, 'Origin not allowed');
      return;
    }

    let parsedBody: unknown;
    if (req.method === 'POST') {
      const read = await readBoundedJsonBody(req, maxBodyBytes);
      if (!read.ok) {
        sendJsonRpcError(res, read.status, read.message);
        return;
      }
      parsedBody = read.body;
    }

    const server = createAGULMcpServer();
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await (
        transport as unknown as {
          handleRequest(r: IncomingMessage, s: ServerResponse, body?: unknown): Promise<void>;
        }
      ).handleRequest(req, res, parsedBody);
    } catch (error) {
      console.error('AGUL MCP request failed:', error);
      if (!res.headersSent) sendJsonRpcError(res, 500, 'Internal server error');
    }
  });

  httpServer.requestTimeout = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  httpServer.headersTimeout = options.headersTimeoutMs ?? DEFAULT_HEADERS_TIMEOUT_MS;

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(options.port ?? DEFAULT_HTTP_PORT, options.host ?? '127.0.0.1', () => resolve());
  });
  return httpServer;
}
