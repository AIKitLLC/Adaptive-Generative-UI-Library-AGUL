# @aikitstudio/agul-canvas

A board of cards for the browser, with no framework. Cards can be dragged, connected and grouped; the board pans, zooms, works from the keyboard and turns into a list on narrow screens.

```ts
import { createBoard } from '@aikitstudio/agul-canvas';

const board = createBoard(host, {
  label: 'Ideas',
  renderCard: (card, el) => { el.textContent = card.label; },
  onMove: (moved) => save(moved),
  onConnect: (from, to) => addEdge(from, to),
});
board.setData({ cards, edges, groups });
```

The board draws the data it is given and reports what the user did. It never changes the data itself: apply the change and call `setData` again. Pass a new object for a card to redraw it, or the same object to leave it alone.

| Key | Action |
|---|---|
| Arrows | Go to the nearest card in that direction |
| Shift + arrows | Go there and add that card to the selection |
| Alt + arrows | Move the selected cards (add Shift for larger steps) |
| Enter | Open the card, or finish a connection |
| Space | Add the card to the selection, or remove it. The keyboard stays on the card |
| C | Start a connection |
| Delete | Report the selected cards to `onDelete` |
| + / - / 0 | Zoom in, zoom out, show everything |
| Escape | Cancel a connection or clear the selection |

Colours come from `--agul-board-bg`, `-fg`, `-card`, `-line` and `-accent`. Without them the board follows the system colours.
