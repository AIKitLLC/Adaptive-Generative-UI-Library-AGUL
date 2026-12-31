import { expect, test } from 'vite-plus/test';
import { edgePath, fitView, nearest, reveal, toWorld, visibleRect, zoomAt } from './geometry.js';

const box = (x: number, y: number) => ({ x, y, w: 100, h: 50 });

test('zoom keeps the point under the pointer still and stops at the limits', () => {
  const view = { x: 30, y: -20, zoom: 1.5 };
  const at = { x: 200, y: 120 };
  const before = toWorld(view, at);
  const after = toWorld(zoomAt(view, at, 1.7), at);
  expect(after.x).toBeCloseTo(before.x, 9);
  expect(after.y).toBeCloseTo(before.y, 9);
  expect(zoomAt(view, at, 1000).zoom).toBe(4);
  expect(zoomAt(view, at, 0.0001).zoom).toBe(0.1);
});

test('fit shows every card and never enlarges', () => {
  const cards = [box(-500, 0), box(900, 700)];
  const v = fitView(cards, 800, 600);
  for (const c of cards) {
    expect(c.x * v.zoom + v.x).toBeGreaterThanOrEqual(0);
    expect((c.x + c.w) * v.zoom + v.x).toBeLessThanOrEqual(800);
    expect((c.y + c.h) * v.zoom + v.y).toBeLessThanOrEqual(600);
  }
  expect(fitView([box(0, 0)], 800, 600).zoom).toBe(1);
  expect(fitView([], 800, 600)).toEqual({ x: 0, y: 0, zoom: 1 });
});

test('reveal moves only when the card is outside', () => {
  const view = { x: 0, y: 0, zoom: 1 };
  expect(reveal(view, box(100, 100), 800, 600)).toEqual(view);
  expect(reveal(view, box(-50, 100), 800, 600)).toEqual({ x: 74, y: 0, zoom: 1 });
  expect(reveal(view, box(750, 100), 800, 600).x).toBe(-74);
});

test('arrow keys prefer the card straight ahead', () => {
  const ahead = { ...box(300, 0), id: 'ahead' };
  const diagonal = { ...box(200, 200), id: 'diagonal' };
  expect(nearest(box(0, 0), [diagonal, ahead], 'right')?.id).toBe('ahead');
  expect(nearest(box(0, 0), [diagonal, ahead], 'down')?.id).toBe('diagonal');
  expect(nearest(box(0, 0), [diagonal, ahead], 'left')).toBeNull();
});

test('edges leave from the facing sides', () => {
  expect(edgePath(box(0, 0), box(300, 0))).toMatch(/^M100 25C.* 300 25$/);
  expect(edgePath(box(300, 0), box(0, 0))).toMatch(/^M300 25C.* 100 25$/);
  expect(edgePath(box(0, 0), box(0, 300))).toMatch(/^M50 50C.* 50 300$/);
});

test('the visible area grows as the view zooms out', () => {
  expect(visibleRect({ x: 0, y: 0, zoom: 0.5 }, 100, 100, 0)).toEqual({ x: -0, y: -0, w: 200, h: 200 });
});
