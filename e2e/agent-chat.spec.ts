import { test, expect, type Page } from '@playwright/test';
import { handleAgentMock } from '../apps/demo/worker/agent-mock.js';

// Both sample agents in the real ChatView: a streamed answer, then a delete that waits for the user's approval.
const SPEC = '/examples/agent-chat.json';

async function mockAgents(page: Page) {
  await page.route('**/mock/agent/**', async (route) => {
    const request = route.request();
    const response = await handleAgentMock(new Request(request.url(), { method: request.method(), body: request.postData() ?? undefined }));
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
}

const sidebar = (page: Page) => page.getByTestId('agul-sidebar');

async function openAgent(page: Page, item: string) {
  await expect(sidebar(page)).toBeVisible();
  const entry = sidebar(page).locator('.ant-menu-item').filter({ hasText: item });
  if (!(await entry.isVisible())) await sidebar(page).locator('.ant-menu-submenu-title').filter({ hasText: /^Agents$/ }).click();
  await entry.click();
  await expect(page.getByTestId('agul-chat-view').locator('.ant-card-head-title')).toHaveText(item);
}

async function say(page: Page, text: string) {
  await page.getByTestId('agul-chat-input').fill(text);
  await page.getByTestId('agul-chat-send').click();
}

for (const [label, record] of [
  ['AG-UI agent', 7],
  ['AI SDK agent', 8],
] as const) {
  test.describe(`AGUL — ${label}`, () => {
    test.beforeEach(async ({ page }) => {
      await mockAgents(page);
      await page.goto(`/?spec=${SPEC}`);
      await openAgent(page, label);
    });

    test('streams an answer with no Settings to fill in', async ({ page }) => {
      await expect(page.getByTestId('agul-chat-settings')).toHaveCount(0);
      await say(page, 'Hello');
      await expect(page.getByTestId('agul-chat-message-assistant').last()).toContainText('You said: "Hello"');
      await expect(page.getByTestId('agul-chat-send')).toBeVisible();
    });

    test('shows the tool call, asks with the reason, and runs it only after Approve', async ({ page }) => {
      await say(page, `Delete record ${record}`);
      const tool = page.getByTestId('agul-chat-tool');
      await expect(tool).toHaveAttribute('data-state', 'approval-requested');
      await expect(page.getByTestId('agul-chat-tool-input')).toContainText(`"id": ${record}`);
      await expect(page.getByTestId('agul-chat-approval')).toContainText(`Delete record ${record}? This cannot be undone.`);

      await page.getByTestId('agul-chat-approve').click();
      await expect(tool).toHaveAttribute('data-state', 'output-available');
      await expect(page.getByTestId('agul-chat-tool-output')).toContainText(`Record ${record} deleted`);
      await expect(page.getByTestId('agul-chat-approval-answer')).toHaveText('You approved this');
    });

    test('Deny keeps the record', async ({ page }) => {
      await say(page, `Delete record ${record}`);
      await page.getByTestId('agul-chat-deny').click();
      await expect(page.getByTestId('agul-chat-approval-answer')).toHaveText('You denied this');
      await expect(page.getByTestId('agul-chat-tool')).toHaveAttribute('data-state', 'output-denied');
      await expect(page.getByTestId('agul-chat-tool-output')).toHaveCount(label === 'AG-UI agent' ? 1 : 0);
      await expect(page.getByTestId('agul-chat-message-assistant').last()).not.toContainText('deleted');
      await expect(page.getByTestId('agul-chat-message-assistant').last()).toContainText(`OK, record ${record} stays.`);
    });

    test('asks again when the same delete follows a denial', async ({ page }) => {
      await say(page, `Delete record ${record}`);
      await page.getByTestId('agul-chat-deny').click();
      await expect(page.getByTestId('agul-chat-send')).toBeVisible();
      await say(page, `Delete record ${record}`);
      await expect(page.getByTestId('agul-chat-tool')).toHaveCount(2);
      await expect(page.getByTestId('agul-chat-tool').last()).toHaveAttribute('data-state', 'approval-requested');
    });
  });
}
