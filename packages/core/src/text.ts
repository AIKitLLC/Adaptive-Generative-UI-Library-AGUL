// Small string helpers that run in linear time on untrusted input (specs, server URLs, API values).
// Why: a regex such as `/\/+$/` backtracks on each run of slashes, so `a` + 100k slashes + `b` takes seconds.

/** Removes every trailing `/`, like `text.replace(/\/+$/, '')`, in linear time. */
export function trimTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 47) end -= 1;
  return end === text.length ? text : text.slice(0, end);
}

/**
 * `{name}` placeholders in an API path or server URL. Why `[^{}]`: with `[^}]` each `{` re-scans up to
 * the next `}`, which is quadratic on `{{{{…`; a parameter name never holds a brace.
 * Use it only with `replace` or `matchAll`: `test`/`exec` would leave `lastIndex` set, and `matchAll`
 * copies it, so a later caller would skip parameters.
 */
export const PATH_PARAM = /\{([^{}]+)\}/g;

const isLineTerminator = (code: number) => code === 10 || code === 13 || code === 0x2028 || code === 0x2029;

/** Index just after the last line terminator (`\n`, `\r`, U+2028, U+2029), or 0: where a regex `.` run can start. */
export function afterLastLineBreak(text: string): number {
  let at = text.length;
  while (at > 0 && !isLineTerminator(text.charCodeAt(at - 1))) at -= 1;
  return at;
}

/**
 * Whether `text` matches `/\.(ext)(\?.*)?$/i` in linear time (that regex re-scans to the end from each
 * extension). `endsWithExtension` is the extension part anchored at the end, like `/\.(png|gif)$/i`;
 * its extensions must be at most 5 characters with the dot.
 */
export function hasFileExtension(text: string, endsWithExtension: RegExp): boolean {
  const tail = text.slice(afterLastLineBreak(text));
  if (endsWithExtension.test(tail)) return true;
  for (let query = tail.indexOf('?'); query >= 0; query = tail.indexOf('?', query + 1)) {
    if (endsWithExtension.test(tail.slice(Math.max(0, query - 5), query))) return true;
  }
  return false;
}

/**
 * Cuts the path at its first `/:param`, like `.replace(/\/:.+$/, '')` but in linear time (that regex re-scans
 * to the end from every `/:`). The cut needs one character after `/:` and no line break after it.
 */
export function cutAtFirstParam(path: string): string {
  const at = path.indexOf('/:', afterLastLineBreak(path));
  return at >= 0 && at + 2 < path.length ? path.slice(0, at) : path;
}
