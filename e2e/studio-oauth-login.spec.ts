import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_HTML_PATH = path.resolve(__dirname, '../site/studio/index.html');
const STUDIO_HTML = fs.readFileSync(STUDIO_HTML_PATH, 'utf8');

let server: http.Server;
let studioUrl = '';

test.beforeAll(async () => {
  server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(STUDIO_HTML);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind studio test server');
  studioUrl = `http://127.0.0.1:${addr.port}/`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.describe('AGUL Studio HTML5 Client — OAuth & Auth E2E Gate', () => {
  test('retries 503 on /oauth/cloud/start, restarts cleanly with a fresh verify link, and cancels polling', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    let startCalls = 0;
    let pollCalls = 0;

    await page.route('https://studio-api.ai-kit.net/**', async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/oauth/cloud/start') {
        startCalls += 1;
        if (startCalls === 1) {
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: JSON.stringify({ error: 'temporarily_unavailable' }),
          });
        }
        const suffix = String(startCalls).padStart(64, 'a');
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            client_id: `cli-${startCalls}`,
            device_code: `dev-${startCalls}`,
            verification_uri: `https://studio-api.ai-kit.net/oauth/verify/${suffix}`,
            expires_in: 300,
            interval: 2,
          }),
        });
      }
      if (u.pathname === '/oauth/cloud/poll') {
        pollCalls += 1;
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({ error: 'authorization_pending' }),
        });
      }
      return route.abort();
    });

    await page.goto(studioUrl, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Sign in with Studio' }).click();

    const openLink = page.getByRole('link', { name: 'Open Approval Link' });
    await expect(openLink).toBeVisible({ timeout: 10_000 });
    const firstHref = await openLink.getAttribute('href');
    expect(startCalls).toBe(2);

    await page.getByRole('button', { name: 'Restart' }).click();
    await expect
      .poll(async () => openLink.getAttribute('href'), { timeout: 5_000 })
      .not.toBe(firstHref);
    expect(startCalls).toBe(3);

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(openLink).toHaveCount(0);
    const pollsAtCancel = pollCalls;
    await page.waitForTimeout(2_300);
    expect(pollCalls).toBe(pollsAtCancel);
    expect(pageErrors).toEqual([]);
  });

  test('recovers from transient 503/429 poll errors, connects, and auto-refreshes expired vault token via /oauth/token', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    let pollCalls = 0;
    let refreshCalls = 0;
    let expireInitialToken = false;

    await page.route('https://studio-api.ai-kit.net/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.pathname === '/oauth/cloud/start') {
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            client_id: 'cli-refresh-1',
            device_code: 'dev-refresh-1',
            verification_uri: `https://studio-api.ai-kit.net/oauth/verify/${'b'.repeat(64)}`,
            expires_in: 300,
            interval: 2,
          }),
        });
      }
      if (u.pathname === '/oauth/cloud/poll') {
        pollCalls += 1;
        if (pollCalls === 1) {
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: JSON.stringify({ error: 'temporarily_unavailable' }),
          });
        }
        if (pollCalls === 2) {
          return route.fulfill({
            status: 429,
            contentType: 'application/json',
            headers: {
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Expose-Headers': 'Retry-After',
              'Retry-After': '1',
            },
            body: JSON.stringify({ error: 'Too many attempts' }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            access_token: 'tok-initial-1234567890',
            refresh_token: 'ref-initial-9876543210',
            expires_in: 3600,
          }),
        });
      }
      if (u.pathname === '/oauth/token') {
        refreshCalls += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            access_token: 'tok-refreshed-1234567890',
            refresh_token: 'ref-rotated-9876543210',
            expires_in: 3600,
          }),
        });
      }
      if (u.pathname === '/mcp/v2') {
        const auth = req.headers()['authorization'] ?? '';
        if (expireInitialToken && auth.includes('tok-initial-1234567890')) {
          return route.fulfill({
            status: 401,
            contentType: 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: JSON.stringify({ error: 'invalid_token' }),
          });
        }
        const body = JSON.parse(req.postData() ?? '{}') as { id?: number; method?: string };
        if (body.method === 'initialize') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: { protocolVersion: '2025-03-26', serverInfo: { name: 'mock-mcp' } },
            }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    organizations: [{ publicId: 'org-e2e', name: 'E2E Verified Org' }],
                    items: [],
                    projects: [],
                  }),
                },
              ],
            },
          }),
        });
      }
      return route.abort();
    });

    await page.goto(studioUrl, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Sign in with Studio' }).click();
    await expect(page.locator('body')).toContainText('E2E Verified Org', { timeout: 20_000 });
    expect(pollCalls).toBe(3);

    // Reload with the initial access token expired -> must transparently refresh via /oauth/token
    expireInitialToken = true;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText('E2E Verified Org', { timeout: 10_000 });
    expect(refreshCalls).toBeGreaterThanOrEqual(1);
    expect(pageErrors).toEqual([]);
  });

  test('surfaces post-approval MCP activation errors visibly instead of swallowing them', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('https://studio-api.ai-kit.net/**', async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/oauth/cloud/start') {
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            client_id: 'cli-err-1',
            device_code: 'dev-err-1',
            verification_uri: `https://studio-api.ai-kit.net/oauth/verify/${'c'.repeat(64)}`,
            expires_in: 300,
            interval: 2,
          }),
        });
      }
      if (u.pathname === '/oauth/cloud/poll') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({ access_token: 'tok-activation-fail-123456' }),
        });
      }
      if (u.pathname === '/mcp/v2') {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({ error: 'internal_error' }),
        });
      }
      return route.abort();
    });

    await page.goto(studioUrl, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Sign in with Studio' }).click();
    await expect(page.locator('body')).toContainText('HTTP 500', { timeout: 10_000 });
    expect(pageErrors).toEqual([]);
  });

  test('verifies Access Key login via MCP initialize (not tools/list)', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    const rpcMethods: string[] = [];

    await page.route('https://studio-api.ai-kit.net/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.pathname === '/mcp/v2') {
        const body = JSON.parse(req.postData() ?? '{}') as { id?: number; method?: string };
        if (body.method) rpcMethods.push(body.method);
        if (body.method === 'initialize') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: { protocolVersion: '2025-03-26', serverInfo: { name: 'mock-mcp' } },
            }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    organizations: [{ publicId: 'org-key', name: 'Access Key Org' }],
                    items: [],
                    projects: [],
                  }),
                },
              ],
            },
          }),
        });
      }
      return route.abort();
    });

    await page.goto(studioUrl, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Accounts / Key' }).click();
    await page.getByRole('button', { name: 'Use Access Key / Token' }).click();
    await page.locator('#auth-access-key-input').fill('sk-test-access-key-1234567890');
    await page.getByRole('button', { name: 'Connect This Window' }).click();

    await expect(page.locator('body')).toContainText('Access Key Org', { timeout: 10_000 });
    expect(rpcMethods).toContain('initialize');
    expect(rpcMethods).not.toContain('tools/list');
    expect(pageErrors).toEqual([]);
  });
});
