import { useEffect, useMemo, useReducer } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button } from 'antd';
import { formulaApi } from '@/api/formula';
import { ApiError } from '@/api/client';
import { useTokenStore } from '@/store/auth';
import {
  applyLocalChange,
  draftKey,
  entry,
  legacyKey,
  readFormulas,
  seedFormulas,
  sourceName,
  storageKey,
  type Entry,
  type LocalChange,
} from '@/store/formula';
import { formulaProfileLabel } from '@/dsl/profile';
import { RULE_TYPE_MAP, type RuleType } from '@/dsl/ruleTypes';
import { uniqueKey } from './hub';

const changed = 'quantlab-formula-change';
// Access localStorage inside the reader so browsers denying access also get a recoverable result.
const reader = { getItem: (key: string) => window.localStorage.getItem(key) };

export function useLocalFormulas(uid: number) {
  const [revision, reload] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    const receive = (e: StorageEvent) => {
      if (!e.key || e.key === legacyKey || e.key === draftKey(uid)) reload();
    };
    window.addEventListener('storage', receive);
    window.addEventListener(changed, reload);
    window.addEventListener('pageshow', reload);
    return () => {
      window.removeEventListener('storage', receive);
      window.removeEventListener(changed, reload);
      window.removeEventListener('pageshow', reload);
    };
  }, [uid]);
  const data = useMemo(() => readFormulas(reader, uid), [uid, revision]);
  return { ...data, reload };
}

export function LocalErrors({ local }: { local: ReturnType<typeof useLocalFormulas> }) {
  return (
    <>
      {local.errors.map((name) => (
        <Alert
          key={name}
          type="warning"
          showIcon
          title={name + '公式读取失败，已保留原数据'}
          action={
            <Button onClick={local.reload} aria-label={'重试读取' + name}>
              重试
            </Button>
          }
        />
      ))}
    </>
  );
}

export function requireAccount(uid: number) {
  if (!uid || useTokenStore.getState().userId !== uid) throw new Error('账号已切换，请重新打开公式库');
}

export async function writeLocal(uid: number, change: LocalChange) {
  // Each fallback write runs synchronously in a single event-loop turn.
  const commit = () => {
    requireAccount(uid);
    try {
      applyLocalChange(localStorage, uid, change);
    } catch (e) {
      if (e instanceof SyntaxError || e instanceof DOMException)
        throw new Error('本地公式写入失败，请检查浏览器存储后重试');
      throw e;
    } finally {
      window.dispatchEvent(new Event(changed));
    }
  };
  if (navigator.locks) await navigator.locks.request(storageKey(change, uid), commit);
  else commit();
}

export async function stashOnFailure(
  uid: number,
  data: Parameters<typeof formulaApi.createSaved>[0],
  error: unknown,
) {
  if (!(error instanceof ApiError) || (error.status !== 0 && error.status < 500)) throw error;
  const now = Date.now();
  await writeLocal(uid, {
    append: {
      ...data,
      description: data.description ?? '',
      id: 'temp-' + uniqueKey(),
      visibility: 1,
      created_at: now,
      updated_at: now,
    },
  });
  return '公式已暂存到本机。请在“我的公式”核对云端结果后再重试。';
}

export function useFormulaChoices(type?: RuleType, enabled = true) {
  const uid = useTokenStore((s) => s.userId) ?? 0;
  const active = enabled && !!uid;
  const local = useLocalFormulas(uid);
  const remote = useQuery({
    queryKey: type ? ['saved-formulas', 'mine', uid, type] : ['saved-formulas', 'mine', uid],
    queryFn: () => formulaApi.listMine(type),
    enabled: active,
    retry: false,
  });
  const rows = useMemo(
    () =>
      active
        ? [
            ...local.rows,
            ...(remote.isError ? [] : (remote.data ?? [])).map((f) => entry(f, 'cloud', uid)),
            ...seedFormulas.map((f) => entry(f, 'example', uid)),
          ].filter(
            (f) =>
              (!type || f.rule_type === type) &&
              Object.hasOwn(RULE_TYPE_MAP, f.rule_type) &&
              !!f.expression.trim() &&
              !f.validation_error,
          )
        : [],
    [active, local.rows, remote.data, remote.isError, type, uid],
  );
  const options = useMemo(() => {
    const bySource = new Map<string, { label: string; value: string; title: string }[]>();
    for (const f of rows) {
      const source = sourceName(f);
      const items = bySource.get(source) ?? [];
      items.push({
        label: f.name + ' · ' + source + ' · ' + RULE_TYPE_MAP[f.rule_type].label + ' · ' + f.expression,
        value: f.key,
        title:
          source + ' · ' + f.name + ' · ' + formulaProfileLabel(f.formula_profile) + ' · ' + f.expression,
      });
      bySource.set(source, items);
    }
    return Array.from(bySource, ([label, options]) => ({ label, options }));
  }, [rows]);
  const notices = active && (
    <>
      <LocalErrors local={local} />
      {remote.isLoading && <small role="status">正在加载云端公式…</small>}
      {remote.isError && (
        <Alert
          type="warning"
          title={
            remote.error instanceof ApiError && [401, 403].includes(remote.error.status)
              ? '无权读取云端公式'
              : '云端公式加载失败'
          }
          action={<Button onClick={() => void remote.refetch()}>重试</Button>}
        />
      )}
    </>
  );
  return { rows, options, notices };
}

export function currentFormula(rows: Entry[], picked: Entry | undefined, uid: number) {
  requireAccount(uid);
  if (!picked) throw new Error('请重新选择公式');
  const source =
    picked.source === 'draft' || picked.source === 'shared' ? readFormulas(reader, uid).rows : rows;
  const fresh = source.find((f) => f.key === picked.key);
  if (
    !fresh ||
    fresh.expression !== picked.expression ||
    fresh.rule_type !== picked.rule_type ||
    fresh.validation_error ||
    fresh.formula_profile !== picked.formula_profile
  )
    throw new Error('公式已变化，请重新选择');
  return fresh.expression;
}
