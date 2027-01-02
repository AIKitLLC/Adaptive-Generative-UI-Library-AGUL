// @vitest-environment happy-dom
import { beforeEach, expect, test } from 'vite-plus/test';
import { createCast, createForm, createReview, createTaskList, type CastRow, type Quote, type ReviewIssue, type TaskItem, type TaskStatus, type Values } from './index.js';

let host: HTMLElement;
let log: unknown[][];
const note = (name: string) => (...args: unknown[]) => void log.push([name, ...args]);
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(text));
const task = (taskId: string, status: TaskStatus, extra: Partial<TaskItem> = {}): TaskItem =>
  ({ taskId, kind: 'batch', title: `Task ${taskId}`, status, doneSteps: 1, totalSteps: 4, updatedAt: '2026-12-31T00:00:00Z', ...extra });
const issue = (severity: ReviewIssue['severity'], code: string, options: ReviewIssue['options'] = []): ReviewIssue =>
  ({ severity, code, subject: '', messageVi: `vi ${code}`, messageEn: `en ${code}`, options });
const quote = (extra: Partial<Quote> = {}): Quote =>
  ({ engineLabel: 'Painter', calls: 2, paid: false, measuredRuns: 0, cap: 8, issues: [], fingerprint: 'f1', ...extra });

beforeEach(() => {
  document.body.replaceChildren();
  host = document.createElement('div');
  document.body.append(host);
  log = [];
});

const tasks = () => createTaskList(host, { kinds: { batch: 'Batch' }, onCancel: note('cancel'), onRetry: note('retry'), onOpen: note('open'), onReview: note('review') });

test('each status offers what can be done with it', () => {
  const list = tasks();
  const offered = (status: TaskStatus, extra: Partial<TaskItem> = {}) => { list.setTasks([task('a', status, extra)]); return [...host.querySelectorAll('li button')].map((b) => b.textContent); };
  expect(offered('running')).toEqual(['Cancel']);
  expect(host.querySelector('progress')?.getAttribute('value')).toBe('1');
  expect(offered('awaiting_confirmation')).toEqual(['Review and confirm', 'Cancel']);
  expect(offered('failed', { error: '<b>boom</b>' })).toEqual(['Retry']);
  expect(host.textContent).toContain('<b>boom</b>');
  expect(host.querySelector('b')).toBeNull();
  expect(offered('completed')).toEqual([]);
  expect(offered('completed', { outputPath: '/x.png' })).toEqual(['Open result']);
  button('Open')?.click();
  expect(log).toEqual([['open', 'a']]);
});

test('a lost paid answer is sent again only after a second yes', () => {
  tasks().setTasks([task('a', 'unknown')]);
  button('Send again, although')?.click();
  expect(log).toEqual([]);
  button('No')?.click();
  button('Send again, although')?.click();
  button('Send again')?.click();
  expect(log).toEqual([['retry', 'a', true]]);
});

test('filters, keeps the order it is given, and keeps unchanged rows and the focus', () => {
  const list = tasks();
  const [a, b] = [task('a', 'running'), task('b', 'failed')];
  list.setTasks([a, b]);
  const row = host.querySelector('[data-id=b]');
  host.querySelector<HTMLElement>('[data-id=a] button')?.focus();
  list.setTasks([task('c', 'queued'), task('a', 'running', { doneSteps: 2 }), b]);
  expect([...host.querySelectorAll('li')].map((e) => e.dataset['id'])).toEqual(['c', 'a', 'b']);
  expect(host.querySelector('[data-id=b]')).toBe(row);
  expect(document.activeElement?.getAttribute('data-key')).toBe('a cancel');
  const filter = host.querySelector('select')!;
  filter.value = 'failed';
  filter.dispatchEvent(new Event('change'));
  expect([...host.querySelectorAll('li')].map((e) => e.dataset['id'])).toEqual(['b']);
  filter.value = 'completed';
  filter.dispatchEvent(new Event('change'));
  expect(host.textContent).toContain('No tasks with this status.');
});

const review = (extra = {}) => createReview(host, { title: 'Draw', onConfirm: note('confirm'), onClose: note('close'), ...extra });

test('unknown figures are said to be unknown, never zero', () => {
  const r = review();
  expect(button('Run')?.disabled).toBe(true);
  r.setQuote(quote({ paid: true }));
  expect(host.querySelector('dl')?.textContent).toBe('EnginePainterCalls2Estimated timeNot known (never measured)Estimated costNot known');
  r.setQuote(quote({ paid: true, pricePerCall: 0.04, currency: 'USD', priceDate: '2026-12-01', priceSource: 'price page', seconds: 75, measuredRuns: 3 }));
  expect(host.textContent).toContain('1 min 15 s (measured over 3 runs)');
  expect(host.textContent).toContain('0.08 USD (0.04 USD per call) · price of 2026-12-01, source: price page');
  button('Agree to pay and run: 0.08 USD')?.click();
  expect(log).toEqual([['confirm', 'f1', {}]]);
});

test('errors block, warnings are named on the button, worst first', () => {
  const r = review({ canApply: (id: string) => id === 'engine:x', onOption: note('option') });
  r.setQuote(quote({ issues: [issue('unknown', 'u'), issue('warning', 'w', [{ id: 'split', labelVi: 'Tách', labelEn: 'Split' }, { id: 'engine:x', labelVi: 'Đổi', labelEn: 'Switch' }])] }));
  expect([...host.querySelectorAll('[data-severity]')].map((e) => e.getAttribute('data-severity'))).toEqual(['warning', 'unknown']);
  expect(button('Run anyway')?.disabled).toBe(false);
  expect(button('Split')).toBeUndefined();
  button('Switch')?.click();
  expect(log).toEqual([['option', 'engine:x']]);
  r.setQuote(quote({ issues: [issue('error', 'e')] }));
  expect(button('Run')?.disabled).toBe(true);
  r.setQuote(quote({ calls: 9 }));
  expect(host.textContent).toContain('More than the 8 calls');
  r.setError('offline');
  expect(host.querySelector('[role=alert]')?.textContent).toBe('offline');
  expect(button('Run')?.disabled).toBe(true);
});

test('a change takes the old quote away until a new one comes', () => {
  const r = review({ fields: [{ key: 'variants', label: 'Variants', type: 'number', value: 1, min: 1, max: 16, required: true }], onChange: note('change') });
  r.setQuote(quote());
  r.setField('variants', 3);
  expect(log).toEqual([['change', { variants: 3 }]]);
  expect(button('Run')?.disabled).toBe(true);
  r.setQuote(quote({ fingerprint: 'f2' }));
  host.querySelector('input')!.value = '99';
  button('Run')?.click();
  expect(log.length).toBe(1);
  host.querySelector('input')!.value = '4';
  button('Run')?.click();
  expect(log[1]).toEqual(['change', { variants: 4 }]);
  r.setQuote(quote({ fingerprint: 'f3' }));
  button('Run')?.click();
  button('Run')?.click();
  expect(log.slice(2)).toEqual([['confirm', 'f3', { variants: 4 }]]);
  r.setQuote(quote({ fingerprint: 'f4' }));
  button('Run')?.click();
  expect(log[3]).toEqual(['confirm', 'f4', { variants: 4 }]);
});

test('a late quote for older values is left out, and typing alone stops the run', async () => {
  const answers: ((q: Quote) => void)[] = [];
  const r = review({ fields: [{ key: 'n', label: 'N', type: 'number', value: 1 }], onChange: () => new Promise<Quote>((done) => answers.push(done)) });
  r.setQuote(quote());
  const input = host.querySelector('input')!;
  const set = (value: string, type: string) => { input.value = value; input.dispatchEvent(new Event(type, { bubbles: true })); };
  const close = button('Close');
  set('9', 'input');
  expect(button('Run')?.disabled).toBe(true);
  set('1', 'input');
  expect(button('Run')?.disabled).toBe(false);
  set('9', 'change');
  set('2', 'change');
  answers[1]!(quote({ fingerprint: 'for2' }));
  await Promise.resolve();
  answers[0]!(quote({ fingerprint: 'for9' }));
  await Promise.resolve();
  button('Run')?.click();
  expect(log).toEqual([['confirm', 'for2', { n: 2 }]]);
  expect(button('Close')).toBe(close);
});

test('a failed quote is shown', async () => {
  const r = review({ fields: [{ key: 'n', label: 'N', type: 'number', value: 1 }], onChange: () => Promise.reject(new Error('offline')) });
  r.setField('n', 2);
  await new Promise((done) => setTimeout(done, 0));
  expect(host.querySelector('[role=alert]')?.textContent).toBe('offline');
});

test('retry asks once for the same task, and a bad date or a new order breaks nothing', () => {
  const list = tasks();
  list.setTasks([task('a', 'failed', { updatedAt: '' }), task('b', 'running')]);
  expect(host.querySelectorAll('li').length).toBe(2);
  button('Retry')?.click();
  button('Retry')?.click();
  expect(log).toEqual([['retry', 'a', false]]);
  const cancel = host.querySelector<HTMLElement>('[data-id=b] button')!;
  cancel.focus();
  list.setTasks([task('b', 'running'), task('a', 'failed', { updatedAt: '' })]);
  expect(document.activeElement).toBe(cancel);
  button('Retry')?.click();
  expect(log.length).toBe(1);
});

test('a form is sent once, and keeps the secret when saving fails', async () => {
  const got: Values[] = [];
  let works = false;
  createForm(host, { title: 'Service', fields: [{ key: 'key', label: 'Key', type: 'secret', required: true }], onSubmit: async (v) => { got.push(v); if (!works) throw new Error('disk full'); } });
  const form = host.querySelector('form')!;
  const submit = async () => { form.dispatchEvent(new Event('submit', { cancelable: true })); form.dispatchEvent(new Event('submit', { cancelable: true })); await new Promise((r) => setTimeout(r, 0)); };
  const key = host.querySelector('input')!;
  key.value = 's3cret';
  await submit();
  expect(host.textContent).toContain('disk full');
  expect(key.value).toBe('s3cret');
  works = true;
  await submit();
  await submit();
  expect(got).toEqual([{ key: 's3cret' }, { key: 's3cret' }]);
  expect(key.value).toBe('');
});

test('a form checks, keeps an empty number empty, and forgets a secret once it is handed over', async () => {
  const got: Values[] = [];
  createForm(host, { title: 'Service', onSubmit: (v) => got.push(v), fields: [
    { key: 'url', label: 'Address', type: 'text', required: true }, { key: 'price', label: 'Price', type: 'number', min: 0 },
    { key: 'key', label: 'Key', type: 'secret' }, { key: 'on', label: 'On', type: 'checkbox', value: true },
    { key: 'kind', label: 'Kind', type: 'select', value: 'b', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }, { key: 'more', label: 'More', type: 'multiline', value: 'x\ny' }] });
  const submit = () => host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  submit();
  expect(got).toEqual([]);
  expect(host.querySelector('[name=url]')?.getAttribute('aria-invalid')).toBe('true');
  host.querySelector<HTMLInputElement>('[name=url]')!.value = 'https://a.test';
  const key = host.querySelector<HTMLInputElement>('[name=key]')!;
  expect(key.type).toBe('password');
  key.value = 's3cret';
  submit();
  expect(got).toEqual([{ url: 'https://a.test', price: '', key: 's3cret', on: true, kind: 'b', more: 'x\ny' }]);
  await Promise.resolve();
  expect(key.value).toBe('');
});

test('the cast says who speaks with which voice', () => {
  let rows: readonly CastRow[] = [];
  const cast = createCast(host, { lang: 'vi', voices: [{ id: 'l', name: 'Linh', language: 'vi-VN' }, { id: 's', name: 'Sam', language: 'en-US' }], onChange: (r) => { rows = r; }, onListen: note('listen') });
  cast.setRows([{ speaker: 'An', voiceId: 'gone', rate: 1, language: 'vi-VN' }, { speaker: 'Bo', voiceId: 'l', rate: 1, language: 'vi-VN' }]);
  const [first] = host.querySelectorAll('select');
  expect(first!.value).toBe('');
  first!.value = 's';
  first!.dispatchEvent(new Event('change'));
  const rate = host.querySelector('input')!;
  rate.value = '9';
  rate.dispatchEvent(new Event('change'));
  expect(rows[0]).toEqual({ speaker: 'An', voiceId: 's', rate: 2, language: 'en-US' });
  button('Nghe thử')?.click();
  expect(log).toEqual([['listen', rows[0]]]);
  cast.destroy();
  expect(host.childElementCount).toBe(0);
});

test('settings of the app itself stay in place while the estimate changes', () => {
  const extra = document.createElement('div');
  const input = document.createElement('input');
  extra.append(input);
  const review = createReview(host, { title: 'Film', extra, onConfirm: note('confirm'), onClose: note('close') });
  input.focus();
  review.setQuote(quote());
  review.setQuote(null);
  expect(extra.isConnected).toBe(true);
  expect(document.activeElement).toBe(input);
});

test('a slow first quote never replaces the one for what was chosen since, in either order', async () => {
  for (const firstLast of [true, false]) {
    log = [];
    const answers: ((q: Quote) => void)[] = [];
    const ask = () => new Promise<Quote>((done) => answers.push(done));
    const r = review({ fields: [{ key: 'n', label: 'N', type: 'number', value: 1 }], onChange: ask });
    r.setQuote(ask());
    r.setField('n', 9);
    const order = [() => answers[1]!(quote({ fingerprint: 'for9' })), () => answers[0]!(quote({ fingerprint: 'for1' }))];
    for (const answer of firstLast ? order : order.reverse()) { answer(); await Promise.resolve(); }
    button('Run')?.click();
    expect(log).toEqual([['confirm', 'for9', { n: 9 }]]);
  }
});

test('an option that leads to a new quote keeps the keyboard, and an error stays while typing', () => {
  const r = review({ fields: [{ key: 'n', label: 'N', type: 'number', value: 1 }], canApply: () => true, onOption: () => r.setQuote(null) });
  r.setQuote(quote({ issues: [issue('warning', 'w', [{ id: 'x', labelVi: 'Đổi', labelEn: 'Switch' }])] }));
  button('Switch')?.focus();
  button('Switch')?.click();
  expect(document.activeElement).toBe(button('Close'));
  r.setError('offline');
  const input = host.querySelector('input')!;
  for (const value of ['12', '1']) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }
  expect(host.querySelector('[role=alert]')?.textContent).toBe('offline');
});

test('retry is asked for once until the task changes or the request fails', async () => {
  const answers: { ok: () => void; bad: (e: Error) => void }[] = [];
  const list = createTaskList(host, { onCancel: note('cancel'), onRetry: (id) => { log.push(['retry', id]); return new Promise<void>((ok, bad) => answers.push({ ok, bad })); }, onOpen: note('open'), onReview: note('review') });
  list.setTasks([task('a', 'failed')]);
  button('Retry')?.focus();
  button('Retry')?.click();
  list.setTasks([task('a', 'failed')]);
  button('Retry')?.click();
  expect(log).toEqual([['retry', 'a']]);
  expect(button('Retry')?.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button('Retry'));
  answers[0]!.bad(new Error('offline'));
  await new Promise((done) => setTimeout(done));
  button('Retry')?.click();
  // It worked, but the list does not show it yet.
  answers[1]!.ok();
  await new Promise((done) => setTimeout(done));
  button('Retry')?.click();
  expect(log.length).toBe(2);
  list.setTasks([task('a', 'failed', { updatedAt: '2026-12-31T01:00:00Z' })]);
  button('Retry')?.click();
  expect(log.length).toBe(3);
});

test('a row that changes and moves keeps the keyboard', () => {
  const list = tasks();
  list.setTasks([task('a', 'running'), task('b', 'running')]);
  host.querySelector<HTMLElement>('[data-id=b] button')?.focus();
  list.setTasks([task('b', 'running', { updatedAt: '2026-12-31T02:00:00Z' }), task('a', 'running')]);
  expect(document.activeElement?.getAttribute('data-key')).toBe('b cancel');
});

test('a secret typed again while the first is saved stays', async () => {
  let saved: () => void = () => {};
  createForm(host, { title: 'S', fields: [{ key: 'key', label: 'Key', type: 'secret' }], onSubmit: () => new Promise<void>((done) => { saved = done; }) });
  const input = host.querySelector('input')!;
  input.value = 'old';
  host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  input.value = 'new';
  saved();
  await new Promise((done) => setTimeout(done));
  expect(input.value).toBe('new');
});

test('createTaskList O(N) sibling-cursor reorder & destroy() idempotence plus review/form/cast cleanup (#183)', () => {
  // 1. TaskList: reverse, interleave, remove, re-insert while preserving existing row nodes, then double destroy()
  const list = tasks();
  const initial = [task('t1', 'running'), task('t2', 'queued'), task('t3', 'failed'), task('t4', 'completed')];
  list.setTasks(initial);
  const row1 = host.querySelector('[data-id=t1]');
  const row3 = host.querySelector('[data-id=t3]');

  // Reverse order
  list.setTasks([initial[3]!, initial[2]!, initial[1]!, initial[0]!]);
  expect([...host.querySelectorAll('li')].map((el) => el.dataset['id'])).toEqual(['t4', 't3', 't2', 't1']);
  expect(host.querySelector('[data-id=t1]')).toBe(row1);
  expect(host.querySelector('[data-id=t3]')).toBe(row3);

  // Interleave new row + remove middle rows
  list.setTasks([task('t0', 'queued'), initial[2]!, task('t5', 'running'), initial[0]!]);
  expect([...host.querySelectorAll('li')].map((el) => el.dataset['id'])).toEqual(['t0', 't3', 't5', 't1']);
  expect(host.querySelector('[data-id=t1]')).toBe(row1);
  expect(host.querySelector('[data-id=t3]')).toBe(row3);

  // Idempotent destroy cleans up DOM completely
  list.destroy();
  expect(host.childElementCount).toBe(0);
  expect(() => list.destroy()).not.toThrow();

  // 2. createReview destroy cleanup & idempotence
  const r = review({ fields: [{ key: 'n', label: 'N', type: 'number', value: 1 }], onChange: note('change') });
  r.setQuote(quote());
  expect(host.childElementCount).toBeGreaterThan(0);
  r.destroy();
  expect(host.childElementCount).toBe(0);
  expect(() => r.destroy()).not.toThrow();

  // 3. createForm destroy cleanup & idempotence
  const f = createForm(host, {
    title: 'Config',
    fields: [{ key: 'name', label: 'Name', type: 'text', value: 'demo' }],
    onSubmit: note('submit'),
  });
  expect(host.childElementCount).toBeGreaterThan(0);
  f.destroy();
  expect(host.childElementCount).toBe(0);
  expect(() => f.destroy()).not.toThrow();

  // 4. createCast destroy cleanup & idempotence
  const c = createCast(host, {
    voices: [{ id: 'v1', name: 'Voice 1', language: 'en-US' }],
    onChange: note('cast'),
  });
  c.setRows([{ speaker: 'Narrator', voiceId: 'v1', rate: 1, language: 'en-US' }]);
  expect(host.childElementCount).toBeGreaterThan(0);
  c.destroy();
  expect(host.childElementCount).toBe(0);
  expect(() => c.destroy()).not.toThrow();
});
