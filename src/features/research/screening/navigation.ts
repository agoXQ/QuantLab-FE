import type { Completed, Session, Snapshot } from './session';

type ScreenVisit = Session & {
  userId: number | null;
  source: string;
  key: string;
  last: Completed;
  draft: Snapshot;
  page: number;
  savedBatch?: number;
};

// Keep one visit in this tab. Browser Back resolves by history key, explicit links by run ID.
let latest: ScreenVisit | undefined;
const listeners = new Set<() => void>();

export function subscribeScreen(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

export function remember(visit: ScreenVisit) {
  latest = visit;
  listeners.forEach((notify) => notify());
}

export function clearScreen() {
  latest = undefined;
  listeners.forEach((notify) => notify());
}

export function recall(userId: number | null, source: string, runId?: string, key?: string) {
  if (!latest || latest.userId !== userId || latest.source !== source) return;
  if (latest.last.runId === runId || latest.key === key) return latest;
}
