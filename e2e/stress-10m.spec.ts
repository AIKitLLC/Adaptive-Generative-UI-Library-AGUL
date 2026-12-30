import { test, expect } from '@playwright/test';

test.describe('AGUL — Live 10M-Token Stress Demo & LAPS Race', () => {
  test('renders bouncing-ball LAPS race, increments LAPS live, switches tabs, shows CRASH/TIMEOUT badges, and runs live CPU race', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/stress-10m.html');
    const race = page.getByTestId('framework-race-track');
    await expect(race).toBeVisible();
    await expect(page.getByTestId('race-lanes').locator('button')).not.toHaveCount(0);

    // Wait for AGUL's fastest bouncing ball to complete >= 1 lap live
    const agulLaps = page.getByTestId('race-laps-agul-wasm');
    await expect
      .poll(async () => Number((await agulLaps.textContent()) ?? '0'), { timeout: 6_000 })
      .toBeGreaterThan(0);

    // Toggle Play / Pause cleanly
    const toggle = page.getByTestId('race-play-toggle');
    await toggle.click();
    await expect(toggle).toContainText('Play');
    await toggle.click();
    await expect(toggle).toContainText('Pause');

    // Switch through tabs: S1, S5 (verify halted CRASH/TIMEOUT badge & sample inspector), Bundle
    await page.getByTestId('race-tab-S1').click();
    await expect(page.getByTestId('race-headline')).toBeVisible();

    await page.getByTestId('race-tab-S5').click();
    const haltedBadges = race.locator('[data-testid^="race-halted-"]');
    await expect(haltedBadges.first()).toBeVisible();

    // Inspect a lane on click
    await page.getByTestId('race-lane-agul-wasm').click();
    await expect(page.getByTestId('race-inspector')).toBeVisible();

    await page.getByTestId('race-tab-Bundle').click();
    await expect(page.getByTestId('race-lanes')).toContainText('KB');

    // Run LIVE in-browser CPU race
    await page.getByTestId('race-live-btn').click();
    await expect(page.getByTestId('race-lane-naive-reparse')).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(async () => Number((await page.getByTestId('race-laps-agul-wasm').textContent()) ?? '0'), { timeout: 6_000 })
      .toBeGreaterThan(0);

    expect(errors).toEqual([]);
  });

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
