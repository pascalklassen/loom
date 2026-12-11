// Which Sessions' Waiting cards this page has on screen, for presence
// (docs/decisions/notifications.md): a Device showing a Session gets no push
// for it. A Chat view (main, beside or a workspace's) and each Session on Needs
// you register while mounted.

import { useEffect } from "react";

const counts = new Map<string, number>();
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

export const showingSessions = {
  current: (): string[] => [...counts.keys()],
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Counts the Session as on screen while the calling component is mounted. */
export function useShowingSession(sessionId: string | undefined): void {
  useEffect(() => {
    if (!sessionId) return;
    counts.set(sessionId, (counts.get(sessionId) ?? 0) + 1);
    if (counts.get(sessionId) === 1) changed();
    return () => {
      const left = (counts.get(sessionId) ?? 1) - 1;
      if (left > 0) {
        counts.set(sessionId, left);
        return;
      }
      counts.delete(sessionId);
      changed();
    };
  }, [sessionId]);
}
