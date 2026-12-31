import { begin, end, h, refill } from './dom.js';
import { buildFields } from './form.js';
import { duration, fill, money, severityName, words } from './text.js';
import type { Field, FieldValue, Lang, Quote, ReviewIssue, Severity, Values } from './types.js';

export interface ReviewOptions {
  readonly lang?: Lang;
  readonly title: string;
  /** What the user can still change. Every change needs a new quote. */
  readonly fields?: readonly Field[];
  readonly onChange?: (values: Values) => void;
  /** More settings of the app itself, such as a cast. Shown under the fields. */
  readonly extra?: Element;
  /** The way out the user picked, for those `canApply` says yes to. The others are shown as advice. */
  readonly canApply?: (optionId: string) => boolean;
  readonly onOption?: (optionId: string) => void;
  /** The user accepts exactly the quote with this fingerprint. */
  readonly onConfirm: (fingerprint: string, values: Values) => void;
  readonly onClose: () => void;
}

export interface Review {
  /** null while a new quote is on its way: nothing can be confirmed then. */
  setQuote(quote: Quote | null): void;
  setError(message: string): void;
  setField(key: string, value: FieldValue): void;
  destroy(): void;
}

const TONE: Record<Severity, string> = { error: 'bad', warning: 'warn', unknown: 'warn', ok: 'good' };

/** What a run will do, take and cost, with every problem found, before the user says yes. */
export function createReview(host: HTMLElement, options: ReviewOptions): Review {
  const doc = begin(host);
  const lang = options.lang ?? 'en';
  const w = words(lang);
  const fields = buildFields(doc, options.fields ?? [], (values) => { setQuote(null); options.onChange?.(values); });
  const body = h(doc, 'div', { 'aria-live': 'polite' });
  const foot = h(doc, 'div', { class: 'agul-prod-bar' });
  host.replaceChildren(h(doc, 'section', { 'aria-label': options.title }, h(doc, 'h2', {}, options.title), fields.el, options.extra, body, foot));

  const vi = lang === 'vi';
  const known = (q: Quote) => {
    const cost = q.pricePerCall === null || q.pricePerCall === undefined ? null : q.pricePerCall * q.calls;
    const time = q.seconds === null || q.seconds === undefined ? `${w.notKnown} (${w.neverMeasured})` : `${duration(q.seconds, lang)} (${fill(w.measured, { n: q.measuredRuns })})`;
    return { cost, time };
  };

  function price(q: Quote, cost: number | null): string {
    if (!q.paid) return w.free;
    if (cost === null) return w.notKnown;
    const from = q.priceDate || q.priceSource ? ` · ${fill(w.priceFrom, { d: q.priceDate || w.notKnown, s: q.priceSource || w.notKnown })}` : '';
    return `${money(cost, q.currency, lang)} (${money(q.pricePerCall ?? 0, q.currency, lang)} ${w.perCall})${from}`;
  }

  function issue(i: ReviewIssue): HTMLLIElement {
    const outs = i.options.map((o) => {
      const label = vi ? o.labelVi : o.labelEn;
      return h(doc, 'li', {}, options.canApply?.(o.id) ? h(doc, 'button', { type: 'button', 'data-key': `option ${o.id}`, onclick: () => options.onOption?.(o.id) }, label) : `• ${label}`);
    });
    return h(doc, 'li', { class: 'agul-prod-row', 'data-code': i.code, 'data-severity': i.severity },
      h(doc, 'p', {}, h(doc, 'strong', { 'data-tone': TONE[i.severity] }, `${severityName(i.severity, lang)}: `), vi ? i.messageVi : i.messageEn),
      outs.length > 0 && h(doc, 'ul', {}, ...outs));
  }

  function setQuote(q: Quote | null): void {
    const close = h(doc, 'button', { type: 'button', 'data-key': 'close', onclick: () => options.onClose() }, w.close);
    if (!q) {
      refill(body, h(doc, 'p', { class: 'agul-prod-note', role: 'status' }, w.checking));
      refill(foot, h(doc, 'button', { type: 'button', 'data-key': 'run', disabled: true }, w.run), close);
      return;
    }
    const { cost, time } = known(q);
    const stopped = q.issues.some((i) => i.severity === 'error');
    const facts: [string, string][] = [[w.engine, q.engineLabel], [w.calls, String(q.calls)], [w.time, time], [w.cost, price(q, cost)]];
    const order: Severity[] = ['error', 'warning', 'unknown', 'ok'];
    const found = [...q.issues].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
    refill(body,
      h(doc, 'dl', { class: 'agul-prod-facts' }, ...facts.flatMap(([k, v]) => [h(doc, 'dt', {}, k), h(doc, 'dd', {}, v)])),
      ...(q.calls > q.cap ? [h(doc, 'p', { 'data-tone': 'warn' }, fill(w.overCap, { n: q.cap }))] : []),
      h(doc, 'ul', { class: 'agul-prod-list' }, ...found.map(issue)),
      ...(stopped ? [h(doc, 'p', { 'data-tone': 'bad' }, w.blocked)] : []));
    const warned = q.issues.some((i) => i.severity === 'warning') || q.calls > q.cap;
    const label = q.paid ? `${w.runPaid}: ${cost === null ? w.notKnown : money(cost, q.currency, lang)}` : warned ? w.runAnyway : w.run;
    refill(foot, h(doc, 'button', { type: 'button', 'data-key': 'run', 'data-main': true, disabled: stopped, onclick: () => { if (fields.check()) options.onConfirm(q.fingerprint, fields.values()); } }, label), close);
  }

  setQuote(null);
  return {
    setQuote,
    setError(message) { setQuote(null); refill(body, h(doc, 'p', { 'data-tone': 'bad', role: 'alert' }, message)); },
    setField: (key, value) => fields.set(key, value),
    destroy: () => end(host),
  };
}
