import React from 'react';

/** True once `expiresAt` (an ISO time) has passed; re-renders at that moment so the card can close itself. */
export function useExpired(expiresAt: string | undefined): boolean {
  const end = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!Number.isFinite(end) || end <= now) return;
    // setTimeout overflows past about 24.8 days, so wake up at most that far ahead and check again
    const timer = setTimeout(() => setNow(Date.now()), Math.min(end - now + 50, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [end, now]);
  return Number.isFinite(end) && now >= end;
}
