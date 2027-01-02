import { test, expect, type Page } from '@playwright/test';
import { setupPetstoreMock, waitForAgulReady } from './helpers/petstore-mock.js';
import { HELPDESK_SPEC, mockHelpdesk, signInAs } from './helpers/helpdesk.js';
import { handleTarotMock } from '../apps/demo/worker/tarot-mock.js';

interface A11yViolation {
  rule:
    | 'html-has-lang'
    | 'landmark-main'
    | 'button-name'
    | 'input-label'
    | 'image-alt'
    | 'duplicate-id'
    | 'link-name'
    | 'dialog-name'
    | 'sider-trigger-a11y';
  selector: string;
  detail: string;
}

interface A11yAuditReport {
  url: string;
  checked: {
    buttons: number;
    inputs: number;
    images: number;
    links: number;
    ids: number;
  };
  violations: A11yViolation[];
}

/**
 * Zero-dependency real-Chrome DOM accessibility audit.
 * Checks WCAG 2.1 Level A essentials directly against the live rendered DOM:
 * - html-has-lang: <html lang="...">
 * - landmark-main: visible <main> or [role="main"]
 * - button-name: accessible name on every visible <button> / [role="button"]
 * - input-label: associated label / aria-label / aria-labelledby on every visible input/textarea/select
 * - image-alt: non-empty alt (or decorative role/aria-hidden) on every visible <img>
 * - duplicate-id: unique non-empty id values across the document
 * - link-name: accessible name on every visible <a href>
 */
async function runA11yAudit(page: Page): Promise<A11yAuditReport> {
  return page.evaluate(() => {
    const violations: A11yViolation[] = [];

    const describe = (el: Element): string => {
      const tag = el.tagName.toLowerCase();
      const testid = el.getAttribute('data-testid');
      if (testid) return `${tag}[data-testid="${testid}"]`;
      const id = el.getAttribute('id');
      if (id) return `${tag}#${id}`;
      const cls = (el.getAttribute('class') ?? '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .join('.');
      return cls ? `${tag}.${cls}` : tag;
    };

    const isHidden = (el: Element): boolean => {
      let cur: Element | null = el;
      while (cur) {
        if (cur.getAttribute('aria-hidden') === 'true') return true;
        if (cur.hasAttribute('hidden')) return true;
        const style = window.getComputedStyle(cur);
        if (style.display === 'none' || style.visibility === 'hidden') return true;
        cur = cur.parentElement;
      }
      const rect = el.getBoundingClientRect();
      return rect.width === 0 && rect.height === 0;
    };

    const labelledByText = (el: Element): string => {
      const ids = (el.getAttribute('aria-labelledby') ?? '').trim().split(/\s+/).filter(Boolean);
      return ids
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
        .filter(Boolean)
        .join(' ')
        .trim();
    };

    const accessibleName = (el: Element): string => {
      const ariaLabel = el.getAttribute('aria-label')?.trim();
      if (ariaLabel) return ariaLabel;
      const byIds = labelledByText(el);
      if (byIds) return byIds;
      const text = ((el as HTMLElement).innerText ?? el.textContent ?? '').trim();
      if (text) return text;
      const title = el.getAttribute('title')?.trim();
      if (title) return title;
      const imgAlt = el.querySelector('img[alt]')?.getAttribute('alt')?.trim();
      if (imgAlt) return imgAlt;
      const svgTitle = el.querySelector('svg title')?.textContent?.trim();
      if (svgTitle) return svgTitle;
      return '';
    };

    const hasInputLabel = (el: Element): boolean => {
      if (el.getAttribute('aria-label')?.trim()) return true;
      if (labelledByText(el)) return true;
      if (el.getAttribute('title')?.trim()) return true;
      const id = el.getAttribute('id');
      if (id) {
        const explicit = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (explicit && (explicit.textContent?.trim() ?? '').length > 0) return true;
      }
      const wrapping = el.closest('label');
      if (wrapping) {
        const labelText = (wrapping.textContent ?? '').trim();
        if (labelText.length > 0) return true;
        if (wrapping.getAttribute('aria-label')?.trim()) return true;
      }
      // Ant Design Select renders an inner search <input> inside a `.ant-select` wrapper that may hold aria-label
      const selectRoot = el.closest('.ant-select');
      if (selectRoot && (selectRoot.getAttribute('aria-label')?.trim() || labelledByText(selectRoot))) {
        return true;
      }
      return false;
    };

    // 1. html-has-lang
    if (!(document.documentElement.getAttribute('lang') ?? '').trim()) {
      violations.push({
        rule: 'html-has-lang',
        selector: 'html',
        detail: 'Document <html> element is missing a non-empty lang attribute',
      });
    }

    // 2. landmark-main
    const mains = Array.from(document.querySelectorAll('main, [role="main"]')).filter((el) => !isHidden(el));
    if (mains.length === 0) {
      violations.push({
        rule: 'landmark-main',
        selector: 'body',
        detail: 'Page is missing a visible <main> or [role="main"] landmark',
      });
    }

    // 3. button-name
    const buttons = Array.from(document.querySelectorAll('button, [role="button"]')).filter((el) => !isHidden(el));
    for (const btn of buttons) {
      // Skip non-interactive wrappers that wrap a real named <button> inside (e.g., AntD Upload span[role="button"])
      if (btn.tagName !== 'BUTTON' && btn.querySelector('button')) continue;
      if (!accessibleName(btn)) {
        violations.push({
          rule: 'button-name',
          selector: describe(btn),
          detail: 'Visible button has no accessible name',
        });
      }
    }

    // 4. input-label
    const inputs = Array.from(document.querySelectorAll('input, textarea, select')).filter((el) => {
      if (el.tagName === 'INPUT') {
        const type = (el.getAttribute('type') ?? 'text').toLowerCase();
        if (['hidden', 'submit', 'button', 'reset', 'image', 'file'].includes(type)) return false;
      }
      return !isHidden(el);
    });
    for (const input of inputs) {
      if (!hasInputLabel(input)) {
        const placeholder = input.getAttribute('placeholder');
        violations.push({
          rule: 'input-label',
          selector: describe(input),
          detail: placeholder
            ? `Visible form control has no label (placeholder="${placeholder}")`
            : 'Visible form control has no associated label or aria-label',
        });
      }
    }

    // 5. image-alt
    const images = Array.from(document.querySelectorAll('img')).filter((el) => {
      if (isHidden(el)) return false;
      const role = el.getAttribute('role');
      return role !== 'presentation' && role !== 'none';
    });
    for (const img of images) {
      if (!(img.getAttribute('alt') ?? '').trim()) {
        violations.push({
          rule: 'image-alt',
          selector: describe(img),
          detail: 'Visible <img> is missing a non-empty alt attribute',
        });
      }
    }

    // 6. duplicate-id
    const idElements = Array.from(document.querySelectorAll('[id]')).filter(
      (el) => (el.getAttribute('id') ?? '').trim().length > 0,
    );
    const seenIds = new Map<string, number>();
    for (const el of idElements) {
      const id = el.getAttribute('id')!.trim();
      seenIds.set(id, (seenIds.get(id) ?? 0) + 1);
    }
    for (const [id, count] of seenIds) {
      if (count > 1) {
        violations.push({
          rule: 'duplicate-id',
          selector: `#${id}`,
          detail: `Duplicate id="${id}" appears ${count} times`,
        });
      }
    }

    // 7. link-name
    const links = Array.from(document.querySelectorAll('a[href]')).filter((el) => !isHidden(el));
    for (const link of links) {
      if (!accessibleName(link)) {
        violations.push({
          rule: 'link-name',
          selector: describe(link),
          detail: 'Visible link has no accessible name',
        });
      }
    }

    // 8. dialog-name
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((el) => !isHidden(el));
    for (const dialog of dialogs) {
      if (!dialog.getAttribute('aria-label')?.trim() && !labelledByText(dialog)) {
        violations.push({
          rule: 'dialog-name',
          selector: describe(dialog),
          detail: 'Visible dialog has no aria-label or aria-labelledby',
        });
      }
    }

    // 9. sider-trigger-a11y (AntD collapsible Sider trigger must have a named button/accessible role)
    const triggers = Array.from(document.querySelectorAll('.ant-layout-sider-trigger')).filter((el) => !isHidden(el));
    for (const trigger of triggers) {
      const innerBtn = trigger.querySelector('button, [role="button"]');
      const target = innerBtn ?? trigger;
      const isInteractive =
        target.tagName === 'BUTTON' ||
        (target.getAttribute('role') === 'button' && target.hasAttribute('tabindex'));
      if (!isInteractive || !accessibleName(target)) {
        violations.push({
          rule: 'sider-trigger-a11y',
          selector: describe(trigger),
          detail: 'Collapsible sidebar trigger is not a keyboard-accessible named button',
        });
      }
    }

    return {
      url: window.location.pathname + window.location.search,
      checked: {
        buttons: buttons.length,
        inputs: inputs.length,
        images: images.length,
        links: links.length,
        ids: idElements.length,
      },
      violations,
    };
  });
}

async function mockTarotBackend(page: Page) {
  await page.route('**/mock/tarot/**', async (route) => {
    const request = route.request();
    const response = await handleTarotMock(
      new Request(request.url(), { method: request.method(), body: request.postData() ?? undefined }),
    );
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });
}

test.describe('AGUL — Real-Chrome Accessibility Audit (Issue #63)', () => {
  test('Petstore CRUD (list, detail, create form) has 0 a11y violations', async ({ page }) => {
    await setupPetstoreMock(page);
    await waitForAgulReady(page);
    await expect(page.getByTestId('agul-list-table')).toContainText('Fluffy');

    const listAudit = await runA11yAudit(page);
    console.log('[a11y] petstore-list:', JSON.stringify(listAudit));

    // Detail view
    await page.locator('[data-testid^="agul-action-view-"]').first().click();
    await expect(page.getByTestId('agul-detail-view')).toBeVisible();
    const detailAudit = await runA11yAudit(page);
    console.log('[a11y] petstore-detail:', JSON.stringify(detailAudit));

    // Back to list -> Create form
    await page.getByTestId('agul-detail-back').click();
    await expect(page.getByTestId('agul-list-view')).toBeVisible();
    await page.getByRole('button', { name: 'Create New' }).click();
    await expect(page.getByTestId('agul-form-view')).toBeVisible();
    const formAudit = await runA11yAudit(page);
    console.log('[a11y] petstore-form:', JSON.stringify(formAudit));

    expect(listAudit.violations, `Petstore list violations: ${JSON.stringify(listAudit.violations, null, 2)}`).toEqual([]);
    expect(detailAudit.violations, `Petstore detail violations: ${JSON.stringify(detailAudit.violations, null, 2)}`).toEqual([]);
    expect(formAudit.violations, `Petstore form violations: ${JSON.stringify(formAudit.violations, null, 2)}`).toEqual([]);
  });

  test('Tarot Chat (chat view + action view) has 0 a11y violations', async ({ page }) => {
    await mockTarotBackend(page);
    await page.goto('/?spec=/examples/tarot-chat.json');
    await expect(page.getByTestId('agul-sidebar')).toBeVisible();

    const sidebar = page.getByTestId('agul-sidebar');
    const chatEntry = sidebar.locator('.ant-menu-item').filter({ hasText: 'Chat with the reader' });
    if (!(await chatEntry.isVisible())) {
      await sidebar.locator('.ant-menu-submenu-title').filter({ hasText: /^Chat$/ }).click();
    }
    await chatEntry.click();
    await expect(page.getByTestId('agul-chat-view')).toBeVisible();

    const chatAudit = await runA11yAudit(page);
    console.log('[a11y] tarot-chat:', JSON.stringify(chatAudit));

    // Action view ("Draw a reading")
    const actionEntry = sidebar.locator('.ant-menu-item').filter({ hasText: 'Draw a reading' });
    if (!(await actionEntry.isVisible())) {
      await sidebar.locator('.ant-menu-submenu-title').filter({ hasText: /^Readings$/ }).click();
    }
    await actionEntry.click();
    await expect(page.getByTestId('agul-action-view')).toBeVisible();

    const actionAudit = await runA11yAudit(page);
    console.log('[a11y] tarot-action:', JSON.stringify(actionAudit));

    expect(chatAudit.violations, `Tarot chat violations: ${JSON.stringify(chatAudit.violations, null, 2)}`).toEqual([]);
    expect(actionAudit.violations, `Tarot action violations: ${JSON.stringify(actionAudit.violations, null, 2)}`).toEqual([]);
  });

  test('Helpdesk secured (sign-in modal + signed-in list) has 0 a11y violations', async ({ page }) => {
    await mockHelpdesk(page);
    await page.goto(`/?spec=${HELPDESK_SPEC}`);
    await expect(page.getByTestId('agul-signin-notice')).toBeVisible();

    const modalAudit = await runA11yAudit(page);
    console.log('[a11y] helpdesk-signin:', JSON.stringify(modalAudit));

    await signInAs(page, 'lan');
    await expect(page.getByTestId('agul-list-table')).toBeVisible();

    const signedInAudit = await runA11yAudit(page);
    console.log('[a11y] helpdesk-signed-in:', JSON.stringify(signedInAudit));

    expect(modalAudit.violations, `Helpdesk sign-in modal violations: ${JSON.stringify(modalAudit.violations, null, 2)}`).toEqual([]);
    expect(signedInAudit.violations, `Helpdesk signed-in violations: ${JSON.stringify(signedInAudit.violations, null, 2)}`).toEqual([]);
  });

  test('genui.html has 0 a11y violations across scenarios', async ({ page }) => {
    await page.goto('/genui.html');
    await expect(page.getByTestId('genui-scenarios')).toBeVisible();
    await expect(page.getByTestId('genui-agul-answer')).toBeVisible();

    const items = page.getByTestId('genui-scenarios').locator('.ant-segmented-item');
    const count = await items.count();
    const reports: Array<{ scenario: number; report: A11yAuditReport }> = [];
    for (let i = 0; i < count; i++) {
      await items.nth(i).click();
      await expect(page.getByTestId('genui-agul-answer')).toBeVisible();
      const report = await runA11yAudit(page);
      console.log(`[a11y] genui-scenario-${i}:`, JSON.stringify(report));
      reports.push({ scenario: i, report });
    }
    for (const { scenario, report } of reports) {
      expect(report.violations, `genui.html scenario #${scenario} violations: ${JSON.stringify(report.violations, null, 2)}`).toEqual([]);
    }
  });

  test('stress-10m.html has 0 a11y violations', async ({ page }) => {
    await page.goto('/stress-10m.html');
    await expect(page.getByTestId('framework-race-track')).toBeVisible();
    await expect(page.getByTestId('stress-start')).toBeVisible();

    const stressAudit = await runA11yAudit(page);
    console.log('[a11y] stress-10m:', JSON.stringify(stressAudit));
    expect(stressAudit.violations, `stress-10m.html violations: ${JSON.stringify(stressAudit.violations, null, 2)}`).toEqual([]);
  });
});
