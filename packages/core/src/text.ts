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
 */
export const PATH_PARAM = /\{([^{}]+)\}/g;
