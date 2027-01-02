const ID = 'agul-primitives-styles';
const CSS =
  '.agul-xp-fill{transition:width 180ms ease}' +
  '@keyframes agul-pulse{0%,80%,100%{opacity:.3}40%{opacity:1}}' +
  '.agul-typing,.agul-ma,.agul-ma-br,.agul-att,.agul-chips-l{display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px}' +
  '.agul-chips-l,.agul-att{display:flex}.agul-att{margin-bottom:6px}.agul-ma{gap:4px;margin-top:2px}' +
  '.agul-typing-dot{width:6px;height:6px;border-radius:50%;background:currentColor;animation:agul-pulse 1.2s infinite ease-in-out}' +
  '.agul-typing-dot:nth-child(2){animation-delay:.2s}.agul-typing-dot:nth-child(3){animation-delay:.4s}' +
  '.agul-chips,.agul-tc-ol{display:flex;flex-direction:column;gap:6px}.agul-tc-ol{list-style:none;margin:0;padding:0}.agul-tc-li{display:flex;gap:8px}' +
  '.agul-chips-t,.agul-chip-d,.agul-tc-h,.agul-tc-b,.agul-ma-b,.agul-ma-br{color:var(--agul-text-muted,#475569)}' +
  '.agul-chips-t,.agul-tc-h{font-size:12px;font-weight:600}.agul-chip-d,.agul-ma-b,.agul-ma-br{font-size:11px}' +
  '.agul-chip,.agul-att-c,.agul-tc{border:1px solid var(--agul-border,#cbd5e1);background:var(--agul-surface,#f8fafc);color:var(--agul-text,#0f172a);border-radius:8px;font-size:12px}' +
  '.agul-chip,.agul-att-c{display:inline-flex;align-items:center;gap:6px;padding:4px 10px}' +
  '.agul-chip{flex-direction:column;align-items:flex-start;gap:2px;cursor:pointer;text-align:left}.agul-chip:disabled{opacity:.6;cursor:not-allowed}' +
  '.agul-tc-h{width:100%;display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border:0;background:none;cursor:pointer}' +
  '.agul-tc-b{padding:0 10px 8px;white-space:pre-wrap}' +
  '.agul-tc-dot{width:7px;height:7px;border-radius:50%;background:var(--agul-accent,#1668dc);display:inline-block}' +
  '.agul-ma-b{padding:2px 7px;border-radius:6px;border:1px solid var(--agul-border,#cbd5e1);background:var(--agul-bg,#fff);cursor:pointer}' +
  '.agul-ma-ba{border-color:var(--agul-accent,#1668dc);background:var(--agul-accent-soft,#e8f0fe);color:var(--agul-text,#0f172a)}' +
  '.agul-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}' +
  '@media (prefers-reduced-motion: reduce){.agul-xp-fill,.agul-typing-dot,.agul-tc-dot{transition:none !important;animation:none !important;opacity:1}}';

/** Lazily injects shared reduced-motion & primitive styles once per document (0 runtime deps). */
export function ensurePrimitiveStyles(): void {
  if (typeof document === 'undefined' || !document.head || document.getElementById(ID)) return;
  const s = document.createElement('style');
  s.id = ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}
