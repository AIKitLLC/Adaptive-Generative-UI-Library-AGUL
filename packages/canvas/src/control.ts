import { reveal, type View } from './geometry.js';
import { markCard, type Painter } from './paint.js';
import { rectOf, type State } from './state.js';
import type { BoardCard, BoardMode, BoardOptions } from './types.js';

const VIEW_SETTLE_MS = 200;

/** The changes a pointer, a key or the caller can make. */
export interface Control {
  changeView(next: View): void;
  setMode(next: BoardMode | 'auto'): void;
  resize(): void;
  select(ids: readonly string[], focus?: boolean): void;
  /** Moves the focus to a card without choosing it. */
  focus(id: string): void;
  activate(id: string, toggle: boolean): void;
  startConnect(id: string): void;
  stopConnect(message: string): void;
  commitMove(): void;
  destroy(): void;
}

export function createControl<C extends BoardCard>(
  s: State<C>,
  painter: Painter,
  status: HTMLElement,
  schedule: () => void,
  options: BoardOptions<C>,
): Control {
  let wantedMode = options.mode ?? 'auto';
  let settle: ReturnType<typeof setTimeout> | undefined;

  function changeView(next: View): void {
    s.view = next;
    s.dirty.view = true;
    schedule();
    clearTimeout(settle);
    settle = setTimeout(() => options.onView?.(s.view), VIEW_SETTLE_MS);
  }

  function applyMode(): void {
    const next = wantedMode === 'auto' ? (s.size.w > 0 && s.size.w < (options.listBelow ?? 560) ? 'list' : 'board') : wantedMode;
    if (next === s.mode && s.root.dataset['mode'] === next) return;
    s.mode = next;
    s.root.dataset['mode'] = next;
    s.dirty.layout = true;
    schedule();
  }

  function select(ids: readonly string[], focus = false): void {
    const next = ids.filter((id) => s.byId.has(id));
    const changed = next.length !== s.selected.length || next.some((id, i) => id !== s.selected[i]);
    s.selected = next;
    s.selectedSet.clear();
    for (const id of next) s.selectedSet.add(id);
    const last = next[next.length - 1];
    if (last) s.current = last;
    s.markVersion += 1;
    if (focus && last) {
      if (s.mode === 'board') changeView(reveal(s.view, rectOf(s, s.byId.get(last) as C), s.size.w, s.size.h));
      painter.drawCards();
      s.mounted.get(last)?.el.focus({ preventScroll: s.mode === 'board' });
    }
    markAll();
    if (changed) options.onSelect?.(s.selected);
  }

  const markAll = (): void => {
    for (const m of s.mounted.values()) {
      if (m.markedVersion !== s.markVersion) markCard(s, m, options.say?.connected);
    }
  };

  function activate(id: string, toggle: boolean): void {
    if (s.connectFrom && s.connectFrom !== id) {
      const from = s.connectFrom;
      stopConnect('');
      options.onConnect?.(from, id);
      return;
    }
    if (toggle) select(s.selectedSet.has(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id]);
    else select([id]);
    // The card that was acted on holds the keyboard, also when it just left the selection.
    if (s.current !== id) {
      s.current = id;
      s.markVersion += 1;
      markAll();
    }
  }

  function startConnect(id: string): void {
    const card = s.byId.get(id);
    if (!card) return;
    s.connectFrom = id;
    status.textContent = options.say?.connecting?.(card.label) ?? `Connecting from ${card.label}. Choose another card.`;
  }

  function stopConnect(message: string): void {
    s.connectFrom = '';
    status.textContent = message;
  }

  function commitMove(): void {
    const out = [...s.live].map(([id, p]) => ({ id, x: Math.round(p.x), y: Math.round(p.y) }));
    s.live.clear();
    s.dirty.layout = true;
    schedule();
    if (out.length > 0) options.onMove?.(out);
  }

  function setMode(next: BoardMode | 'auto'): void {
    wantedMode = next;
    applyMode();
  }

  function resize(): void {
    s.size = { w: s.root.clientWidth, h: s.root.clientHeight };
    applyMode();
    s.dirty.view = true;
    schedule();
  }

  function focus(id: string): void {
    s.current = id;
    s.markVersion += 1;
    const card = s.byId.get(id);
    changeView(s.mode === 'board' && card ? reveal(s.view, card, s.size.w, s.size.h) : s.view);
    painter.drawCards();
    s.mounted.get(id)?.el.focus({ preventScroll: s.mode === 'board' });
  }

  const destroy = (): void => clearTimeout(settle);
  return { changeView, setMode, resize, select, focus, activate, startConnect, stopConnect, commitMove, destroy };
}
