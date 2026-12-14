import { canonical } from './studio';
import { strategyApi } from '@/api/strategy';
import { ApiError } from '@/api/client';
import { RULE_TYPES } from '@/dsl/ruleTypes';
import { TDX_DAILY_PROFILE } from '@/dsl/profile';
import { useTokenStore } from '@/store/auth';
import type { Strategy, StrategyVersion, TradingPlan } from '@/types';
import type { Fields, Receipt } from './draftDb';
export function baseline(s?: Strategy) {
  return s
    ? JSON.stringify([
        s.current_version_id,
        s.title,
        s.category,
        s.description,
        s.tags,
        s.visibility,
        s.status,
      ])
    : '';
}

type Action = 'save' | 'publish' | 'configure';
type Input = {
  uid: number;
  fields: Fields;
  plan?: TradingPlan;
  rules: Record<string, string>;
  strategy?: Strategy;
  version?: StrategyVersion;
  receipt: Receipt;
  action: Action;
  checkpoint: (r: Receipt) => Promise<void>;
  confirm: (text: string) => Promise<boolean>;
};
const meta = (v: Partial<Fields>) =>
  JSON.stringify([v.title, v.category ?? '', v.description ?? '', v.tags ?? []]);
const fingerprint = (v: Partial<StrategyVersion>) =>
  JSON.stringify([
    v.formula_profile,
    ...(v.trading_plan ? [canonical(v.trading_plan)] : []),
    ...RULE_TYPES.map(({ field }) => String(v[field as keyof StrategyVersion] ?? '').trim()),
  ]);
const uncertain = '提交结果待核对，请查看个人策略和版本记录，未自动重复提交';
export async function saveFlow(input: Input) {
  const { fields, rules, strategy, version, uid, receipt: r, checkpoint, action, confirm } = input;
  const data = {
    title: fields.title,
    category: fields.category,
    description: fields.description,
    tags: fields.tags,
  };
  const payload: Partial<StrategyVersion> = {
    ...rules,
    trading_plan: input.plan,
    formula_profile: TDX_DAILY_PROFILE,
    change_log: fields.change_log?.trim() || (strategy ? '更新版本' : '初始版本'),
  };
  const content = fingerprint(payload);
  const metadata = meta(fields);
  const assertSession = () => {
    if (useTokenStore.getState().userId !== uid) throw Error('账号已切换');
  };
  if (input.plan) {
    if ((await strategyApi.planSupport().catch(() => 0)) !== 2)
      throw Error('服务尚未支持七步策略或暂时不可用，已保留当前输入');
    assertSession();
  }
  if (!r.strategyId && strategy) {
    r.strategyId = strategy.id;
    r.metadata = meta(strategy);
    if (version && version.strategy_id === strategy.id) {
      r.content = fingerprint(version);
      r.versionId = version.id;
      r.log = version.change_log;
    }
  }
  if (r.pending && !r.strategyId) throw Error(uncertain);
  const remote = r.strategyId ? await strategyApi.get(r.strategyId) : undefined;
  assertSession();
  if (remote) {
    if (remote.author_id !== uid || remote.status === 3 || remote.status === 4)
      throw Error('策略已归档或无编辑权限');
    if (r.pending) {
      if (r.pending === 'update' && meta(remote) === r.intent) r.metadata = r.intent;
      else if (r.pending === 'version') {
        const candidates = (await strategyApi.listVersions(remote.id)).filter(
          (x) =>
            x.strategy_id === remote.id &&
            x.id !== r.versionId &&
            fingerprint(x) === r.intent &&
            x.change_log === r.intentLog,
        );
        if (
          candidates.length !== 1 ||
          candidates[0].id !== remote.current_version_id ||
          !(await confirm('发现与上次提交一致的版本 #' + remote.current_version_id + '，采用此版本？'))
        )
          throw Error(uncertain);
        r.versionId = remote.current_version_id;
        r.content = r.intent;
        r.log = r.intentLog;
      } else if (
        r.pending === 'publish' &&
        remote.status === 2 &&
        remote.visibility === 2 &&
        remote.current_version_id === r.versionId
      )
        r.published = true;
      else throw Error(uncertain);
      r.pending = undefined;
      r.written = true;
      await checkpoint(r);
    }
    if (
      (r.versionId && remote.current_version_id && remote.current_version_id !== r.versionId) ||
      (r.metadata && r.metadata !== meta(remote)) ||
      (strategy && !r.written && baseline(remote) !== baseline(strategy))
    )
      throw Error('服务器版本已变化，请保留副本并重新打开核对');
  }
  const write = async <T>(
    stage: NonNullable<Receipt['pending']>,
    send: () => Promise<T>,
    accept: (v: T) => void,
  ) => {
    r.pending = stage;
    r.intent = stage === 'version' ? content : metadata;
    r.intentLog = payload.change_log;
    await checkpoint(r);
    assertSession();
    try {
      const value = await send();
      assertSession();
      accept(value);
    } catch (e) {
      if (e instanceof ApiError && [400, 401, 403, 404, 422].includes(e.status)) {
        r.pending = undefined;
        await checkpoint(r);
        const progress =
          stage === 'publish'
            ? '版本已保存，发布失败'
            : stage === 'version'
              ? !strategy
                ? '策略已创建，版本保存失败'
                : r.written
                  ? '策略信息已保存，版本保存失败'
                  : '版本保存失败'
              : '策略信息保存失败';
        throw Error(progress + ' · ' + e.message);
      }
      throw Error(uncertain);
    }
    r.written = true;
    r.pending = undefined;
    await checkpoint(r);
  };
  const needsVersion =
    !r.versionId ||
    r.content !== content ||
    (!!fields.change_log?.trim() && fields.change_log.trim() !== r.log);
  if (
    remote &&
    (remote.visibility === 2 || remote.visibility === 3 || remote.status === 2) &&
    (needsVersion || r.metadata !== metadata)
  ) {
    if (!(await confirm('当前策略已对外可见。保存可能立即更新公开信息和当前版本，继续保存？'))) return;
  }
  if (!r.strategyId)
    await write(
      'create',
      () => strategyApi.create(data),
      (id) => {
        if (!(id > 0)) throw Error(uncertain);
        r.strategyId = id;
        r.metadata = metadata;
      },
    );
  const targetId = r.strategyId!;
  if (r.metadata !== metadata)
    await write(
      'update',
      () => strategyApi.update(targetId, data),
      () => {
        r.metadata = metadata;
      },
    );
  if (needsVersion)
    await write(
      'version',
      () => strategyApi.createVersion(targetId, payload),
      (id) => {
        if (!(id > 0)) throw Error(uncertain);
        r.versionId = id;
        r.content = content;
        r.log = payload.change_log;
        r.published = false;
      },
    );
  const versionId = r.versionId!;
  if (action === 'publish' && !r.published)
    await write(
      'publish',
      () => strategyApi.publish(targetId, versionId),
      () => {
        r.published = true;
      },
    );
  return { targetId, versionId, action };
}
