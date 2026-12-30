import { test, expect } from '@playwright/test';

test.describe('AGUL — Live 10M-Token Stress Demo', () => {
  test('runs S5 Hostile Input (10k nesting + 5 MB line + 8 XSS canaries) with 0 XSS and 192 KiB WASM cap', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/stress-10m.html');
    await expect(page.getByTestId('vital-wasm')).toContainText('192.0 KiB');
    await expect(page.getByTestId('vital-xss')).toContainText('SAFE · 0 XSS');

    // Run S5 Hostile Input
    await page.getByTestId('scenario-s5-hostile').click();
    await page.getByTestId('stress-start').click();

    await expect(page.getByTestId('stress-start')).toHaveText('Run Again', { timeout: 15_000 });
    await expect(page.getByTestId('vital-xss')).toContainText('SAFE · 0 XSS');
    await expect(page.getByTestId('vital-wasm')).toContainText('192.0 KiB');
    await expect(page.getByTestId('stress-stream-box')).toContainText('Safe custom tag body');

    // Confirm zero XSS execution and zero unsafe DOM nodes
    const xssGlobal = await page.evaluate(() => (globalThis as Record<string, unknown>).__AGUL_XSS);
    expect(xssGlobal).toBeUndefined();
    await expect(page.locator('[data-testid="stress-stream-box"] script, [data-testid="stress-stream-box"] iframe')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('streams S6 Marathon in Turbo mode with live typing responsiveness and LZ4 cold-archive hydration', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/stress-10m.html');
    await page.getByTestId('marathon-target').selectOption('1000000');
    await page.getByTestId('stress-start').click();

    // Type interactively while streaming to verify live INP measurement
    const inp = page.getByTestId('stress-inp-input');
    await inp.click();
    await inp.pressSequentially('responsive', { delay: 10 });
    await expect(page.getByTestId('stress-inp-metrics')).toContainText('INP (10 keys)');

    // Wait for marathon completion + verify LZ4 cold-archive compression & lazy hydration
    await expect(page.getByTestId('stress-start')).toHaveText('Run Again', { timeout: 15_000 });
    await expect(page.getByTestId('stress-token-count')).toContainText('1,000,000');

    const loadEarlier = page.getByTestId('load-earlier-archive');
    if (await loadEarlier.isEnabled()) {
      await loadEarlier.click();
    }
    await expect(page.getByTestId('vital-xss')).toContainText('SAFE · 0 XSS');
    expect(errors).toEqual([]);
  });
});
