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
  const controls = new Map(fields.map((f) => [f.key, control(doc, f)] as const));
  const values = () => Object.fromEntries(fields.map((f) => [f.key, read(f, controls.get(f.key)!)]));
  const el = h(doc, 'div', { class: 'agul-prod-form', onchange: () => onChange(values()) }, ...fields.map((f) => {
    const input = controls.get(f.key)!;
    const hint = f.hint ? h(doc, 'span', { class: 'agul-prod-note' }, f.hint) : null;
    return f.type === 'checkbox' ? h(doc, 'label', { 'data-inline': true }, input, h(doc, 'span', {}, f.label, hint)) : h(doc, 'label', {}, h(doc, 'span', {}, f.label), input, hint);
  }));
  return {
    el, values,
    set(key, value) {
      const f = fields.find((x) => x.key === key);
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
  readonly onSubmit: (values: Values) => void;
}

/** A small form. Values of `secret` fields go to `onSubmit` and stay nowhere else. */
export function createForm(host: HTMLElement, options: FormOptions): { destroy(): void } {
  const doc = begin(host);
  const w = words(options.lang ?? 'en');
  const fields = buildFields(doc, options.fields, () => { note.textContent = ''; });
  const note = h(doc, 'p', { 'data-tone': 'bad', role: 'status' });
  host.replaceChildren(h(doc, 'form', {
    class: 'agul-prod-form', novalidate: true, 'aria-label': options.title,
    onsubmit: (e) => {
      e.preventDefault();
      if (fields.check()) { options.onSubmit(fields.values()); for (const f of options.fields) if (f.type === 'secret') fields.set(f.key, ''); } else note.textContent = w.required;
    },
  }, h(doc, 'h3', {}, options.title), fields.el, note, h(doc, 'div', { class: 'agul-prod-bar' }, h(doc, 'button', { type: 'submit', 'data-main': true }, options.submitLabel ?? w.save))));
  return { destroy: () => end(host) };
}
