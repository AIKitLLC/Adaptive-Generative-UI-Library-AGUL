import { bounds, edgePath, overlaps, visibleRect } from './geometry.js';
import { rectOf, type Mounted, type State } from './state.js';
import type { BoardCard, BoardEdge, BoardGroup, BoardOptions } from './types.js';

const SVG = 'http://www.w3.org/2000/svg';

export interface Layers {
  readonly world: HTMLElement;
  readonly svg: SVGSVGElement;
  readonly groups: HTMLElement;
  readonly status: HTMLElement;
}

export function buildLayers(root: HTMLElement, label: string): Layers {
  const doc = root.ownerDocument;
  root.className = 'agul-board';
  root.style.width = '100%';
  root.style.height = '100%';
  root.tabIndex = -1;
  const world = doc.createElement('div');
  world.className = 'agul-board-world';
  world.setAttribute('role', 'listbox');
  world.setAttribute('aria-multiselectable', 'true');
  world.setAttribute('aria-label', label);
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'agul-board-edges');
  svg.setAttribute('aria-hidden', 'true');
  const groups = doc.createElement('div');
  groups.setAttribute('aria-hidden', 'true');
  const status = doc.createElement('div');
  status.className = 'agul-board-status';
  status.setAttribute('role', 'status');
  world.append(groups, svg);
  root.append(world, status);
  return { world, svg, groups, status };
}

export function markCard<C extends BoardCard>(s: State<C>, m: Mounted<C>, connected?: (labels: readonly string[]) => string): void {
  const others = s.connectedLabels.get(m.card.id);
  if (others && others.length > 0) m.el.setAttribute('aria-description', connected?.(others) ?? `Connected to ${others.join(', ')}`);
  else m.el.removeAttribute('aria-description');
  m.el.setAttribute('aria-label', m.card.label);
  m.el.setAttribute('aria-selected', String(s.selectedSet.has(m.card.id)));
  m.el.tabIndex = m.card.id === s.current ? 0 : -1;
  m.markedVersion = s.markVersion;
}

export interface Painter {
  /** Draws what changed since the last call. */
  draw(): void;
  drawCards(): void;
}

export function createPainter<C extends BoardCard>(s: State<C>, layers: Layers, options: BoardOptions<C>): Painter {
  const { world, svg, groups: groupLayer } = layers;
  const doc = world.ownerDocument;
  const paths = new Map<string, SVGPathElement>();
  const groupEls = new Map<string, HTMLElement>();
  const keep = new Set<string>();

  function mountCard(card: C): Mounted<C> {
    const el = doc.createElement('div');
    el.className = 'agul-board-card';
    el.setAttribute('role', 'option');
    el.dataset['id'] = card.id;
    options.renderCard(card, el);
    const m: Mounted<C> = { el, card, at: '', markedVersion: -1 };
    s.mounted.set(card.id, m);
    return m;
  }

  function placeCard(m: Mounted<C>): void {
    const r = rectOf(s, m.card);
    const at = `${r.x},${r.y},${r.w},${r.h}`;
    if (m.at === at) return;
    m.at = at;
    m.el.style.transform = `translate(${r.x}px,${r.y}px)`;
    m.el.style.width = `${r.w}px`;
    m.el.style.height = `${r.h}px`;
  }

  function drawCards(): void {
    const seen = visibleRect(s.view, s.size.w, s.size.h);
    // The current card stays mounted so keyboard focus is never lost.
    const shown: C[] = [];
    keep.clear();
    const isList = s.mode === 'list';
    for (const c of s.data.cards) {
      if (isList || c.id === s.current || s.live.has(c.id) || overlaps(rectOf(s, c), seen)) {
        shown.push(c);
        keep.add(c.id);
      }
    }
    const held = doc.activeElement;
    let orphaned = false;
    // Cards leave first: what stays then keeps its place, and moving an element would take its focus.
    for (const [id, m] of s.mounted) {
      if (keep.has(id)) continue;
      orphaned ||= m.el.contains(held);
      m.el.remove();
      s.mounted.delete(id);
    }
    let before: Element = svg;
    for (const card of shown) {
      const m = s.mounted.get(card.id) ?? mountCard(card);
      if (m.card !== card) {
        m.card = card;
        m.el.replaceChildren();
        options.renderCard(card, m.el);
        m.markedVersion = -1;
      }
      placeCard(m);
      if (m.markedVersion !== s.markVersion) markCard(s, m, options.say?.connected);
      if (before.nextElementSibling !== m.el) before.after(m.el);
      before = m.el;
    }
    if (orphaned) (s.mounted.get(s.current)?.el ?? s.root).focus({ preventScroll: true });
    else if (held instanceof HTMLElement && held !== doc.activeElement && world.contains(held)) held.focus({ preventScroll: true });
  }

  function drawEdge(e: BoardEdge): void {
    const a = s.byId.get(e.from);
    const b = s.byId.get(e.to);
    let path = paths.get(e.id);
    if (!a || !b) {
      path?.remove();
      paths.delete(e.id);
      return;
    }
    if (!path) {
      path = doc.createElementNS(SVG, 'path');
      paths.set(e.id, path);
      svg.append(path);
    }
    path.setAttribute('data-kind', e.kind ?? 'link');
    path.setAttribute('d', edgePath(rectOf(s, a), rectOf(s, b)));
  }

  function drawGroup(g: BoardGroup): void {
    const b = bounds(g.cardIds.flatMap((id) => { const c = s.byId.get(id); return c ? [rectOf(s, c)] : []; }));
    let el = groupEls.get(g.id);
    if (!el) {
      el = doc.createElement('div');
      el.className = 'agul-board-group';
      el.append(doc.createElement('span'));
      groupEls.set(g.id, el);
      groupLayer.append(el);
    }
    el.hidden = b === null;
    (el.firstChild as HTMLElement).textContent = g.title;
    if (!b) return;
    el.style.transform = `translate(${b.x - 16}px,${b.y - 16}px)`;
    el.style.width = `${b.w + 32}px`;
    el.style.height = `${b.h + 32}px`;
  }

  function prune(els: Map<string, Element>, ids: ReadonlySet<string>): void {
    for (const [id, el] of els) {
      if (ids.has(id)) continue;
      el.remove();
      els.delete(id);
    }
  }

  function draw(): void {
    if (s.dirty.view) world.style.transform = `translate(${s.view.x}px,${s.view.y}px) scale(${s.view.zoom})`;
    if (s.dirty.layout) {
      prune(paths, new Set(s.data.edges.map((e) => e.id)));
      prune(groupEls, new Set(s.data.groups.map((g) => g.id)));
      s.data.edges.forEach(drawEdge);
      s.data.groups.forEach(drawGroup);
    }
    if (s.dirty.layout || s.dirty.view) drawCards();
    if (!s.dirty.layout && s.moved.size > 0) {
      const touched = new Set<BoardEdge>();
      for (const id of s.moved) {
        const m = s.mounted.get(id);
        if (m) placeCard(m);
        for (const e of s.edgesOf.get(id) ?? []) touched.add(e);
      }
      touched.forEach(drawEdge);
      for (const g of s.data.groups) if (g.cardIds.some((id) => s.moved.has(id))) drawGroup(g);
    }
    s.dirty.layout = false;
    s.dirty.view = false;
    s.moved.clear();
  }

  return { draw, drawCards };
}
