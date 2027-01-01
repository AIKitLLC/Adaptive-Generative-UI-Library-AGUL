// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { createBoard, type Board, type BoardCard, type BoardOptions } from './index.js';

const frame = () => new Promise((r) => setTimeout(r, 40));
const card = (id: string, x: number, y: number): BoardCard => ({ id, x, y, w: 100, h: 60, label: `Card ${id}` });
const cards = [card('a', 0, 0), card('b', 200, 0), card('c', 0, 200), card('far', 90000, 0)];
let host: HTMLElement;
let board: Board;
let log: unknown[][];

async function setup(extra: Partial<BoardOptions<BoardCard>> = {}) {
  document.body.replaceChildren();
  host = document.createElement('div');
  document.body.append(host);
  for (const [k, v] of [['clientWidth', 800], ['clientHeight', 600]] as const) {
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
  }
  log = [];
  const note = (name: string) => (...args: unknown[]) => void log.push([name, ...args]);
  board = createBoard(host, {
    label: 'Ideas', mode: 'board', renderCard: (c, el) => { el.textContent = c.label; log.push(['render', c.id]); },
    onMove: note('move'), onOpen: note('open'), onConnect: note('connect'), onDelete: note('delete'), ...extra,
  });
  board.setData({ cards, edges: [{ id: 'e', from: 'a', to: 'b', kind: 'reference' }], groups: [{ id: 'g', title: 'Mood', cardIds: ['a', 'b'] }] });
  await frame();
}
const el = (id: string) => host.querySelector<HTMLElement>(`[data-id=${id}]`);
const key = (id: string, k: string, extra: KeyboardEventInit = {}) =>
  el(id)?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
const pointer = (target: Element, type: string, x: number, y: number, pointerId = 1) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId, button: 0 }));
const calls = (name: string) => log.filter((l) => l[0] === name).map((l) => l.slice(1));

beforeEach(() => setup());
afterEach(() => board.destroy());

test('mounts only the cards near the screen, with names for a screen reader', () => {
  expect([...host.querySelectorAll('[role=option]')].map((e) => e.getAttribute('aria-label'))).toEqual(['Card a', 'Card b', 'Card c']);
  expect(host.querySelector('[role=listbox]')?.getAttribute('aria-label')).toBe('Ideas');
  expect(host.querySelectorAll('path').length).toBe(1);
  expect(host.querySelector('.agul-board-group')?.textContent).toBe('Mood');
  expect(host.querySelectorAll('[tabindex="0"]').length).toBe(1);
});

test('panning brings a far card in and drops the ones left behind', async () => {
  board.setView({ x: -89900, y: 0, zoom: 1 });
  await frame();
  expect(el('far')).not.toBeNull();
  expect(el('b')).toBeNull();
});

test('dragging reports one move on drop, scaled by the zoom', async () => {
  board.setView({ x: 0, y: 0, zoom: 0.5 });
  await frame();
  const a = el('a') as HTMLElement;
  const path = host.querySelector('path')?.getAttribute('d');
  pointer(a, 'pointerdown', 10, 10);
  pointer(a, 'pointermove', 30, 20);
  pointer(a, 'pointermove', 60, 35);
  await frame();
  expect(host.querySelector('path')?.getAttribute('d')).not.toBe(path);
  expect(calls('move')).toEqual([]);
  pointer(a, 'pointerup', 60, 35);
  expect(calls('move')).toEqual([[[{ id: 'a', x: 100, y: 50 }]]]);
  expect(calls('render').length).toBe(3);
});

test('a cancelled drag moves nothing', () => {
  const a = el('a') as HTMLElement;
  pointer(a, 'pointerdown', 10, 10);
  pointer(a, 'pointermove', 90, 90);
  pointer(a, 'pointercancel', 90, 90);
  expect(calls('move')).toEqual([]);
});

test('the whole board works from the keyboard', async () => {
  board.select(['a'], true);
  expect(document.activeElement).toBe(el('a'));
  key('a', 'ArrowRight');
  expect(board.getSelection()).toEqual(['b']);
  expect(document.activeElement).toBe(el('b'));
  key('b', 'ArrowDown', { altKey: true });
  expect(calls('move')).toEqual([[[{ id: 'b', x: 200, y: 10 }]]]);
  key('b', 'c');
  expect(host.querySelector('[role=status]')?.textContent).toMatch(/Connecting from Card b/);
  key('b', 'ArrowLeft');
  key('a', 'Enter');
  expect(calls('connect')).toEqual([['b', 'a']]);
  expect(calls('open')).toEqual([]);
  key('a', 'Enter');
  expect(calls('open')).toEqual([['a']]);
  key('a', 'Delete');
  expect(calls('delete')).toEqual([[['b']]]);
  key('a', '+');
  expect(board.getView().zoom).toBe(1.25);
});

test('keys typed in a field inside a card stay in the field', () => {
  const input = document.createElement('input');
  el('a')?.append(input);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
  expect(calls('delete')).toEqual([]);
});

test('list view holds every card and keeps keyboard order', async () => {
  board.setMode('list');
  await frame();
  expect(host.querySelectorAll('[role=option]').length).toBe(4);
  board.select(['c'], true);
  key('c', 'ArrowDown');
  expect(board.getSelection()).toEqual(['far']);
  pointer(el('a') as HTMLElement, 'pointerdown', 1, 1);
  pointer(el('a') as HTMLElement, 'pointermove', 90, 90);
  expect(calls('move')).toEqual([]);
});

test('a narrow board becomes a list by itself', async () => {
  board.destroy();
  await setup({ mode: 'auto', listBelow: 900 });
  expect(board.getMode()).toBe('list');
});

test('only a changed card is drawn again', async () => {
  log.length = 0;
  board.setData({ cards: [cards[0] as BoardCard, card('b', 210, 0)], edges: [], groups: [] });
  await frame();
  expect(calls('render')).toEqual([['b']]);
  expect(el('c')).toBeNull();
  expect(host.querySelectorAll('path').length).toBe(0);
});

test('several cards can be chosen from the keyboard, and the keyboard stays on the card', async () => {
  board.select(['b'], true);
  key('b', 'ArrowLeft', { shiftKey: true });
  expect(board.getSelection()).toEqual(['b', 'a']);
  key('a', 'ArrowDown', { shiftKey: true });
  expect(board.getSelection()).toEqual(['b', 'a', 'c']);
  key('c', ' ');
  expect(board.getSelection()).toEqual(['b', 'a']);
  expect(document.activeElement).toBe(el('c'));
  expect(el('c')?.tabIndex).toBe(0);
});

test('a plain click on one of several chosen cards chooses only that one', () => {
  board.select(['a', 'b']);
  pointer(el('a')!, 'pointerdown', 10, 10);
  pointer(el('a')!, 'pointerup', 10, 10);
  expect(board.getSelection()).toEqual(['a']);
  expect(document.activeElement).toBe(el('a'));
});

test('a card that stays is not moved in the page when another one leaves', async () => {
  board.select(['b'], true);
  const moved: string[] = [];
  const watch = new MutationObserver((all) => { for (const m of all) m.addedNodes.forEach((n) => moved.push((n as HTMLElement).dataset['id'] ?? '')); });
  watch.observe(el('b')!.parentElement!, { childList: true });
  board.setView({ x: -89900, y: 0, zoom: 1 });
  await frame();
  expect(el('a')).toBeNull();
  expect(moved).toEqual(['far']);
  expect(document.activeElement).toBe(el('b'));
  watch.disconnect();
});

test('a removed card hands the keyboard on and takes its line along', async () => {
  board.select(['a'], true);
  expect(el('b')?.getAttribute('aria-description')).toBe('Connected to Card a');
  board.setData({ cards: cards.slice(1), edges: [{ id: 'e', from: 'a', to: 'b' }], groups: [] });
  await frame();
  expect(document.activeElement).toBe(el('b'));
  expect(host.querySelectorAll('path').length).toBe(0);
  expect(el('b')?.hasAttribute('aria-description')).toBe(false);
});
