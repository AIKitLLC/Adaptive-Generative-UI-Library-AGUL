export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Rect extends Point {
  readonly w: number;
  readonly h: number;
}
/** Screen = world * zoom + (x, y). */
export interface View extends Point {
  readonly zoom: number;
}
export type Direction = 'left' | 'right' | 'up' | 'down';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export const toWorld = (view: View, p: Point): Point => ({
  x: (p.x - view.x) / view.zoom,
  y: (p.y - view.y) / view.zoom,
});

/** Zooms while the world point under `at` (screen pixels) stays where it is. */
export function zoomAt(view: View, at: Point, factor: number): View {
  const zoom = clampZoom(view.zoom * factor);
  const world = toWorld(view, at);
  return { x: at.x - world.x * zoom, y: at.y - world.y * zoom, zoom };
}

export function bounds(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function fitView(rects: readonly Rect[], width: number, height: number, pad = 40): View {
  const b = bounds(rects);
  if (!b || width <= 0 || height <= 0) return { x: 0, y: 0, zoom: 1 };
  const zoom = clampZoom(Math.min((width - pad * 2) / b.w, (height - pad * 2) / b.h, 1));
  return { x: (width - b.w * zoom) / 2 - b.x * zoom, y: (height - b.h * zoom) / 2 - b.y * zoom, zoom };
}

/** Moves the view just enough to show the rectangle. */
export function reveal(view: View, r: Rect, width: number, height: number, pad = 24): View {
  const shift = (start: number, size: number, room: number): number => {
    if (start < pad) return pad - start;
    const over = start + size - (room - pad);
    return over > 0 ? -Math.min(over, start - pad) : 0;
  };
  return {
    x: view.x + shift(r.x * view.zoom + view.x, r.w * view.zoom, width),
    y: view.y + shift(r.y * view.zoom + view.y, r.h * view.zoom, height),
    zoom: view.zoom,
  };
}

/** The part of the world on screen, grown by a margin so cards mount before they appear. */
export function visibleRect(view: View, width: number, height: number, margin = 300): Rect {
  const at = toWorld(view, { x: -margin, y: -margin });
  return { x: at.x, y: at.y, w: (width + margin * 2) / view.zoom, h: (height + margin * 2) / view.zoom };
}

export const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Card an arrow key goes to: in that direction, preferring one straight ahead. */
export function nearest<T extends Rect>(from: Rect, others: readonly T[], direction: Direction): T | null {
  const cx = from.x + from.w / 2;
  const cy = from.y + from.h / 2;
  let best: T | null = null;
  let bestScore = Infinity;
  for (const o of others) {
    const dx = o.x + o.w / 2 - cx;
    const dy = o.y + o.h / 2 - cy;
    const across = direction === 'left' || direction === 'right';
    const ahead = across ? (direction === 'right' ? dx : -dx) : direction === 'down' ? dy : -dy;
    if (ahead <= 1) continue;
    const score = ahead + Math.abs(across ? dy : dx) * 2;
    if (score < bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}

/** Curve between the facing sides of two cards. */
export function edgePath(a: Rect, b: Rect): string {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    const s = dx >= 0 ? 1 : -1;
    const x0 = s > 0 ? a.x + a.w : a.x;
    const x1 = s > 0 ? b.x : b.x + b.w;
    const y0 = a.y + a.h / 2;
    const y1 = b.y + b.h / 2;
    const bend = s * Math.max(24, Math.abs(x1 - x0) / 2);
    return `M${x0} ${y0}C${x0 + bend} ${y0} ${x1 - bend} ${y1} ${x1} ${y1}`;
  }
  const s = dy >= 0 ? 1 : -1;
  const x0 = a.x + a.w / 2;
  const x1 = b.x + b.w / 2;
  const y0 = s > 0 ? a.y + a.h : a.y;
  const y1 = s > 0 ? b.y : b.y + b.h;
  const bend = s * Math.max(24, Math.abs(y1 - y0) / 2);
  return `M${x0} ${y0}C${x0} ${y0 + bend} ${x1} ${y1 - bend} ${x1} ${y1}`;
}
