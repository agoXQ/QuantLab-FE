import { uniqueKey } from '../hub';
import { useEffect, useRef, useState } from 'react';
import { App, Button, Switch, Space } from 'antd';
import { useBlocker, useNavigate, useSearchParams } from 'react-router-dom';
import { useTokenStore } from '@/store/auth';
import { TDX_DAILY_PROFILE } from '@/dsl/profile';
import {
  draftGuard,
  listDrafts,
  preferences,
  putDraft,
  removeDraft,
  toggleDrafts,
  transfer,
  type Draft,
  type Fields,
  type Receipt,
} from './draftDb';
export function useDraft(
  uid: number,
  sid: number,
  ready: boolean,
  base: string,
  serverVersion: number | undefined,
  restore: (d: Draft) => void,
) {
  const { modal, message } = App.useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // A blank entry is unique per workspace visit but survives a reload of this URL.
  const blank = params.get('blank') ?? '';
  const newId = !sid && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(blank) ? blank : undefined;
  const id = params.get('draft') ?? newId;
  const ref = useRef<Draft | null>(null);
  const epoch = useRef(0);
  const [disabled, setDisabled] = useState(false);
  const [dirty, dirtyState] = useState(false);
  const [note, setNote] = useState('尚无本机更改');
  const [blocked, setBlocked] = useState(false);
  const generation = useRef(0),
    persisted = useRef(0);
  const timer = useRef<number>(0),
    deadline = useRef<number>(0);
  const chain = useRef(Promise.resolve(true));
  const started = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const setDirty = (v: boolean) => {
    dirtyState(v);
    draftGuard.dirty = v;
  };
  const cancel = () => {
    clearTimeout(timer.current);
    clearTimeout(deadline.current);
    deadline.current = 0;
  };
  const fail = () => {
    setNote('未暂存，请保存版本或复制内容');
    return false;
  };
  const flush = () => {
    cancel();
    chain.current = chain.current
      .then(async () => {
        const d = ref.current,
          n = generation.current;
        if (!d || persisted.current === n) return true;
        if (disabled || useTokenStore.getState().userId !== uid) return fail();
        const next = await putDraft(d);
        if (ref.current?.draftId !== d.draftId) return false;
        ref.current = {
          ...next,
          ...ref.current,
          draftId: next.draftId,
          revision: next.revision,
          updatedAt: next.updatedAt,
          conflict: next.conflict,
        };
        persisted.current = n;
        if (next.conflict && !d.conflict) message.warning('检测到其他页面修改，已另存冲突副本');
        if (n === generation.current) {
          setDirty(false);
          setNote('已暂存到本机 ' + new Date().toLocaleTimeString());
          return true;
        }
        return false;
      })
      .catch(fail);
    return chain.current;
  };
  function change(fields: Fields, rules: Record<string, string>) {
    if (!ready || useTokenStore.getState().userId !== uid) return;
    const row = ref.current ?? {
      draftId: newId ?? uniqueKey(),
      userId: uid,
      strategyId: sid,
      epoch: epoch.current,
      revision: 0,
      baseline: base,
      updatedAt: 0,
      profile: TDX_DAILY_PROFILE,
    };
    ref.current = { ...row, fields: { ...fields }, rules };
    generation.current++;
    setDirty(true);
    setNote(disabled ? '本机暂存已关闭' : '有未暂存更改');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 600);
    if (!deadline.current) deadline.current = window.setTimeout(flush, 1500);
  }
  useEffect(() => {
    if (!ready || started.current) return;
    let alive = true;
    Promise.all([preferences(uid), listDrafts(uid)])
      .then(async ([pref, rows]) => {
        if (!alive) return;
        epoch.current = pref.epoch;
        started.current = true;
        setDisabled(pref.disabled);
        if (ref.current) {
          ref.current.epoch = pref.epoch;
          return;
        }
        const seed = id ? transfer.get(id) : undefined;
        const d =
          params.has('blank') && !newId
            ? undefined
            : (seed ?? rows.find((x) => (id ? x.draftId === id : x.strategyId === sid)));
        const fresh: Draft = {
          draftId: newId ?? uniqueKey(),
          userId: uid,
          strategyId: sid,
          epoch: pref.epoch,
          revision: 0,
          baseline: base,
          updatedAt: 0,
          profile: TDX_DAILY_PROFILE,
          fields: {} as Fields,
          rules: {},
        };
        ref.current = fresh;
        if (!d || d.userId !== uid || d.strategyId !== sid || d.profile !== TDX_DAILY_PROFILE) {
          if (id && !newId) setNote('找不到指定草稿，未加载其他内容');
          return;
        }
        const conflict =
          !!sid &&
          d.baseline !== base &&
          !d.receipt?.pending &&
          !(d.receipt?.written && d.receipt.versionId === serverVersion);
        const apply = () => {
          if (!alive || generation.current) return;
          ref.current = d;
          restore(d);
          setBlocked(conflict);
          setNote(conflict ? '远端版本已变化，请另存为新策略' : seed ? '仅当前页面保留' : '已恢复本机草稿');
          if (seed) {
            transfer.delete(id!);
            change(d.fields, d.rules);
          }
        };
        const shouldRestore = (id && !conflict) ||
          await modal.confirm({
            title: conflict ? '服务器版本已变化' : '发现本机草稿',
            content: (d.fields.title || '未命名策略') + ' · ' + new Date(d.updatedAt).toLocaleString(),
            okText: '恢复本机草稿',
            cancelText: sid ? '查看服务器版本' : '从空白开始',
          });
        if (shouldRestore) apply();
      })
      .catch(() => {
        if (alive) setNote('本机暂存不可用，请保存版本或复制内容');
      })
      .finally(() => {
        if (alive) setHydrated(true);
      });
    return () => {
      alive = false;
    };
  }, [ready, uid, sid, id, base]);
  useEffect(
    () => () => {
      cancel();
      draftGuard.dirty = false;
    },
    [],
  );
  const blocker = useBlocker(() => draftGuard.dirty && useTokenStore.getState().userId === uid);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let active = true;
    void flush().then((ok) => {
      if (!active) return;
      if (ok) blocker.proceed();
      else
        modal.confirm({
          title: '当前修改尚未暂存',
          content: '离开会丢失未保存的输入。',
          okText: '确认放弃',
          cancelText: '继续编辑',
          onOk: () => blocker.proceed(),
          onCancel: () => blocker.reset(),
        });
    });
    return () => {
      active = false;
    };
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (draftGuard.dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const toggle = async (on: boolean) => {
    try {
      await toggleDrafts(uid, !on);
      setDisabled(!on);
      if (!on) {
        cancel();
        setNote('本机暂存已关闭');
        const row = ref.current;
        if (row?.revision)
          modal.confirm({
            title: '清除当前草稿的本机副本？',
            cancelText: '保留副本',
            okText: '清除副本',
            onOk: async () => {
              await removeDraft(row);
              if (ref.current) ref.current.revision = 0;
              generation.current++;
              setDirty(true);
            },
          });
      }
    } catch {
      fail();
    }
  };
  useEffect(() => {
    if (!disabled && dirty) void flush();
  }, [disabled]);
  async function checkpoint(receipt: Receipt) {
    if (!ref.current) return;
    ref.current = { ...ref.current, receipt: { ...receipt } };
    generation.current++;
    setDirty(true);
    await flush();
  }
  async function saved(content: Draft | undefined) {
    await chain.current;
    const row = ref.current;
    if (!row) return true;
    if (content && (row.rules !== content.rules || row.fields !== content.fields)) {
      await flush();
      return false;
    }
    cancel();
    if (row.revision) await removeDraft(row);
    transfer.delete(row.draftId);
    ref.current = null;
    persisted.current = generation.current;
    setDirty(false);
    setNote('已保存到服务器');
    return true;
  }
  return {
    hydrated,
    ref,
    dirty,
    flush,
    change,
    blocked,
    checkpoint,
    saved,
    status: (
      <Space wrap>
        <Switch aria-label="本机暂存" checked={!disabled} onChange={toggle} />
        本机暂存<span role="status">{note}</span>
        {blocked && (
          <Button
            onClick={() => {
              if (!ref.current) return;
              const key = uniqueKey();
              transfer.set(key, {
                ...ref.current,
                draftId: key,
                strategyId: 0,
                baseline: '',
                revision: 0,
                receipt: undefined,
              });
              navigate('/strategies/new?draft=' + key);
            }}
          >
            另存为新策略
          </Button>
        )}
      </Space>
    ),
  };
}
