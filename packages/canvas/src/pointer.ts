import type { Control } from './control.js';
import { zoomAt, type Point, type View } from './geometry.js';
import { cardIdAt, isControl, localPoint, type State } from './state.js';
import type { BoardCard, BoardOptions } from './types.js';

type Drag =
  | { readonly kind: 'pan'; readonly from: Point; readonly view: View }
  | { readonly kind: 'cards'; readonly from: Point; readonly start: ReadonlyMap<string, Point>; moved: boolean };

/** Dragging, panning, pinching and the wheel. */
export function listenPointer<C extends BoardCard>(s: State<C>, c: Control, schedule: () => void, options: BoardOptions<C>): void {
  let drag: Drag | null = null;
  const pointers = new Map<number, Point>();

  function onPointerDown(e: PointerEvent): void {
    if (s.mode === 'list' || isControl(e.target) || e.button > 1) return;
    const at = localPoint(s.root, e);
    pointers.set(e.pointerId, at);
    if (pointers.size === 2) {
      // A second finger turns a drag into a pinch.
      s.live.clear();
      drag = null;
      s.dirty.layout = true;
      schedule();
      return;
    }
    const id = e.button === 0 ? cardIdAt(e.target) : '';
    if (!id) {
      drag = { kind: 'pan', from: at, view: s.view };
    } else {
      if (!e.shiftKey && !s.connectFrom && !s.selected.includes(id)) c.select([id]);
      const ids = s.selected.includes(id) ? s.selected : [id];
      drag = { kind: 'cards', from: at, start: new Map(ids.map((x) => [x, s.byId.get(x) as Point])), moved: false };
    }
    s.root.setPointerCapture?.(e.pointerId);
  }

  function pinch(e: PointerEvent, at: Point): void {
    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    const old = pointers.get(e.pointerId);
    if (!other || !old) return;
    const gap = (p: Point): number => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
    const mid = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 };
    const z = zoomAt(s.view, mid, gap(at) / gap(old));
    c.changeView({ ...z, x: z.x + (at.x - old.x) / 2, y: z.y + (at.y - old.y) / 2 });
  }

  function onPointerMove(e: PointerEvent): void {
    if (!pointers.has(e.pointerId)) return;
    const at = localPoint(s.root, e);
    if (pointers.size >= 2) pinch(e, at);
    pointers.set(e.pointerId, at);
    if (!drag) return;
    const dx = at.x - drag.from.x;
    const dy = at.y - drag.from.y;
    if (drag.kind === 'pan') {
      c.changeView({ ...drag.view, x: drag.view.x + dx, y: drag.view.y + dy });
      return;
    }
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    for (const [id, p] of drag.start) {
      s.live.set(id, { x: p.x + dx / s.view.zoom, y: p.y + dy / s.view.zoom });
      s.moved.add(id);
    }
    schedule();
  }

  function onPointerUp(e: PointerEvent): void {
    if (!pointers.delete(e.pointerId)) return;
    const done = drag;
    drag = null;
    if (done?.kind === 'cards' && done.moved) {
      if (e.type === 'pointercancel') s.live.clear();
      c.commitMove();
    } else if (done?.kind === 'cards') {
      const id = [...done.start.keys()].pop() as string;
      c.activate(cardIdAt(s.root.ownerDocument.elementFromPoint?.(e.clientX, e.clientY) ?? null) || id, e.shiftKey);
      s.mounted.get(s.current)?.el.focus({ preventScroll: true });
    } else if (done?.kind === 'pan' && Math.hypot(localPoint(s.root, e).x - done.from.x, localPoint(s.root, e).y - done.from.y) < 4) {
      c.select([]);
    }
  }

  function onWheel(e: WheelEvent): void {
    if (s.mode === 'list') return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) c.changeView(zoomAt(s.view, localPoint(s.root, e), Math.exp(-e.deltaY * unit * 0.01)));
    else c.changeView({ ...s.view, x: s.view.x - e.deltaX * unit, y: s.view.y - e.deltaY * unit });
  }

  function onDoubleClick(e: MouseEvent): void {
    const id = cardIdAt(e.target);
    if (id && !isControl(e.target)) options.onOpen?.(id);
  }

  function onListClick(e: MouseEvent): void {
    const id = cardIdAt(e.target);
    if (s.mode === 'list' && id && !isControl(e.target)) c.activate(id, e.shiftKey);
  }

  s.root.addEventListener('pointerdown', onPointerDown);
  s.root.addEventListener('pointermove', onPointerMove);
  s.root.addEventListener('pointerup', onPointerUp);
  s.root.addEventListener('pointercancel', onPointerUp);
  s.root.addEventListener('wheel', onWheel, { passive: false });
  s.root.addEventListener('dblclick', onDoubleClick);
  s.root.addEventListener('click', onListClick);
}
