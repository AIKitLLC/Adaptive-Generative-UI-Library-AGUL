import { begin, end, h, refill } from './dom.js';
import { buildFields } from './form.js';
import { duration, fill, money, severityName, words } from './text.js';
import type { Field, FieldValue, Lang, Quote, ReviewIssue, Severity, Values } from './types.js';

export interface ReviewOptions {
  readonly lang?: Lang;
  readonly title: string;
  /** What the user can still change. Every change needs a new quote. */
  readonly fields?: readonly Field[];
  /**
   * Return the new quote, or a promise of it, and a late answer for older values is left out. A promise
   * that fails is shown as an error. Return nothing to call `setQuote` yourself.
   */
  readonly onChange?: (values: Values) => void | Quote | null | Promise<Quote | null | void>;
  /** More settings of the app itself, such as a cast. Shown under the fields. */
  readonly extra?: Element;
  /** The way out the user picked, for those `canApply` says yes to. The others are shown as advice. */
  readonly canApply?: (optionId: string) => boolean;
  readonly onOption?: (optionId: string) => void;
  /** The user accepts exactly the quote with this fingerprint. Called once per quote. */
  readonly onConfirm: (fingerprint: string, values: Values) => void;
  readonly onClose: () => void;
}

export interface Review {
  /**
   * A quote for the values as they are now, or a promise of one: it is left out when the values have changed by the
   * time it comes. null while a quote is on its way elsewhere. Nothing can be confirmed until there is one.
   */
  setQuote(quote: Quote | null | Promise<Quote | null>): void;
  setError(message: string): void;
  setField(key: string, value: FieldValue): void;
  destroy(): void;
}

const TONE: Record<Severity, string> = { error: 'bad', warning: 'warn', unknown: 'warn', ok: 'good' };

function valuesEqual(a: Values, b: Values): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const k = keysA[i]!;
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}

/** What a run will do, take and cost, with every problem found, before the user says yes. */
export function createReview(host: HTMLElement, options: ReviewOptions): Review {
  const doc = begin(host);
  const lang = options.lang ?? 'en';
  const w = words(lang);
  const fields = buildFields(doc, options.fields ?? [], changed);
  /** The values the next quote is for. */
  let asked: Values = fields.values();
  let quote: Quote | null = null;
  /** What the screen shows: the quote, or null while there is none for these values. */
  let drawn: Quote | null | undefined;
  let sent = false;
  let turn = 0;
  const body = h(doc, 'div', { 'aria-live': 'polite' });
  const run = h(doc, 'button', { type: 'button', 'data-key': 'run', 'data-main': true, onclick: confirm });
  const close = h(doc, 'button', { type: 'button', 'data-key': 'close', onclick: () => options.onClose() }, w.close);
  const foot = h(doc, 'div', { class: 'agul-prod-bar' }, run, close);
  fields.el.addEventListener('input', typed);
  host.replaceChildren(h(doc, 'section', { 'aria-label': options.title }, h(doc, 'h2', {}, options.title), fields.el, options.extra, body, foot));

  let ariaDisabledSet = false;
  /** The button works only for the quote on the screen, the values it was made for, and once. */
  function ready(): void {
    const off = !quote || quote.issues.some((i) => i.severity === 'error') || !valuesEqual(fields.values(), asked);
    if (run.disabled !== off) {
      const held = off && doc.activeElement === run;
      run.disabled = off;
      if (held) close.focus();
    }
    if (sent !== ariaDisabledSet) {
      ariaDisabledSet = sent;
      if (sent) run.setAttribute('aria-disabled', 'true'); else run.removeAttribute('aria-disabled');
    }
  }

  /** The estimate leaves as soon as the values differ, not on the way out of the field: that would move what is clicked next. */
  function typed(): void {
    const q = valuesEqual(fields.values(), asked) ? quote : null;
    // An error stays: nothing is being checked until the change is made.
    if (q !== (drawn ?? null)) draw(q);
    ready();
  }

  /** Takes a promised quote, unless something newer was asked for meanwhile. */
  function expect(answer: Promise<Quote | null | void>): void {
    const mine = turn;
    answer.then((q) => { if (q !== undefined && mine === turn) show(q); }, (e: unknown) => {
      if (mine === turn) api.setError(e instanceof Error ? e.message : String(e));
    });
  }

  function changed(values: Values): void {
    show(null);
    asked = values;
    const answer = options.onChange?.(values);
    if (answer !== undefined) expect(Promise.resolve(answer));
  }

  function confirm(): void {
    if (!quote || sent || !fields.check()) return;
    const values = fields.values();
    if (!valuesEqual(values, asked)) { changed(values); return; }
    sent = true;
    ready();
    options.onConfirm(quote.fingerprint, values);
  }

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

  function show(q: Quote | null): void {
    turn++;
    const wasNull = quote === null && drawn === null;
    quote = q;
    sent = false;
    if (q === null && wasNull) {
      ready();
      return;
    }
    const inside = body.contains(doc.activeElement);
    draw(q);
    // The option that was pressed is gone with the old quote.
    if (inside && !body.contains(doc.activeElement)) close.focus();
    ready();
  }

  function draw(q: Quote | null): void {
    if (q === null && drawn === null) return;
    drawn = q;
    if (!q) {
      refill(body, h(doc, 'p', { class: 'agul-prod-note', role: 'status' }, w.checking));
      run.textContent = w.run;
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
    run.textContent = q.paid ? `${w.runPaid}: ${cost === null ? w.notKnown : money(cost, q.currency, lang)}` : warned ? w.runAnyway : w.run;
  }

  const api: Review = {
    setQuote(q) {
      if (!(q instanceof Promise)) { show(q); return; }
      show(null);
      expect(q);
    },
    setError(message) { show(null); drawn = undefined; refill(body, h(doc, 'p', { 'data-tone': 'bad', role: 'alert' }, message)); },
    setField: (key, value) => fields.set(key, value),
    destroy() {
      turn++;
      quote = null;
      drawn = undefined;
      fields.el.removeEventListener('input', typed);
      body.replaceChildren();
      fields.el.replaceChildren();
      end(host);
    },
  };
  show(null);
  return api;
}
