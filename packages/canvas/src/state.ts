import type { Point, Rect, View } from './geometry.js';
import type { BoardCard, BoardData, BoardEdge, BoardMode } from './types.js';

export interface Mounted<C> {
  readonly el: HTMLElement;
  card: C;
  at: string;
  markedVersion: number;
}

/** What the parts of one board share. */
export interface State<C extends BoardCard> {
  readonly root: HTMLElement;
  data: BoardData<C>;
  view: View;
  mode: BoardMode;
  size: { w: number; h: number };
  selected: string[];
  /** O(1) mirror of `selected` for render/pointer hot paths. */
  readonly selectedSet: Set<string>;
  /** Incremented whenever selection, focus, or edge connectivity changes. */
  markVersion: number;
  /** The card that holds keyboard focus. */
  current: string;
  connectFrom: string;
  /** Positions while dragging; the caller's data changes only on drop. */
  readonly live: Map<string, Point>;
  readonly byId: Map<string, C>;
  readonly edgesOf: Map<string, BoardEdge[]>;
  /** Precomputed connected-neighbor labels per card id (avoids per-frame flatMap). */
  readonly connectedLabels: Map<string, readonly string[]>;
  readonly mounted: Map<string, Mounted<C>>;
  readonly dirty: { layout: boolean; view: boolean };
  readonly moved: Set<string>;
}

export function newState<C extends BoardCard>(root: HTMLElement, view: View): State<C> {
  return {
    root,
    data: { cards: [], edges: [], groups: [] },
    view,
    mode: 'board',
    size: { w: root.clientWidth, h: root.clientHeight },
    selected: [],
    selectedSet: new Set(),
    markVersion: 0,
    current: '',
    connectFrom: '',
    live: new Map(),
    byId: new Map(),
    edgesOf: new Map(),
    connectedLabels: new Map(),
    mounted: new Map(),
    dirty: { layout: true, view: true },
    moved: new Set(),
  };
}

export function rectOf<C extends BoardCard>(s: State<C>, c: C): Rect {
  const p = s.live.get(c.id);
  return p ? { x: p.x, y: p.y, w: c.w, h: c.h } : c;
}

export const localPoint = (root: HTMLElement, e: { clientX: number; clientY: number }): Point => {
  const r = root.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};
export const cardIdAt = (t: EventTarget | null): string =>
  (t instanceof Element && t.closest<HTMLElement>('.agul-board-card')?.dataset['id']) || '';
export const isControl = (t: EventTarget | null): boolean =>
  t instanceof Element && t.closest('button,a,input,textarea,select,[contenteditable]') !== null;
