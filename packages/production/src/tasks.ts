import { begin, end, h, refill } from './dom.js';
import { statusName, STATUSES, words } from './text.js';
import type { Lang, TaskItem, TaskStatus } from './types.js';

export interface TaskListOptions {
  readonly lang?: Lang;
  /** Names of the kinds of work, for people. */
  readonly kinds?: Readonly<Record<string, string>>;
  readonly onCancel: (taskId: string) => void;
  /**
   * `resendUnknown` is true only after the user agreed to a second charge. Called once until the task changes. Return
   * a promise to offer it again when the request itself fails.
   */
  readonly onRetry: (taskId: string, resendUnknown: boolean) => unknown;
  readonly onOpen: (taskId: string) => void;
  readonly onReview: (taskId: string) => void;
}

export interface TaskList {
  setTasks(tasks: readonly TaskItem[]): void;
  destroy(): void;
}

const TONE: Partial<Record<TaskStatus, string>> = { failed: 'bad', unknown: 'warn', awaiting_confirmation: 'warn', completed: 'good' };

const DATE_FORMATTERS = new Map<Lang, Intl.DateTimeFormat>();
function formatTaskTime(lang: Lang, iso: string, fallback: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return fallback;
  let fmt = DATE_FORMATTERS.get(lang);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' });
    DATE_FORMATTERS.set(lang, fmt);
  }
  return fmt.format(at);
}

/** Lightweight zero-JSON task fingerprint for O(1) row diffing and retry invalidation. */
function taskSignature(t: TaskItem): string {
  return `${t.taskId}\0${t.status}\0${t.title}\0${t.kind}\0${t.doneSteps}\0${t.totalSteps}\0${t.updatedAt}\0${t.currentStep ?? ''}\0${t.error ?? ''}\0${t.outputPath ?? ''}`;
}

/** A list of long-running work with a filter. It shows what it is given and reports what the user asked for. */
export function createTaskList(host: HTMLElement, options: TaskListOptions): TaskList {
  const doc = begin(host);
  const lang = options.lang ?? 'en';
  const w = words(lang);
  let tasks: readonly TaskItem[] = [];
  let shown: TaskStatus | '' = '';
  let asking = '';
  /** Retries asked for, with the task as it was then, so a second click asks for nothing. */
  const retried = new Map<string, string>();
  const rows = new Map<string, { sign: string; el: HTMLLIElement }>();

  const filter = h(doc, 'select', { 'aria-label': w.filter, onchange: () => { shown = filter.value as TaskStatus | ''; draw(); } });
  filter.append(h(doc, 'option', { value: '' }, w.all), ...STATUSES.map((s) => h(doc, 'option', { value: s }, statusName(s, lang))));
  const list = h(doc, 'ul', { class: 'agul-prod-list', 'aria-label': w.tasks });
  const empty = h(doc, 'p', { class: 'agul-prod-note', role: 'status' });
  host.replaceChildren(h(doc, 'div', { class: 'agul-prod-bar' }, h(doc, 'h2', {}, w.tasks), filter), empty, list);

  const button = (t: TaskItem, name: string, label: string, run: () => void, main = false) =>
    h(doc, 'button', { type: 'button', 'data-key': `${t.taskId} ${name}`, 'data-main': main, 'aria-label': `${label}: ${t.title}`, onclick: run }, label);

  function retry(t: TaskItem, resendUnknown: boolean): void {
    const id = t.taskId;
    if (retried.has(id)) return;
    const mine = taskSignature(t);
    retried.set(id, mine);
    const failed = (): void => { if (retried.get(id) === mine) { retried.delete(id); draw(); } };
    const answer = options.onRetry(id, resendUnknown);
    if (answer instanceof Promise) answer.catch(failed);
    draw();
  }

  function lock(b: HTMLButtonElement, t: TaskItem): HTMLButtonElement {
    if (retried.has(t.taskId)) b.setAttribute('aria-disabled', 'true');
    return b;
  }

  function actions(t: TaskItem): HTMLElement[] {
    switch (t.status) {
      case 'queued': case 'running': return [button(t, 'cancel', w.cancel, () => options.onCancel(t.taskId))];
      case 'awaiting_confirmation': return [button(t, 'review', w.review, () => options.onReview(t.taskId), true), button(t, 'cancel', w.cancel, () => options.onCancel(t.taskId))];
      case 'completed': return t.outputPath === null || t.outputPath === undefined ? [] : [button(t, 'open', w.open, () => options.onOpen(t.taskId), true)];
      case 'failed': case 'cancelled': return [lock(button(t, 'retry', w.retry, () => retry(t, false)), t)];
      case 'unknown': return asking === t.taskId ? question(t) : [lock(button(t, 'ask', w.resend, () => { if (!retried.has(t.taskId)) ask(t.taskId); }), t)];
    }
  }

  function question(t: TaskItem): HTMLElement[] {
    return [
      h(doc, 'p', { 'data-tone': 'warn', role: 'alert' }, w.resendAsk),
      button(t, 'ask', w.no, () => ask('')),
      button(t, 'yes', w.yes, () => { asking = ''; retry(t, true); }),
    ];
  }

  function ask(id: string): void { asking = id; draw(); }

  function fillRow(el: HTMLLIElement, t: TaskItem, isNew: boolean): void {
    const running = t.status === 'running';
    const kind = options.kinds?.[t.kind] ?? t.kind;
    const count = t.totalSteps > 0 ? ` · ${t.doneSteps}/${t.totalSteps} ${w.steps}` : '';
    const time = formatTaskTime(lang, t.updatedAt, w.notKnown);
    const children: Node[] = [
      h(doc, 'div', { class: 'agul-prod-bar' }, h(doc, 'span', { class: 'agul-prod-tag', 'data-tone': TONE[t.status] }, statusName(t.status, lang)), h(doc, 'h3', {}, t.title)),
      h(doc, 'p', { class: 'agul-prod-note' }, `${kind}${count} · ${time}${running && t.currentStep ? ` · ${w.now}: ${t.currentStep}` : ''}`),
      ...(running && t.totalSteps > 0 ? [h(doc, 'progress', { max: t.totalSteps, value: t.doneSteps, 'aria-label': t.title })] : []),
      ...(t.error ? [h(doc, 'p', { 'data-tone': 'bad', class: 'agul-prod-note' }, t.error)] : []),
      h(doc, 'div', { class: 'agul-prod-bar' }, ...actions(t)),
    ];
    if (isNew) el.replaceChildren(...children);
    else refill(el, ...children);
  }

  function draw(): void {
    const visible = shown === '' ? tasks : tasks.filter((t) => t.status === shown);
    if (rows.size > 0) {
      const keep = new Set<string>();
      for (let i = 0; i < visible.length; i += 1) keep.add(visible[i]!.taskId);
      for (const [id, row] of rows) if (!keep.has(id)) { row.el.remove(); rows.delete(id); }
    }
    let held = doc.activeElement;
    // O(N) sibling-pointer reconciliation (avoids O(N^2) live `list.children[i]` scans on large lists)
    let cursor: Element | null = list.firstElementChild;
    const retriedNonEmpty = retried.size > 0;
    for (let i = 0; i < visible.length; i += 1) {
      const t = visible[i]!;
      let row = rows.get(t.taskId);
      const isNew = row === undefined;
      if (isNew) {
        row = { sign: '', el: h(doc, 'li', { class: 'agul-prod-row', 'data-id': t.taskId }) };
        rows.set(t.taskId, row);
      }
      const sign = `${taskSignature(t)}\0${asking === t.taskId ? '1' : '0'}${retriedNonEmpty && retried.has(t.taskId) ? '1' : '0'}`;
      if (row!.sign !== sign) {
        const inside = !isNew && held !== null && row!.el.contains(held);
        fillRow(row!.el, t, isNew);
        row!.sign = sign;
        // The button that had the keyboard was made anew.
        if (inside && row!.el.contains(doc.activeElement)) held = doc.activeElement;
      }
      if (cursor === row!.el) {
        cursor = cursor.nextElementSibling;
      } else {
        list.insertBefore(row!.el, cursor);
      }
    }
    // A row that moved lost the keyboard on the way.
    if (held instanceof HTMLElement && held !== doc.activeElement && list.contains(held)) held.focus({ preventScroll: true });
    empty.textContent = visible.length > 0 ? '' : tasks.length > 0 ? w.noneHere : w.none;
  }

  draw();
  return {
    setTasks(next) {
      tasks = next;
      if (retried.size > 0) {
        const now = new Map<string, string>();
        for (const t of next) {
          if (retried.has(t.taskId)) now.set(t.taskId, taskSignature(t));
        }
        for (const [id, was] of retried) if (now.get(id) !== was) retried.delete(id);
      }
      draw();
    },
    destroy() {
      for (const row of rows.values()) row.el.remove();
      list.replaceChildren();
      tasks = [];
      retried.clear();
      rows.clear();
      end(host);
    },
  };
}
