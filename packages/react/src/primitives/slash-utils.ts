export interface SlashCommandItem {
  readonly id: string;
  readonly command: string;
  readonly label: string;
  readonly description?: string;
  readonly keywords?: readonly string[];
  readonly shortcut?: string;
  readonly disabled?: boolean;
}

export const DEFAULT_MAX_VISIBLE = 8;
const MAX_QUERY_CHARS = 64;

function normalizeQuery(raw: string): string {
  let clean = '';
  const limit = Math.min(raw.length, MAX_QUERY_CHARS);
  for (let i = 0; i < limit; i += 1) {
    const c = raw.charCodeAt(i);
    if (c >= 0x20 && c !== 0x7f) clean += raw[i]!;
  }
  clean = clean.trim().toLowerCase();
  return clean.startsWith('/') ? clean.slice(1) : clean;
}

/**
 * Deterministic, zero-ReDoS O(N) prefix-then-substring filter for slash commands.
 * Ranks exact command prefix matches ahead of label/keyword substring matches and bounds output.
 */
export function filterSlashCommands(
  items: readonly SlashCommandItem[],
  query: string,
  maxVisible = DEFAULT_MAX_VISIBLE,
): SlashCommandItem[] {
  const cap = Math.max(1, Math.floor(maxVisible));
  const needle = normalizeQuery(query);
  if (needle.length === 0) {
    return items.slice(0, cap);
  }

  const prefixHits: SlashCommandItem[] = [];
  const subHits: SlashCommandItem[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const cmd = item.command.toLowerCase().replace(/^\//, '');
    const lbl = item.label.toLowerCase();
    if (cmd.startsWith(needle) || lbl.startsWith(needle)) {
      prefixHits.push(item);
      if (prefixHits.length >= cap) return prefixHits;
      continue;
    }
    if (subHits.length < cap) {
      const desc = item.description?.toLowerCase() ?? '';
      let matched = cmd.includes(needle) || lbl.includes(needle) || desc.includes(needle);
      if (!matched && item.keywords) {
        for (let k = 0; k < item.keywords.length; k += 1) {
          if (item.keywords[k]!.toLowerCase().includes(needle)) {
            matched = true;
            break;
          }
        }
      }
      if (matched) subHits.push(item);
    }
  }

  const out = prefixHits.slice();
  for (let i = 0; i < subHits.length && out.length < cap; i += 1) {
    out.push(subHits[i]!);
  }
  return out;
}

/** Finds the next non-disabled option index wrapping in `direction` (`1` or `-1`), or `-1` if all disabled. */
export function nextEnabledSlashIndex(
  items: readonly SlashCommandItem[],
  from: number,
  direction: 1 | -1,
): number {
  const len = items.length;
  if (len === 0) return -1;
  for (let step = 1; step <= len; step += 1) {
    const idx = ((from + direction * step) % len + len) % len;
    if (!items[idx]!.disabled) return idx;
  }
  return -1;
}
