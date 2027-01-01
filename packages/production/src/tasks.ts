import { begin, end, h, refill } from './dom.js';
import { statusName, STATUSES, words } from './text.js';
import type { Lang, TaskItem, TaskStatus } from './types.js';

export interface TaskListOptions {
  readonly lang?: Lang;
  /** Names of the kinds of work, for people. */
  readonly kinds?: Readonly<Record<string, string>>;
  readonly onCancel: (taskId: string) => void;
  /** `resendUnknown` is true only after the user agreed to a second charge. */
  readonly onRetry: (taskId: string, resendUnknown: boolean) => void;
  readonly onOpen: (taskId: string) => void;
  readonly onReview: (taskId: string) => void;
}

export interface TaskList {
  setTasks(tasks: readonly TaskItem[]): void;
  destroy(): void;
}

const TONE: Partial<Record<TaskStatus, string>> = { failed: 'bad', unknown: 'warn', awaiting_confirmation: 'warn', completed: 'good' };

/** A list of long-running work with a filter. It shows what it is given and reports what the user asked for. */
export function createTaskList(host: HTMLElement, options: TaskListOptions): TaskList {
  const doc = begin(host);
  const lang = options.lang ?? 'en';
  const w = words(lang);
  let tasks: readonly TaskItem[] = [];
  let shown: TaskStatus | '' = '';
  let asking = '';
  /** Retries asked for since the last list, so a double click asks once. */
  const retried = new Set<string>();
  const rows = new Map<string, { sign: string; el: HTMLLIElement }>();

  const filter = h(doc, 'select', { 'aria-label': w.filter, onchange: () => { shown = filter.value as TaskStatus | ''; draw(); } });
  filter.append(h(doc, 'option', { value: '' }, w.all), ...STATUSES.map((s) => h(doc, 'option', { value: s }, statusName(s, lang))));
  const list = h(doc, 'ul', { class: 'agul-prod-list', 'aria-label': w.tasks });
  const empty = h(doc, 'p', { class: 'agul-prod-note', role: 'status' });
  host.replaceChildren(h(doc, 'div', { class: 'agul-prod-bar' }, h(doc, 'h2', {}, w.tasks), filter), empty, list);

  const button = (t: TaskItem, name: string, label: string, run: () => void, main = false) =>
    h(doc, 'button', { type: 'button', 'data-key': `${t.taskId} ${name}`, 'data-main': main, 'aria-label': `${label}: ${t.title}`, onclick: run }, label);

  function retry(id: string, resendUnknown: boolean): void {
    if (retried.has(id)) return;
    retried.add(id);
    options.onRetry(id, resendUnknown);
  }

  function actions(t: TaskItem): HTMLElement[] {
    switch (t.status) {
      case 'queued': case 'running': return [button(t, 'cancel', w.cancel, () => options.onCancel(t.taskId))];
      case 'awaiting_confirmation': return [button(t, 'review', w.review, () => options.onReview(t.taskId), true), button(t, 'cancel', w.cancel, () => options.onCancel(t.taskId))];
      case 'completed': return t.outputPath === null || t.outputPath === undefined ? [] : [button(t, 'open', w.open, () => options.onOpen(t.taskId), true)];
      case 'failed': case 'cancelled': return [button(t, 'retry', w.retry, () => retry(t.taskId, false))];
      case 'unknown': return asking === t.taskId ? question(t) : [button(t, 'ask', w.resend, () => ask(t.taskId))];
    }
  }

  function question(t: TaskItem): HTMLElement[] {
    return [
      h(doc, 'p', { 'data-tone': 'warn', role: 'alert' }, w.resendAsk),
      button(t, 'ask', w.no, () => ask('')),
      button(t, 'yes', w.yes, () => { asking = ''; retry(t.taskId, true); draw(); }),
    ];
  }

  function ask(id: string): void { asking = id; draw(); }

  function fillRow(el: HTMLLIElement, t: TaskItem): void {
    const running = t.status === 'running';
    const kind = options.kinds?.[t.kind] ?? t.kind;
    const count = t.totalSteps > 0 ? ` · ${t.doneSteps}/${t.totalSteps} ${w.steps}` : '';
    const at = new Date(t.updatedAt);
    const time = Number.isNaN(at.getTime()) ? w.notKnown : new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' }).format(at);
    refill(el,
      h(doc, 'div', { class: 'agul-prod-bar' }, h(doc, 'span', { class: 'agul-prod-tag', 'data-tone': TONE[t.status] }, statusName(t.status, lang)), h(doc, 'h3', {}, t.title)),
      h(doc, 'p', { class: 'agul-prod-note' }, `${kind}${count} · ${time}${running && t.currentStep ? ` · ${w.now}: ${t.currentStep}` : ''}`),
      ...(running && t.totalSteps > 0 ? [h(doc, 'progress', { max: t.totalSteps, value: t.doneSteps, 'aria-label': t.title })] : []),
      ...(t.error ? [h(doc, 'p', { 'data-tone': 'bad', class: 'agul-prod-note' }, t.error)] : []),
      h(doc, 'div', { class: 'agul-prod-bar' }, ...actions(t)));
  }

  function draw(): void {
    const visible = tasks.filter((t) => shown === '' || t.status === shown);
    const keep = new Set(visible.map((t) => t.taskId));
    for (const [id, row] of rows) if (!keep.has(id)) { row.el.remove(); rows.delete(id); }
    const held = doc.activeElement;
    visible.forEach((t, i) => {
      const row = rows.get(t.taskId) ?? { sign: '', el: h(doc, 'li', { class: 'agul-prod-row', 'data-id': t.taskId }) };
      const sign = `${JSON.stringify(t)}${asking === t.taskId}`;
      if (row.sign !== sign) { fillRow(row.el, t); row.sign = sign; }
      rows.set(t.taskId, row);
      if (list.children[i] !== row.el) list.insertBefore(row.el, list.children[i] ?? null);
    });
    // A row that moved lost the keyboard on the way.
    if (held instanceof HTMLElement && held !== doc.activeElement && list.contains(held)) held.focus({ preventScroll: true });
    empty.textContent = visible.length > 0 ? '' : tasks.length > 0 ? w.noneHere : w.none;
  }

  draw();
  return {
    setTasks(next) { tasks = next; retried.clear(); draw(); },
    destroy() { rows.clear(); end(host); },
  };
}
