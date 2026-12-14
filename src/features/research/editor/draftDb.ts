import { uniqueKey } from '../hub';
import type { FormulaProfile } from '@/dsl/profile';
export type Fields = { title: string; category: string; description: string; tags: string[]; change_log: string };
export type Receipt = {
  log?: string;
  intent?: string;
  intentLog?: string;
  published?: boolean;
  written?: boolean;
  strategyId?: number;
  versionId?: number;
  pending?: 'create' | 'update' | 'version' | 'publish';
  metadata?: string;
  content?: string;
};
export type Draft = {
  userId: number;
  draftId: string;
  strategyId: number;
  baseline: string;
  revision: number;
  epoch: number;
  updatedAt: number;
  fields: Fields;
  rules: Record<string, string>;
  profile: FormulaProfile;
  receipt?: Receipt;
  conflict?: boolean;
};
type Meta = { epoch: number; disabled: boolean };
export const transfer = new Map<string, Draft>();
const pending = (uid: number) => 'research-cleanup-' + uid;
function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function transaction<T>(fn: (drafts: IDBObjectStore, meta: IDBObjectStore) => Promise<T>) {
  const open = indexedDB.open('quantlab-research', 1);
  open.onupgradeneeded = () => {
    const drafts = open.result.createObjectStore('drafts', { keyPath: ['userId', 'draftId'] });
    drafts.createIndex('owner', 'userId');
    drafts.createIndex('recent', ['userId', 'updatedAt']);
    drafts.createIndex('strategy', ['userId', 'strategyId']);
    open.result.createObjectStore('meta');
  };
  const db = await request(open);
  try {
    const tx = db.transaction(['drafts', 'meta'], 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    const [value] = await Promise.all([fn(tx.objectStore('drafts'), tx.objectStore('meta')), done]);
    return value;
  } finally {
    db.close();
  }
}
async function readMeta(meta: IDBObjectStore, uid: number): Promise<Meta> {
  return (await request(meta.get(uid))) ?? { epoch: 0, disabled: false };
}
export async function preferences(uid: number) {
  if (localStorage.getItem(pending(uid))) await clearDrafts(uid);
  return transaction((_, m) => readMeta(m, uid));
}
export async function listDrafts(uid: number): Promise<Draft[]> {
  if (localStorage.getItem(pending(uid))) await clearDrafts(uid);
  return transaction(async (d) =>
    (await request<Draft[]>(d.index('owner').getAll(uid))).sort((a, b) => b.updatedAt - a.updatedAt),
  );
}
export function putDraft(input: Draft) {
  return transaction(async (d, m) => {
    const pref = await readMeta(m, input.userId);
    if (pref.disabled || pref.epoch !== input.epoch || localStorage.getItem(pending(input.userId)))
      throw Error('暂存已停用');
    const old: Draft | undefined = await request(d.get([input.userId, input.draftId]));
    const conflict = (old?.revision ?? 0) !== input.revision;
    const next = { ...input, updatedAt: Date.now(), revision: conflict ? 1 : input.revision + 1 };
    if (conflict) {
      next.draftId = uniqueKey();
      next.conflict = true;
    }
    await request(d.put(next));
    return next;
  });
}
export function removeDraft(row: Draft) {
  return transaction(async (d) => {
    const key = [row.userId, row.draftId];
    if ((await request(d.get(key)))?.revision === row.revision) await request(d.delete(key));
  });
}
export function toggleDrafts(uid: number, disabled: boolean) {
  return transaction(async (_, m) => request(m.put({ ...(await readMeta(m, uid)), disabled }, uid)));
}
export async function clearDrafts(uid: number) {
  transfer.clear();
  localStorage.setItem(pending(uid), '1');
  await transaction(async (d, m) => {
    const pref = await readMeta(m, uid);
    const keys = await request(d.index('owner').getAllKeys(uid));
    for (const k of keys) d.delete(k);
    m.put({ ...pref, epoch: pref.epoch + 1 }, uid);
  });
  localStorage.removeItem(pending(uid));
}
export const draftGuard = { dirty: false, cleared: 0 };
