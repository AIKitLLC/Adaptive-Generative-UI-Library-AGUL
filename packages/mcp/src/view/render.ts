/**
 * Turns a generate_ui_* result into the HTML the MCP Apps view shows.
 * Pure string work (no DOM), so it runs and is tested in Node.
 */

type Row = Record<string, unknown>;

const escapeMap: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => escapeMap[char] ?? char);
}

function asRows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => !!item && typeof item === 'object') : [];
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function chips(values: string[], className = 'chip'): string {
  return values.map((value) => `<span class="${className}">${escapeHtml(value)}</span>`).join('');
}

function renderResources(resources: Row[]): string {
  if (resources.length === 0) return '';
  const cards = resources
    .map(
      (resource) => `<article class="card">
  <h3>${escapeHtml(resource.label)} <code>${escapeHtml(resource.key)}</code></h3>
  <div class="row">${chips(asStrings(resource.operations), 'chip op')}</div>
  <div class="row muted">${chips(asStrings(resource.fields))}</div>
</article>`,
    )
    .join('');
  return `<section><h2>Resources</h2><div class="grid">${cards}</div></section>`;
}

function renderPages(pages: Row[]): string {
  if (pages.length === 0) return '';
  const items = pages
    .map(
      (page) =>
        `<li><span class="chip op">${escapeHtml(page.kind)}</span> ${escapeHtml(page.label)} <code>${escapeHtml(
          String(page.method ?? '').toUpperCase(),
        )} ${escapeHtml(page.apiEndpoint)}</code></li>`,
    )
    .join('');
  return `<section><h2>Pages</h2><ul class="list">${items}</ul></section>`;
}

function renderDecisions(decisions: unknown): string {
  if (!decisions || typeof decisions !== 'object') return '';
  const rows = Object.entries(decisions as Record<string, Row>)
    .map(
      ([operationId, decision]) =>
        `<tr><td><code>${escapeHtml(operationId)}</code></td><td>${escapeHtml(decision?.kind)}</td><td class="muted">${escapeHtml(
          decision?.source,
        )}</td></tr>`,
    )
    .join('');
  if (!rows) return '';
  return `<section><h2>Decisions</h2><table><thead><tr><th>Operation</th><th>Shown as</th><th>Decided by</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function renderEmbed(embed: unknown): string {
  const value = (embed ?? {}) as Row;
  if (!value.react) return '';
  return `<section><h2>Use it in React</h2><pre>${escapeHtml(value.install)}</pre><pre>${escapeHtml(value.react)}</pre></section>`;
}

export function renderView(result: unknown): string {
  if (!result || typeof result !== 'object') {
    return '<p class="muted">No UI was generated.</p>';
  }
  const config = result as Row;
  const api = (config.api ?? {}) as Row;
  const title = api.title ? `${escapeHtml(api.title)}${api.version ? ` <span class="muted">v${escapeHtml(api.version)}</span>` : ''}` : 'Generated UI';

  return `<header><h1>${title}</h1><p class="muted">${escapeHtml(config.baseUrl)} · ${escapeHtml(config.routeCount)} routes</p></header>
${renderResources(asRows(config.resources))}
${renderPages(asRows(config.pages))}
${renderDecisions(config.decisions)}
${renderEmbed(config.embed)}`;
}

export interface DomElementLike<Child> {
  className: string;
  textContent: string | null;
  appendChild(node: Child): unknown;
}

export interface DomFragmentLike<Child> {
  appendChild(node: Child): unknown;
}

export interface DomDocumentLike<
  TextNode,
  Elem extends DomElementLike<TextNode | Elem>,
  Frag extends DomFragmentLike<TextNode | Elem>,
> {
  createElement(tag: string): Elem;
  createTextNode(text: string): TextNode;
  createDocumentFragment(): Frag;
}

function el<T, E extends DomElementLike<T | E>, F extends DomFragmentLike<T | E>>(
  doc: DomDocumentLike<T, E, F>,
  tag: string,
  className?: string,
  text?: string,
): E {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function appendChips<T, E extends DomElementLike<T | E>, F extends DomFragmentLike<T | E>>(
  doc: DomDocumentLike<T, E, F>,
  parent: E,
  values: string[],
  className = 'chip',
): void {
  for (const value of values) {
    parent.appendChild(el(doc, 'span', className, value));
  }
}

/**
 * Pure-DOM renderer for the MCP Apps browser view (zero `innerHTML` sinks).
 * Uses `createElement` + `textContent` exclusively so untrusted spec strings can never inject markup.
 */
export function renderViewDom<
  T,
  E extends DomElementLike<T | E>,
  F extends DomFragmentLike<T | E>,
>(doc: DomDocumentLike<T, E, F>, result: unknown): F {
  const frag = doc.createDocumentFragment();
  if (!result || typeof result !== 'object') {
    frag.appendChild(el(doc, 'p', 'muted', 'No UI was generated.'));
    return frag;
  }
  const config = result as Row;
  const api = (config.api ?? {}) as Row;

  const header = el(doc, 'header');
  const h1 = el(doc, 'h1');
  if (api.title) {
    h1.appendChild(doc.createTextNode(String(api.title)));
    if (api.version) {
      h1.appendChild(doc.createTextNode(' '));
      h1.appendChild(el(doc, 'span', 'muted', `v${String(api.version)}`));
    }
  } else {
    h1.textContent = 'Generated UI';
  }
  header.appendChild(h1);
  header.appendChild(el(doc, 'p', 'muted', `${String(config.baseUrl ?? '')} · ${String(config.routeCount ?? '')} routes`));
  frag.appendChild(header);

  const resources = asRows(config.resources);
  if (resources.length > 0) {
    const section = el(doc, 'section');
    section.appendChild(el(doc, 'h2', undefined, 'Resources'));
    const grid = el(doc, 'div', 'grid');
    for (const resource of resources) {
      const card = el(doc, 'article', 'card');
      const h3 = el(doc, 'h3');
      h3.appendChild(doc.createTextNode(`${String(resource.label ?? '')} `));
      h3.appendChild(el(doc, 'code', undefined, String(resource.key ?? '')));
      card.appendChild(h3);

      const opsRow = el(doc, 'div', 'row');
      appendChips(doc, opsRow, asStrings(resource.operations), 'chip op');
      card.appendChild(opsRow);

      const fieldsRow = el(doc, 'div', 'row muted');
      appendChips(doc, fieldsRow, asStrings(resource.fields));
      card.appendChild(fieldsRow);
      grid.appendChild(card);
    }
    section.appendChild(grid);
    frag.appendChild(section);
  }

  const pages = asRows(config.pages);
  if (pages.length > 0) {
    const section = el(doc, 'section');
    section.appendChild(el(doc, 'h2', undefined, 'Pages'));
    const list = el(doc, 'ul', 'list');
    for (const page of pages) {
      const li = el(doc, 'li');
      li.appendChild(el(doc, 'span', 'chip op', String(page.kind ?? '')));
      li.appendChild(doc.createTextNode(` ${String(page.label ?? '')} `));
      li.appendChild(el(doc, 'code', undefined, `${String(page.method ?? '').toUpperCase()} ${String(page.apiEndpoint ?? '')}`));
      list.appendChild(li);
    }
    section.appendChild(list);
    frag.appendChild(section);
  }

  if (config.decisions && typeof config.decisions === 'object') {
    const entries = Object.entries(config.decisions as Record<string, Row>);
    if (entries.length > 0) {
      const section = el(doc, 'section');
      section.appendChild(el(doc, 'h2', undefined, 'Decisions'));
      const table = el(doc, 'table');
      const thead = el(doc, 'thead');
      const headRow = el(doc, 'tr');
      for (const heading of ['Operation', 'Shown as', 'Decided by']) {
        headRow.appendChild(el(doc, 'th', undefined, heading));
      }
      thead.appendChild(headRow);
      table.appendChild(thead);
      const tbody = el(doc, 'tbody');
      for (const [operationId, decision] of entries) {
        const tr = el(doc, 'tr');
        const tdOp = el(doc, 'td');
        tdOp.appendChild(el(doc, 'code', undefined, operationId));
        tr.appendChild(tdOp);
        tr.appendChild(el(doc, 'td', undefined, String(decision?.kind ?? '')));
        tr.appendChild(el(doc, 'td', 'muted', String(decision?.source ?? '')));
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      section.appendChild(table);
      frag.appendChild(section);
    }
  }

  const embed = (config.embed ?? {}) as Row;
  if (embed.react) {
    const section = el(doc, 'section');
    section.appendChild(el(doc, 'h2', undefined, 'Use it in React'));
    section.appendChild(el(doc, 'pre', undefined, String(embed.install ?? '')));
    section.appendChild(el(doc, 'pre', undefined, String(embed.react)));
    frag.appendChild(section);
  }

  return frag;
}
