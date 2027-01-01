import type { Rect, View } from './geometry.js';

export interface BoardCard extends Rect {
  readonly id: string;
  /** Spoken name of the card. */
  readonly label: string;
}
export interface BoardEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly kind?: string;
}
export interface BoardGroup {
  readonly id: string;
  readonly title: string;
  readonly cardIds: readonly string[];
}
export interface BoardData<C extends BoardCard = BoardCard> {
  readonly cards: readonly C[];
  readonly edges: readonly BoardEdge[];
  readonly groups: readonly BoardGroup[];
}
export type BoardMode = 'board' | 'list';

export interface BoardOptions<C extends BoardCard> {
  /** Fills a card. Called when a card first appears and when its object changes. */
  readonly renderCard: (card: C, el: HTMLElement) => void;
  readonly label: string;
  readonly view?: View;
  /** 'auto' shows the list when the board is narrower than `listBelow`. */
  readonly mode?: BoardMode | 'auto';
  readonly listBelow?: number;
  readonly onMove?: (moved: readonly { id: string; x: number; y: number }[]) => void;
  readonly onSelect?: (ids: readonly string[]) => void;
  readonly onOpen?: (id: string) => void;
  readonly onConnect?: (from: string, to: string) => void;
  readonly onDelete?: (ids: readonly string[]) => void;
  /** Called after panning or zooming settles. */
  readonly onView?: (view: View) => void;
  /** Words for a screen reader, in the language of the page. */
  readonly say?: { connecting?: (label: string) => string; cancelled?: string; connected?: (labels: readonly string[]) => string };
}

export interface Board<C extends BoardCard = BoardCard> {
  readonly element: HTMLElement;
  setData(data: BoardData<C>): void;
  setMode(mode: BoardMode | 'auto'): void;
  getMode(): BoardMode;
  getView(): View;
  setView(view: View): void;
  zoomBy(factor: number): void;
  fit(): void;
  getSelection(): readonly string[];
  select(ids: readonly string[], focus?: boolean): void;
  /** The next card activated is connected from this one. */
  startConnect(id: string): void;
  destroy(): void;
}
