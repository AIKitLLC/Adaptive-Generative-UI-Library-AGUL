import { begin, end, h } from './dom.js';
import { words } from './text.js';
import type { Field, FieldValue, Lang, Values } from './types.js';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function control(doc: Document, f: Field): Control {
  const shared = { name: f.key, 'data-key': f.key, required: f.required };
  if (f.type === 'select') {
    const el = h(doc, 'select', shared, ...(f.options ?? []).map((o) => h(doc, 'option', { value: o.value }, o.label)));
    if (f.value !== undefined) el.value = String(f.value);
    return el;
  }
  if (f.type === 'multiline') {
    const el = h(doc, 'textarea', shared);
    el.value = String(f.value ?? '');
    return el;
  }
  const type = f.type === 'secret' ? 'password' : f.type;
  const el = h(doc, 'input', { ...shared, type, min: f.min, max: f.max, step: f.type === 'number' ? (f.step ?? 'any') : null, autocomplete: 'off', spellcheck: f.type === 'secret' ? 'false' : null });
  if (f.type === 'checkbox') el.checked = f.value === true;
  else el.value = String(f.value ?? '');
  return el;
}

function read(f: Field, el: Control): FieldValue {
  if (f.type === 'checkbox') return (el as HTMLInputElement).checked;
  // An empty number is not zero.
  if (f.type === 'number') return el.value.trim() === '' || Number.isNaN(Number(el.value)) ? '' : Number(el.value);
  return el.value;
}

export interface Fields {
  readonly el: HTMLElement;
  values(): Values;
  set(key: string, value: FieldValue): void;
  /** Shows what is missing or out of range. True when all is well. */
  check(): boolean;
}

export function buildFields(doc: Document, fields: readonly Field[], onChange: (values: Values) => void): Fields {
  const controls = new Map<string, Control>();
  const fieldsByKey = new Map<string, Field>();
  for (let i = 0; i < fields.length; i += 1) {
    const f = fields[i]!;
    controls.set(f.key, control(doc, f));
    fieldsByKey.set(f.key, f);
  }
  const values = (): Values => {
    const out: Record<string, FieldValue> = {};
    for (let i = 0; i < fields.length; i += 1) {
      const f = fields[i]!;
      out[f.key] = read(f, controls.get(f.key)!);
    }
    return out;
  };
  const el = h(doc, 'div', { class: 'agul-prod-form', onchange: () => onChange(values()) }, ...fields.map((f) => {
    const input = controls.get(f.key)!;
    const hint = f.hint ? h(doc, 'span', { class: 'agul-prod-note' }, f.hint) : null;
    return f.type === 'checkbox' ? h(doc, 'label', { 'data-inline': true }, input, h(doc, 'span', {}, f.label, hint)) : h(doc, 'label', {}, h(doc, 'span', {}, f.label), input, hint);
  }));
  return {
    el, values,
    set(key, value) {
      const f = fieldsByKey.get(key);
      const input = controls.get(key);
      if (!f || !input) return;
      if (f.type === 'checkbox') (input as HTMLInputElement).checked = value === true;
      else input.value = String(value);
      onChange(values());
    },
    check() {
      let first: Control | undefined;
      for (const f of fields) {
        const input = controls.get(f.key)!;
        const v = read(f, input);
        const bad = f.type === 'number'
          ? (v === '' ? f.required === true || input.value.trim() !== '' : (f.min !== undefined && Number(v) < f.min) || (f.max !== undefined && Number(v) > f.max))
          : f.required === true && String(v).trim() === '';
        input.toggleAttribute('aria-invalid', bad);
        if (bad) { input.setAttribute('aria-invalid', 'true'); first ??= input; }
      }
      first?.focus();
      return first === undefined;
    },
  };
}

export interface FormOptions {
  readonly lang?: Lang;
  readonly title: string;
  readonly fields: readonly Field[];
  readonly submitLabel?: string;
  /**
   * Return a promise so that the form waits for the answer. When it fails, the message is shown, the secret
   * is kept and the user can send again.
   */
  readonly onSubmit: (values: Values) => unknown;
}

/** A small form. Values of `secret` fields go to `onSubmit` and stay nowhere else. What was sent is not sent again until something is changed. */
export function createForm(host: HTMLElement, options: FormOptions): { destroy(): void } {
  const doc = begin(host);
  const w = words(options.lang ?? 'en');
  let sent = false;
  const lock = (on: boolean): void => {
    sent = on;
    if (on) save.setAttribute('aria-disabled', 'true'); else save.removeAttribute('aria-disabled');
  };
  const edited = (): void => { if (!waiting) { note.textContent = ''; lock(false); } };
  let waiting = false;
  const fields = buildFields(doc, options.fields, edited);
  fields.el.addEventListener('input', edited);
  const save = h(doc, 'button', { type: 'submit', 'data-main': true }, options.submitLabel ?? w.save);

  async function send(): Promise<void> {
    const values = fields.values();
    lock(true);
    waiting = true;
    try {
      await options.onSubmit(values);
      // Edited while it was being saved: that is not saved yet.
      const current = fields.values();
      const changedSince = options.fields.some((f) => !Object.is(current[f.key], values[f.key]));
      for (const f of options.fields) if (f.type === 'secret' && current[f.key] === values[f.key]) fields.set(f.key, '');
      waiting = false;
      if (changedSince) lock(false);
    } catch (e) {
      waiting = false;
      note.textContent = e instanceof Error ? e.message : String(e);
      lock(false);
    }
  }
  const note = h(doc, 'p', { 'data-tone': 'bad', role: 'status' });
  host.replaceChildren(h(doc, 'form', {
    class: 'agul-prod-form', novalidate: true, 'aria-label': options.title,
    onsubmit: (e) => {
      e.preventDefault();
      if (sent) return;
      if (fields.check()) void send(); else note.textContent = w.required;
    },
  }, h(doc, 'h3', {}, options.title), fields.el, note, h(doc, 'div', { class: 'agul-prod-bar' }, save)));
  return { destroy() { fields.el.removeEventListener('input', edited); fields.el.replaceChildren(); end(host); } };
}
