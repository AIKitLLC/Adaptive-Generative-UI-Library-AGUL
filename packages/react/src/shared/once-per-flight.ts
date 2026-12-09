// Shared by the CopilotKit and assistant-ui adapters, so neither entry point pulls in the other's code.
/**
 * Wraps an async function so a call made while one is still running is dropped. Why: a double click
 * or Enter pressed twice would send the same form to the agent twice. After a successful run every
 * later call is dropped too; a failed run can be retried. Returns whether it ran.
 */
export function oncePerFlight<A extends unknown[]>(run: (...args: A) => Promise<void>): (...args: A) => Promise<boolean> {
  let running = false;
  let answered = false;
  return async (...args: A) => {
    // why sticky after success: CopilotKit shares one `respond` across the hook, so a click after the
    // answer went out, before `status` turns complete, could answer the next parallel call instead;
    // in assistant-ui a second answer to the same part would be refused or overwrite the first
    if (running || answered) return false;
    running = true;
    try {
      await run(...args);
      answered = true;
      return true;
    } finally {
      running = false;
    }
  };
}
