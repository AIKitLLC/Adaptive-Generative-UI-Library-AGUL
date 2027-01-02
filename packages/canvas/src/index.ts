import { createFrameLoop } from '@aikitstudio/agul-frame-loop';
import { createControl } from './control.js';
import { fitView, zoomAt } from './geometry.js';
import { listenKeys } from './keyboard.js';
import { buildLayers, createPainter } from './paint.js';
import { listenPointer } from './pointer.js';
import { newState } from './state.js';
import { ensureStyles } from './styles.js';
import type { Board, BoardCard, BoardOptions } from './types.js';

export * from './geometry.js';
export type * from './types.js';

export function createBoard<C extends BoardCard>(host: HTMLElement, options: BoardOptions<C>): Board<C> {
  ensureStyles(host.ownerDocument);
  const root = host.ownerDocument.createElement('div');
  const layers = buildLayers(root, options.label);
  host.append(root);
  const s = newState<C>(root, options.view ?? { x: 0, y: 0, zoom: 1 });
  const loop = createFrameLoop();
  const painter = createPainter(s, layers, options);
  const schedule = (): void => loop.enqueue(painter.draw);
  const c = createControl(s, painter, layers.status, schedule, options);
  const zoom = {
    by: (factor: number): void => c.changeView(zoomAt(s.view, { x: s.size.w / 2, y: s.size.h / 2 }, factor)),
    fit: (): void => c.changeView(fitView(s.data.cards, s.size.w, s.size.h)),
  };
  listenPointer(s, c, schedule, options);
  listenKeys(s, c, zoom, options);
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(c.resize) : null;
  observer?.observe(root);

  const api: Board<C> = {
    element: root,
    setData(next) {
      s.data = next;
      s.byId.clear();
      s.edgesOf.clear();
      s.connectedLabels.clear();
      for (const card of next.cards) s.byId.set(card.id, card);
      for (const e of next.edges) {
        let fromList = s.edgesOf.get(e.from);
        if (!fromList) { fromList = []; s.edgesOf.set(e.from, fromList); }
        fromList.push(e);
        let toList = s.edgesOf.get(e.to);
        if (!toList) { toList = []; s.edgesOf.set(e.to, toList); }
        toList.push(e);
      }
      for (const [id, edges] of s.edgesOf) {
        const labels: string[] = [];
        for (const e of edges) {
          const other = s.byId.get(e.from === id ? e.to : e.from);
          if (other) labels.push(other.label);
        }
        if (labels.length > 0) s.connectedLabels.set(id, labels);
      }
      if (!s.byId.has(s.current)) s.current = next.cards[0]?.id ?? '';
      if (s.connectFrom && !s.byId.has(s.connectFrom)) c.stopConnect('');
      if (s.selected.some((id) => !s.byId.has(id))) c.select(s.selected);
      s.markVersion += 1;
      s.dirty.layout = true;
      schedule();
    },
    setMode: c.setMode,
    getMode: () => s.mode,
    getView: () => s.view,
    setView: c.changeView,
    zoomBy: zoom.by,
    fit: zoom.fit,
    getSelection: () => s.selected,
    select: c.select,
    startConnect: c.startConnect,
    destroy() {
      observer?.disconnect();
      c.destroy();
      loop.clear();
      root.remove();
    },
  };
  c.setMode(options.mode ?? 'auto');
  schedule();
  return api;
}
