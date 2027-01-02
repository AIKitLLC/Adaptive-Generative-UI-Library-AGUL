import { begin, end, h } from './dom.js';
import { words } from './text.js';
import type { CastRow, Lang, Voice } from './types.js';

export interface CastOptions {
  readonly lang?: Lang;
  readonly voices: readonly Voice[];
  readonly onChange: (rows: readonly CastRow[]) => void;
  readonly onListen?: (row: CastRow) => void;
}

/** Which voice speaks for whom, and how fast. Voices are grouped by language. */
export function createCast(host: HTMLElement, options: CastOptions): { setRows(rows: readonly CastRow[]): void; destroy(): void } {
  const doc = begin(host);
  const w = words(options.lang ?? 'en');
  let rows: readonly CastRow[] = [];
  const voicesByLang = new Map<string, Voice[]>();
  const voiceById = new Map<string, Voice>();
  for (let i = 0; i < options.voices.length; i += 1) {
    const v = options.voices[i]!;
    voiceById.set(v.id, v);
    let bucket = voicesByLang.get(v.language);
    if (!bucket) {
      bucket = [];
      voicesByLang.set(v.language, bucket);
    }
    bucket.push(v);
  }
  const languages = [...voicesByLang.keys()].sort();
  const table = h(doc, 'div', { class: 'agul-prod-cast', role: 'group', 'aria-label': w.cast });
  host.replaceChildren(table);

  function change(at: number, part: Partial<CastRow>): void {
    rows = rows.map((r, i) => (i === at ? { ...r, ...part } : r));
    options.onChange(rows);
  }

  function row(r: CastRow, at: number): HTMLElement {
    const voice = h(doc, 'select', { 'aria-label': `${w.voice}: ${r.speaker}`, onchange: () => change(at, { voiceId: voice.value, language: voiceById.get(voice.value)?.language ?? r.language }) },
      h(doc, 'option', { value: '' }, w.noVoice),
      ...languages.map((l) => h(doc, 'optgroup', { label: l }, ...voicesByLang.get(l)!.map((v) => h(doc, 'option', { value: v.id }, v.name)))));
    voice.value = voiceById.has(r.voiceId) ? r.voiceId : '';
    const rate = h(doc, 'input', { type: 'number', min: 0.5, max: 2, step: 0.05, value: r.rate, 'aria-label': `${w.rate}: ${r.speaker}`, onchange: () => {
      const n = Math.min(2, Math.max(0.5, Number(rate.value) || 1));
      rate.value = String(n);
      change(at, { rate: n });
    } });
    const listen = options.onListen && h(doc, 'button', { type: 'button', 'aria-label': `${w.listen}: ${r.speaker}`, onclick: () => options.onListen?.(rows[at]!) }, w.listen);
    return h(doc, 'div', {}, h(doc, 'strong', {}, r.speaker), voice, rate, listen);
  }

  return {
    setRows(next) { rows = next; table.replaceChildren(...next.map(row)); },
    destroy() {
      for (const rowEl of [...table.children]) {
        for (const child of [...rowEl.children]) {
          for (const g of [...child.children]) g.replaceChildren();
          child.replaceChildren();
        }
        rowEl.replaceChildren();
        rowEl.remove();
      }
      rows = [];
      end(host);
    },
  };
}
