const CSS = `
.agul-board{position:relative;overflow:hidden;touch-action:none;outline:none;background:var(--agul-board-bg,Canvas);color:var(--agul-board-fg,CanvasText);user-select:none;-webkit-user-select:none}
.agul-board-world{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0}
.agul-board-edges{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none}
.agul-board-edges path{fill:none;stroke:var(--agul-board-line,GrayText);stroke-width:2;vector-effect:non-scaling-stroke}
.agul-board-edges path[data-kind=reference]{stroke-dasharray:6 5;stroke:var(--agul-board-accent,Highlight)}
.agul-board-group{position:absolute;box-sizing:border-box;border:2px dashed var(--agul-board-line,GrayText);border-radius:14px;pointer-events:none}
.agul-board-group>span{position:absolute;left:8px;top:-1.6em;font-weight:600}
.agul-board-card{position:absolute;left:0;top:0;box-sizing:border-box;overflow:hidden;cursor:grab;contain:layout paint style;border:1px solid var(--agul-board-line,GrayText);border-radius:10px;background:var(--agul-board-card,Canvas)}
.agul-board-card:focus-visible,.agul-board-card[aria-selected=true]{outline:3px solid var(--agul-board-accent,Highlight);outline-offset:1px}
.agul-board-card[data-dragging]{cursor:grabbing;z-index:2}
.agul-board-status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.agul-board[data-mode=list]{touch-action:auto;overflow:auto;user-select:auto;-webkit-user-select:auto}
.agul-board[data-mode=list] .agul-board-world{position:static;width:auto;height:auto;transform:none!important;display:grid;gap:12px;padding:12px}
.agul-board[data-mode=list] .agul-board-card{position:relative;transform:none!important;width:auto!important;height:auto!important;min-height:44px;cursor:default;content-visibility:auto;contain-intrinsic-size:auto 200px}
.agul-board[data-mode=list] :is(.agul-board-edges,.agul-board-group){display:none}
`;

export function ensureStyles(doc: Document): void {
  if (doc.getElementById('agul-board-css')) return;
  const el = doc.createElement('style');
  el.id = 'agul-board-css';
  el.textContent = CSS;
  doc.head.append(el);
}
