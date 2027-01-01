import type { Control } from './control.js';
import { nearest, type Direction, type Point } from './geometry.js';
import { cardIdAt, isControl, type State } from './state.js';
import type { BoardCard, BoardOptions } from './types.js';

const ARROWS: Readonly<Record<string, Direction>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};
const STEP: Readonly<Record<Direction, Point>> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};

export interface Zoom {
  by(factor: number): void;
  fit(): void;
}

export function listenKeys<C extends BoardCard>(s: State<C>, c: Control, zoom: Zoom, options: BoardOptions<C>): void {
  function moveByKey(direction: Direction, far: boolean): void {
    const ids = s.selected.length > 0 ? s.selected : [s.current];
    const by = far ? 50 : 10;
    for (const id of ids) {
      const c = s.byId.get(id);
      if (c) s.live.set(id, { x: c.x + STEP[direction].x * by, y: c.y + STEP[direction].y * by });
    }
    c.commitMove();
  }

  function goTo(direction: Direction, extend: boolean): void {
    const here = s.byId.get(s.current);
    let next: C | null | undefined;
    if (s.mode === 'list') {
      const i = s.data.cards.findIndex((c) => c.id === s.current);
      next = s.data.cards[i + (direction === 'down' || direction === 'right' ? 1 : -1)];
    } else if (here) {
      next = nearest(here, s.data.cards.filter((c) => c !== here), direction);
    }
    if (!next) return;
    // While connecting, the source stays selected and only the focus moves.
    if (s.connectFrom) c.focus(next.id);
    else c.select(extend ? [...s.selected.filter((id) => id !== next.id), next.id] : [next.id], true);
  }

  function boardKey(e: KeyboardEvent): boolean {
    if (e.key === '+' || e.key === '=') zoom.by(1.25);
    else if (e.key === '-') zoom.by(0.8);
    else if (e.key === '0') zoom.fit();
    else if (e.key === 'Escape') {
      if (s.connectFrom) c.stopConnect(options.say?.cancelled ?? 'Connecting cancelled.');
      else c.select([]);
    } else return false;
    return true;
  }

  function cardKey(e: KeyboardEvent, id: string): boolean {
    const direction = ARROWS[e.key];
    if (direction) {
      if (e.altKey && s.mode === 'board') moveByKey(direction, e.shiftKey);
      else goTo(direction, e.shiftKey);
    } else if (e.key === 'Enter') {
      if (s.connectFrom) c.activate(id, false);
      else options.onOpen?.(id);
    } else if (e.key === ' ') c.activate(id, true);
    else if (e.key.toLowerCase() === 'c' && options.onConnect) c.startConnect(id);
    else if (e.key === 'Delete' || e.key === 'Backspace') options.onDelete?.(s.selected.length > 0 ? s.selected : [id]);
    else return false;
    return true;
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (isControl(e.target) || e.ctrlKey || e.metaKey) return;
    const id = cardIdAt(e.target);
    if ((id && cardKey(e, id)) || boardKey(e)) e.preventDefault();
  }

  s.root.addEventListener('keydown', onKeyDown);
}
