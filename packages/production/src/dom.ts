type Child = Node | string | null | undefined | false;
type Props = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;

/** Makes an element. `on…` sets a listener, true an empty attribute; null and false leave the attribute out. Text is never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === 'function') el.addEventListener(name.slice(2), value);
    else if (value !== null && value !== undefined && value !== false) el.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}

/** Replaces what is inside, and puts the keyboard back on the control with the same `data-key`. */
export function refill(host: HTMLElement, ...children: Node[]): void {
  const active = host.ownerDocument.activeElement;
  const key = active && host.contains(active) ? active.getAttribute('data-key') : null;
  host.replaceChildren(...children);
  if (!key) return;
  const same = [...host.querySelectorAll<HTMLElement>('[data-key]')].find((e) => e.getAttribute('data-key') === key);
  (same ?? host.querySelector<HTMLElement>('button:not([disabled])'))?.focus();
}

const CSS = `
.agul-prod{font:14px/1.5 system-ui,sans-serif;color:var(--agul-prod-fg,CanvasText);background:var(--agul-prod-bg,Canvas);color-scheme:light dark}
.agul-prod *{box-sizing:border-box}
.agul-prod :is(h2,h3,p,ul,dl,dd){margin:0;padding:0}
.agul-prod h2{font-size:18px}.agul-prod h3{font-size:14px;overflow-wrap:anywhere}
.agul-prod ul{list-style:none}
.agul-prod :is(button,select,input,textarea){font:inherit;color:inherit;background:var(--agul-prod-card,Canvas);border:1px solid var(--agul-prod-line,GrayText);border-radius:8px;min-height:32px;padding:4px 10px;max-width:100%}
.agul-prod :is(input:not([type=checkbox]),select,textarea){width:100%}
.agul-prod textarea{min-height:120px;resize:vertical}
.agul-prod input[type=checkbox]{min-height:0;width:18px;height:18px}
.agul-prod button{cursor:pointer}.agul-prod button:is(:disabled,[aria-disabled=true]){opacity:.5;cursor:default}
.agul-prod :is(button,select,input,textarea):focus-visible{outline:3px solid var(--agul-prod-accent,Highlight);outline-offset:1px}
.agul-prod button[data-main]{background:var(--agul-prod-accent,Highlight);color:var(--agul-prod-on-accent,HighlightText);border-color:transparent;font-weight:600}
.agul-prod-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.agul-prod .agul-prod-bar select{width:auto}
.agul-prod section>*+.agul-prod-bar{margin-top:16px}
.agul-prod section>h2{margin-bottom:12px}
.agul-prod-list{display:grid;gap:8px;margin-top:12px!important}
.agul-prod-row{display:grid;gap:6px;border:1px solid var(--agul-prod-line,GrayText);border-radius:10px;padding:10px 12px;background:var(--agul-prod-card,Canvas)}
.agul-prod-row[data-id]{content-visibility:auto;contain-intrinsic-size:auto 90px}
.agul-prod-row progress{width:100%;height:6px}
.agul-prod-tag{border:1px solid currentColor;border-radius:99px;padding:0 8px;font-size:12px;font-weight:600;white-space:nowrap}
.agul-prod [data-tone=bad]{color:var(--agul-prod-bad,#c5221f)}.agul-prod [data-tone=warn]{color:var(--agul-prod-warn,#9a5b00)}.agul-prod [data-tone=good]{color:var(--agul-prod-good,#137333)}
@media(prefers-color-scheme:dark){.agul-prod [data-tone=bad]{color:var(--agul-prod-bad,#ff9b94)}.agul-prod [data-tone=warn]{color:var(--agul-prod-warn,#ffc266)}.agul-prod [data-tone=good]{color:var(--agul-prod-good,#7fdc98)}}
.agul-prod-note{opacity:.75;font-size:13px;overflow-wrap:anywhere}
.agul-prod-facts{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:12px 0!important}
.agul-prod-facts dt{opacity:.75}
.agul-prod-form{display:grid;gap:10px}
.agul-prod-form label{display:grid;gap:3px}
.agul-prod-form label[data-inline]{grid-template-columns:auto 1fr;align-items:center;gap:8px}
.agul-prod-cast{display:grid;gap:8px}
.agul-prod-cast>div{display:grid;grid-template-columns:minmax(80px,1fr) minmax(140px,2fr) 110px auto;gap:8px;align-items:center}
@media(max-width:560px){.agul-prod-cast>div{grid-template-columns:1fr 1fr}}
`;

export function begin(host: HTMLElement): Document {
  const doc = host.ownerDocument;
  if (!doc.getElementById('agul-prod-css')) {
    const style = doc.createElement('style');
    style.id = 'agul-prod-css';
    style.textContent = CSS;
    doc.head.append(style);
  }
  host.classList.add('agul-prod');
  return doc;
}

export function end(host: HTMLElement): void {
  host.replaceChildren();
  host.classList.remove('agul-prod');
}
