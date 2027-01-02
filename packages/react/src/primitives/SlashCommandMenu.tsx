import React from 'react';
import {
  DEFAULT_MAX_VISIBLE,
  filterSlashCommands,
  nextEnabledSlashIndex,
  type SlashCommandItem,
} from './slash-utils.js';
import { ensurePrimitiveStyles } from './styles.js';

export interface SlashCommandMenuClassNames {
  root?: string;
  option?: string;
  optionActive?: string;
  command?: string;
  label?: string;
  description?: string;
  shortcut?: string;
  empty?: string;
}

export interface SlashCommandMenuProps {
  items: readonly SlashCommandItem[];
  query: string;
  open: boolean;
  onSelect: (item: SlashCommandItem) => void;
  onClose?: () => void;
  /** Maximum visible filtered results (default: 8). */
  maxVisible?: number;
  /** Controlled active option index; when omitted, managed internally with keyboard navigation. */
  activeIndex?: number;
  onActiveIndexChange?: (index: number) => void;
  id?: string;
  ariaLabel?: string;
  emptyText?: string;
  className?: string;
  classNames?: SlashCommandMenuClassNames;
  style?: React.CSSProperties;
}

const LISTBOX_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: 4,
  borderRadius: 8,
  border: '1px solid var(--agul-border, #cbd5e1)',
  background: 'var(--agul-bg, #ffffff)',
  color: 'var(--agul-text, #0f172a)',
  maxHeight: 280,
  overflowY: 'auto',
};

const OPTION_BASE_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  padding: '6px 10px',
  borderRadius: 6,
  cursor: 'pointer',
  fontSize: 13,
  color: 'var(--agul-text, #0f172a)',
  background: 'transparent',
};

const OPTION_ACTIVE_STYLE: React.CSSProperties = {
  ...OPTION_BASE_STYLE,
  background: 'var(--agul-accent-soft, #e8f0fe)',
  outline: '1px solid var(--agul-accent, #1668dc)',
};

const OPTION_DISABLED_STYLE: React.CSSProperties = {
  ...OPTION_BASE_STYLE,
  opacity: 0.55,
  cursor: 'not-allowed',
};

const CMD_STYLE: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontWeight: 600,
  color: 'var(--agul-accent, #1668dc)',
};

const MUTED_STYLE: React.CSSProperties = {
  fontSize: 12,
  color: 'var(--agul-text-muted, #475569)',
};

const cx = (a?: string, b?: string) => (a && b ? `${a} ${b}` : a || b);

/**
 * Zero-`antd` accessible slash-command palette (`S09`) with zero-ReDoS bounded filtering,
 * `role="listbox"` / `role="option"` / `aria-activedescendant`, Arrow/Home/End/Enter/Escape keyboard
 * navigation, and WCAG 2.2 AA `--agul-*` theme tokens.
 */
export const SlashCommandMenu = React.memo(function SlashCommandMenu({
  items,
  query,
  open,
  onSelect,
  onClose,
  maxVisible = DEFAULT_MAX_VISIBLE,
  activeIndex: controlledIndex,
  onActiveIndexChange,
  id = 'agul-slash-menu',
  ariaLabel = 'Slash commands',
  emptyText = 'No matching commands',
  className,
  classNames,
  style,
}: SlashCommandMenuProps) {
  React.useEffect(ensurePrimitiveStyles, []);

  const filtered = React.useMemo(() => filterSlashCommands(items, query, maxVisible), [items, query, maxVisible]);
  const firstEnabled = React.useMemo(() => filtered.findIndex((i) => !i.disabled), [filtered]);

  const [uncontrolled, setUncontrolled] = React.useState<{ key: string; idx: number }>({
    key: query,
    idx: firstEnabled,
  });

  const activeIdx =
    controlledIndex !== undefined
      ? controlledIndex
      : uncontrolled.key === query
        ? uncontrolled.idx >= 0 && uncontrolled.idx < filtered.length && !filtered[uncontrolled.idx]!.disabled
          ? uncontrolled.idx
          : firstEnabled
        : firstEnabled;

  const setActive = React.useCallback(
    (next: number) => {
      if (controlledIndex === undefined) setUncontrolled({ key: query, idx: next });
      onActiveIndexChange?.(next);
    },
    [controlledIndex, query, onActiveIndexChange],
  );

  if (!open) return null;

  const activeOptionId = activeIdx >= 0 && activeIdx < filtered.length ? `${id}-opt-${filtered[activeIdx]!.id}` : undefined;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose?.();
      return;
    }
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(nextEnabledSlashIndex(filtered, activeIdx, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(nextEnabledSlashIndex(filtered, activeIdx < 0 ? 0 : activeIdx, -1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(nextEnabledSlashIndex(filtered, -1, 1));
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(nextEnabledSlashIndex(filtered, filtered.length, -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = activeIdx >= 0 ? filtered[activeIdx] : undefined;
      if (target && !target.disabled) onSelect(target);
    }
  };

  return (
    <div
      id={id}
      role="listbox"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-activedescendant={activeOptionId}
      data-testid="agul-slash-menu"
      className={cx(className, classNames?.root)}
      style={{ ...LISTBOX_STYLE, ...style }}
      onKeyDown={handleKeyDown}
    >
      {filtered.length === 0 ? (
        <div data-testid="agul-slash-empty" className={classNames?.empty} style={{ ...MUTED_STYLE, padding: '6px 10px' }}>
          {emptyText}
        </div>
      ) : (
        filtered.map((item, idx) => {
          const isActive = idx === activeIdx && !item.disabled;
          const optId = `${id}-opt-${item.id}`;
          const cmdText = item.command.startsWith('/') ? item.command : `/${item.command}`;
          return (
            <div
              key={item.id}
              id={optId}
              role="option"
              aria-selected={isActive}
              aria-disabled={item.disabled || undefined}
              data-testid={`agul-slash-option-${item.id}`}
              className={cx(classNames?.option, isActive ? classNames?.optionActive : undefined)}
              style={item.disabled ? OPTION_DISABLED_STYLE : isActive ? OPTION_ACTIVE_STYLE : OPTION_BASE_STYLE}
              onMouseEnter={() => {
                if (!item.disabled) setActive(idx);
              }}
              onClick={() => {
                if (!item.disabled) onSelect(item);
              }}
            >
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span className={classNames?.command} style={CMD_STYLE}>
                    {cmdText}
                  </span>
                  <span className={classNames?.label}>{item.label}</span>
                </span>
                {item.description && (
                  <span className={classNames?.description} style={MUTED_STYLE}>
                    {item.description}
                  </span>
                )}
              </span>
              {item.shortcut && (
                <span className={classNames?.shortcut} style={MUTED_STYLE}>
                  {item.shortcut}
                </span>
              )}
            </div>
          );
        })
      )}
    </div>
  );
});
