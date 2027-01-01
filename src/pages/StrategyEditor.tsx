import {uniqueKey,insertRule} from '@/features/research/hub'
import { planSignature } from '@/features/research/editor/studio';
import { Overview, StudioPanel } from '@/features/research/editor/StudioPanel';
import {
  init,
  activate,
  activeRules,
  steps,
  issue,
  encodePlan,
  importPolicy,
  type Studio,
  type Rules,
} from '@/features/research/editor/studio';
import { Modal } from 'antd';
import { backtestApi } from '@/api/backtest';
import { defaults, encode, Invalid, signature, type Settings } from '@/features/research/editor/policy';
import BacktestDialog, { policyPage } from '@/features/research/editor/BacktestDialog';
import NewFormula from '@/features/research/editor/NewFormula';
import Results from '@/features/research/editor/Results';
import '@/features/research/editor/workbench.css';
import { baseline, saveFlow } from '@/features/research/editor/saveFlow';
import type { Receipt, Fields as FormValues } from '@/features/research/editor/draftDb';
import { ResearchActions } from '@/features/research/shared/ResearchActions';
import { useEffect, useState, useRef } from 'react';
import { useDraft } from '@/features/research/editor/useDraft';
import { useTokenStore } from '@/store/auth';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Drawer, Alert, Form, Input, Button, Typography, Space, Select, Row, Col, Skeleton, App } from 'antd';
import { ArrowLeftOutlined, SaveOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { strategyApi } from '@/api/strategy';
import type { StrategyVersion } from '@/types';
import { formulaApi, type FormulaExample } from '@/api/formula';
import { sourceName } from '@/store/formula';
import { useFormulaChoices } from '@/features/research/formulaLibrary';
import { RULE_TYPES } from '@/dsl/ruleTypes';
import { ApiError } from '@/api/client';
import { RuleSlot } from '@/features/research/editor/RuleSlot';
import DslReferencePanel from '@/components/DslReferencePanel';

import { TDX_DAILY_PROFILE } from '@/dsl/profile';

const { Title, Text } = Typography;

export default function StrategyEditor() {
  const { pathname, search } = useLocation();
  const uid = useTokenStore((s) => s.userId);
  return uid ? <Editor key={uid + pathname + search} uid={uid} /> : null;
}
function Editor({ uid }: { uid: number }) {
  const { search,state } = useLocation();
 const seed=state?.formulaSeed
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message, modal } = App.useApp();
  const [current, setCurrent] = useState('formula_text');
  const [overview, showOverview] = useState(false);
  const [jobId, setJob] = useState(0);
  const [run, setRun] = useState<{ id: number; version: number; signature: string }>();
  const [settings, setSettings] = useState<Settings>(defaults);
  const launcher = useRef<HTMLButtonElement>(null);
  const [options, setOptions] = useState<Settings>();
  const [page, setPage] = useState(0);
  const [catalog, setCatalog] = useState(false);
  const [adding, setAdding] = useState(false);
  const [metadata, setMetadata] = useState(false);
  const launch = (v: Settings) => {
    if (studio && !rules.formula_text?.trim()) {
      go(0);
      focus('formula_text');
      setProblem('请填写选股公式，可手写、从公式库引用或使用示例');
      return;
    }
    setProblem('');
    setPage(0);
    setOptions({ ...v });
  };
  const [creating, setCreating] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const active = () => alive.current && useTokenStore.getState().userId === uid;
  function reveal(id: string) {
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: 'center' });
    el?.focus({ preventScroll: true });
  }
  const policyError = (e: Invalid) => {
    setPage(policyPage(e.field));
    setProblem(e.message);
    message.error(e.message);
    requestAnimationFrame(() => reveal('wb-' + e.field));
  };
  const [drawer, setDrawer] = useState(false);
  const [diagnostics, report] = useState<Record<string, { text: string; problem: string }>>({});
  const check = (field: string, text: string, problem: string) =>
    report((d) => ({ ...d, [field]: { text, problem } }));
  const focus = (field: string) => {
    setCurrent(field);
    setCatalog(false);
    requestAnimationFrame(() => {
      const el = document.getElementById('rule-' + field);
      el?.scrollIntoView({ block: 'nearest' });
      el?.querySelector<HTMLElement>('.cm-content')?.focus({ preventScroll: true });
    });
  };
  const isEdit = !!id && id !== 'new';
  const sid = isEdit ? Number(id) : 0;
  useEffect(
    () => () => {
      void qc.cancelQueries({ queryKey: ['workbench', uid, sid] });
    },
    [qc, uid, sid],
  );
  const [form] = Form.useForm<FormValues>();
  const [rules, setRules] = useState<Record<string, string>>({});
  const [initializedId, setInitializedId] = useState<number>();
  const draftProfile = TDX_DAILY_PROFILE;

  const mine = useQuery({
    queryKey: ['strategies', 'workbench', uid],
    queryFn: () => strategyApi.list({ author_id: uid, limit: 100 }),
    retry: false,
  });
  const strategyQuery = useQuery({
    queryKey: ['strategy', sid, uid],
    queryFn: () => strategyApi.get(sid),
    enabled: isEdit,
  });

  const versionQuery = useQuery({
    queryKey: ['strategy-versions', sid, uid],
    queryFn: () => strategyApi.listVersions(sid),
    enabled: isEdit,
  });

  const library = useFormulaChoices();
  const savedFormulas = library.rows;
  const strategy = strategyQuery.data;
  const versions = versionQuery.data;

  useEffect(() => {
    if (initializedId === sid || (isEdit && (!strategy || !versions))) return;
    const latest = versions?.find((v) => v.id === strategy?.current_version_id) ?? versions?.[0];
    form.resetFields();
    form.setFieldsValue({
      title: strategy?.title,
      description: strategy?.description,
      category: strategy?.category ?? '选股',
      tags: strategy?.tags,
    });
    let loaded:Record<string,string> = Object.fromEntries(
      RULE_TYPES.map(({ field }) => {
        const text = latest?.[field as keyof StrategyVersion];
        return [field, typeof text === 'string' ? text : ''];
      }),
    );
    if (!isEdit || latest?.trading_plan) {
 let setup=init(loaded,latest?.trading_plan)
 const i=steps.findIndex(s=>s.field===seed?.field)
 if(!isEdit&&seed?.uid===uid&&i>=0&&typeof seed.text==='string'){
 loaded=insertRule(loaded,steps[i].field,seed.text)
 setup={...activate(init(loaded),i),step:i}
 setCurrent(steps[i].field)
 }
 loaded.__studio=JSON.stringify(setup)
 }
    setRules(loaded);
    setInitializedId(sid);
  }, [sid, initializedId, isEdit, strategy, versions, form,seed,uid]);

  const [preparing, setPreparing] = useState(false);
  const lock = useRef(false);
  const receipt = useRef<Receipt>({});
  const [problem, setProblem] = useState('');
  const draft = useDraft(
    uid,
    sid,
    initializedId === sid,
    baseline(strategy),
    strategy?.current_version_id,
    (row) => {
      receipt.current = row.receipt ?? {};
      form.setFieldsValue(row.fields);
      const restored = { ...row.rules };
      if (!restored.__studio && !isEdit) restored.__studio = JSON.stringify(init(restored));
      setRules(restored);
      if (restored.__studio) setCurrent(steps[JSON.parse(restored.__studio).step].field);
    },
  );
  const studio: Studio | undefined = rules.__studio ? JSON.parse(rules.__studio) : undefined;
  const effective = activeRules(studio, rules);
  const step = steps.findIndex((x) => x.field === current);
  const updateStudio = (s: Studio, patch?: Rules) => {
    if (!active()) return;
    const next = { ...rules, ...patch, __studio: JSON.stringify(s) };
    setRules(next);
    setCurrent(steps[s.step].field);
    setProblem('');
    draft.change(form.getFieldsValue(true), next);
  };
  const go = (i: number) => {
    setProblem('');
    showOverview(false);
    if (studio && draft.dirty && !lock.current) updateStudio({ ...studio, step: i });
    else setCurrent(steps[i].field);
    requestAnimationFrame(() =>
      document.querySelector('.wb-categories')?.scrollIntoView({ block: 'nearest' }),
    );
  };
  const fieldChange = () => draft.change(form.getFieldsValue(true), rules);
  const saveMutation = useMutation({
    retry: false,
    mutationFn: async ({
      values: v,
      action,
      submittedSettings,
    }: {
      submittedSettings: Settings;
      values: FormValues;
      action: 'save' | 'publish' | 'run';
    }) => {
      const submitted = draft.ref.current ?? undefined;
      setProblem('');
      const catalogue = await formulaApi.getCatalogue(draftProfile).catch(() => undefined);
      if (!catalogue?.profileConfirmed) {
        throw new ApiError(503, '当前服务无法确认通达信日线口径，策略未保存', 503);
      }
      for (const { field, label } of RULE_TYPES) {
        const text = effective[field] || '';
        if (!text.trim() && field !== 'formula_text') continue;
        const previous = diagnostics[field];
        let problem = previous?.text === text ? previous.problem : undefined;
        if (!text.trim()) problem = '请输入选股公式';
        if (problem === undefined || problem.includes('不可用') || problem.includes('不一致')) {
          const result = await formulaApi.validate(text, draftProfile).catch(() => undefined);
          problem = !result
            ? '校验服务不可用'
            : result.formula_profile !== draftProfile
              ? '校验口径不一致'
              : result.valid
                ? ''
                : result.error || '公式未通过校验';
        }
        if (problem) {
          if (!active()) return;
          if (action === 'run') {
            setSettings(submittedSettings);
            setOptions(undefined);
          }
          check(field, text, problem);
          focus(field);
          throw new ApiError(400, label + ' · ' + problem, 400);
        }
      }
      if (studio) {
        const plan = encodePlan(studio);
        for (const [idx, rows] of [
          [2, plan.buy_steps],
          [3, plan.trim_steps ?? []],
        ] as const) {
          for (const [j, b] of rows.entries()) {
            if (!b.expression) continue;
            const result = await formulaApi.validate(b.expression, draftProfile).catch(() => undefined);
            if (!result?.valid || result.formula_profile !== draftProfile) {
              if (!active()) return;
              setOptions(undefined);
              go(idx);
              throw Error(
                (idx === 2 ? '加仓 ' + j : '减仓 ' + (j + 1)) + ' · ' + (result?.error || '公式未通过校验'),
              );
            }
          }
        }
      } else if (action === 'run') {
        for (const key of ['add', 'trim'] as const) {
          const text = submittedSettings[key].trim();
          if (!text) continue;
          const r = await formulaApi.validate(text, draftProfile);
          if (!r.valid || r.formula_profile !== draftProfile) {
            setPage(1);
            requestAnimationFrame(() => reveal('wb-' + key));
            throw Error(r.error || '加减仓条件未通过校验');
          }
        }
      }
      if (!active()) return;
      const result = await saveFlow({
        uid,
        fields: v,
        rules: effective,
        plan: studio ? encodePlan(studio) : undefined,
        strategy,
        version: versions?.find((x) => x.id === strategy?.current_version_id) ?? versions?.[0],
        receipt: receipt.current,
        action: action === 'run' ? 'configure' : action,
        checkpoint: draft.checkpoint,
        confirm: async (content) => !!(await modal.confirm({ title: '确认版本', content })),
      });
      if (!result) return;
      const clean = await draft.saved(submitted);
      return { ...result, action, clean, submittedSettings };
    },
    onSuccess: async (result) => {
      if (!result || !active()) return;
      const { targetId, versionId, action, clean } = result;
      await Promise.all(
        [['strategies'], ['strategy', targetId], ['strategy-versions', targetId], ['research'],['research-assets']].map(
          (queryKey) => qc.invalidateQueries({ queryKey }),
        ),
      );
      if (!active()) return;
      if (!clean || draft.ref.current) {
        message.info('已保存先前内容，较新修改已保留');
        return;
      }
      message.success(action === 'publish' ? '策略已发布' : '已保存版本 #' + versionId);
      if (action === 'run') {
        const options = result.submittedSettings;
        const packet = studio
          ? { start_date: options.start, end_date: options.end, require_plan_version: 2 }
          : encode(options);
        setCreating(true);
        let created = 0;
        let error = '';
        let uncertain = false;
        try {
          created = await backtestApi.create({ strategy_id: targetId, version_id: versionId, ...packet });
          if (!created) throw Error('缺少任务编号');
        } catch (e) {
          uncertain = !(e instanceof ApiError) || !e.status || e.status >= 500;
          error =
            '版本 #' +
            versionId +
            ' 已保存。' +
            (uncertain ? '创建结果不明，请先核对历史回测。' : '创建失败，可复用版本重试。') +
            (e instanceof Error ? e.message : '');
        }
        if (!active()) return;
        setCreating(false);
        const submitted = created
          ? {
              id: created,
              version: versionId,
              signature: studio
                ? planSignature(encodePlan(studio), options.start, options.end)
                : signature(options),
            }
          : undefined;
        if (!isEdit || search) {
          qc.setQueryData(['wb-transfer', uid, targetId], {
            settings: options,
            run: submitted,
            error,
            uncertain,
          });
          navigate('/strategies/' + targetId + '/edit', { replace: true });
          return;
        }
        setSettings(options);
        setUnknown(uncertain);
        setProblem(error);
        if (submitted) {
          setOptions(undefined);
          setRun(submitted);
          setJob(created);
          requestAnimationFrame(() => reveal('wb-results'));
        }
        void qc.invalidateQueries({ queryKey: ['workbench', uid, targetId, 'history'] });
        void qc.invalidateQueries({ queryKey: ['backtests'] });
        void qc.invalidateQueries({ queryKey: ['strategy-backtests', targetId, uid] });
        void qc.invalidateQueries({ queryKey: ['research-assets', uid] });
        return;
      }
      if (!isEdit || search) {
        qc.setQueryData(['wb-transfer', uid, targetId], {
          settings: result.submittedSettings,
          error: '',
          uncertain: false,
        });
        navigate('/strategies/' + targetId + '/edit', { replace: true });
      }
    },
    onError: (e) => {
      if (active()) {
        setProblem(e.message || '保存失败');
        message.error(e.message || '保存失败');
      }
    },
  });

  useEffect(() => {
    const key = ['wb-transfer', uid, sid];
    const t = qc.getQueryData<{ settings: Settings; run?: typeof run; error: string; uncertain: boolean }>(
      key,
    );
    if (t) {
      qc.removeQueries({ queryKey: key, exact: true });
      setSettings(t.settings);
      setRun(t.run);
      setJob(t.run?.id ?? 0);
      setProblem(t.error);
      if (t.error) setOptions(t.settings);
      setUnknown(t.uncertain);
    }
  }, [qc, sid, uid]);
  const loadError = isEdit && (strategyQuery.isError || versionQuery.isError);
  if (
    loadError &&
    (initializedId !== sid ||
      [strategyQuery.error, versionQuery.error].some(
        (e) => e instanceof ApiError && [401, 403].includes(e.status),
      ))
  ) {
    return (
      <Alert
        type="error"
        showIcon
        title="策略版本加载失败"
        action={
          <Button
            onClick={() => {
              void strategyQuery.refetch();
              void versionQuery.refetch();
            }}
          >
            重试
          </Button>
        }
      />
    );
  }
  if (initializedId !== sid || !draft.hydrated)
    return (
      <div role="status">
        正在读取策略与本机草稿…
        <Skeleton active paragraph={{ rows: 10 }} />
      </div>
    );

  const focusTitle = () => {
    const title = document.getElementById('title');
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: 'center' });
  };

  const submitting = saveMutation.isPending || preparing;
  const saveStrategy = async (action: 'save' | 'publish' | 'run') => {
    if (lock.current || submitting || draft.blocked) return;
    lock.current = true;
    setPreparing(true);
    setProblem('');
    const submittedSettings = options ?? settings;
    try {
      if (action === 'run') {
        try {
          encode(
            studio
              ? { ...defaults(), start: submittedSettings.start, end: submittedSettings.end }
              : submittedSettings,
          );
        } catch (e) {
          if (e instanceof Invalid) policyError(e);
          return;
        }
        if (unknown) {
          try {
            const page = await backtestApi.list({ strategy_id: sid, user_id: uid, limit: 10 });
            if (!active()) return;
            if (
              !(await modal.confirm({
                title: '可能已有回测任务',
                content:
                  '近期任务 ' +
                  page.items.map((j) => '#' + j.id + '（版本 ' + j.version_id + '）').join('、') +
                  '。请核对是否仍需创建新任务。',
                okText: '仍然创建',
              }))
            )
              return;
          } catch {
            setProblem('未能核对历史任务，请稍后重试');
            return;
          }
        }
      }
      const values = await form.validateFields().catch(() => {
        if (options) {
          setSettings(options);
          setOptions(undefined);
        }
        requestAnimationFrame(focusTitle);
        return undefined;
      });
      if (!values || !active()) return;
      if (studio) {
        const bad = steps.findIndex((_, i) => issue(studio, rules, i));
        if (bad >= 0) {
          go(bad);
          setSettings(submittedSettings);
          setOptions(undefined);
          setProblem(issue(studio, rules, bad));
          return;
        }
      }
      if (action === 'run' && !rules.formula_text?.trim()) {
        setSettings(submittedSettings);
        setOptions(undefined);
        setProblem('请输入选股公式');
        focus('formula_text');
        return;
      }
      if (action === 'publish') {
        let cancelReview: () => void = () => {};
        const editing = new Promise<boolean>((resolve) => {
          cancelReview = () => resolve(false);
        });
        const preview = modal.confirm({
          title: studio ? '发布前检查' : '确认公开发布？',
          width: 560,
          content: studio ? (
            <div className="st-review">
              <strong>{values.title}</strong>
              <p>
                {strategy?.current_version_id ? '基于版本 #' + strategy.current_version_id : '新建版本'} ·
                确认后保存并公开
              </p>
              <Overview
                s={studio}
                r={effective}
                editStep={(i) => {
                  cancelReview();
                  preview.destroy();
                  go(i);
                }}
              />
            </div>
          ) : (
            values.title +
            ' · ' +
            (strategy?.current_version_id ? '基于版本 #' + strategy.current_version_id : '新建版本') +
            '，保存并公开当前内容'
          ),
          okText: '确认发布',
          cancelText: studio ? '返回修改' : '取消发布',
        });
        if (!(await Promise.race([preview, editing]))) return;
      }
      if (
        action === 'run' &&
        (!isEdit || draft.dirty) &&
        !(await modal.confirm({
          title: '保存版本并运行？',
          content: '保存策略后，按本次配置创建回测任务。',
          okText: '保存并运行',
          cancelText: '取消',
        }))
      )
        return;
      if (!active()) return;
      if (!draft.ref.current || !draft.ref.current.fields.title) draft.change(values, rules);
      await saveMutation.mutateAsync({ values, action, submittedSettings }).catch(() => undefined);
    } finally {
      lock.current = false;
      setPreparing(false);
    }
  };

  const updateRule = (field: string, val: string) => {
    if (studio) {
      const i = steps.findIndex((x) => x.field === field);
      const next = activate(studio, i);
      updateStudio({ ...next, step: i, done: next.done.filter((n) => n !== i) }, { [field]: val });
      return;
    }
    if ((rules[field] ?? '') === val) return;
    const next = { ...rules, [field]: val };
    setRules(next);
    draft.change(form.getFieldsValue(true), next);
  };

  const applyExample = (example: FormulaExample) => {
    const rule = RULE_TYPES.find((item) => item.type === example.rule_type);
    if (!rule) {
      message.warning('该示例暂不匹配当前策略槽位');
      return;
    }
    focus(rule.field);
    if (rules[rule.field]?.trim()) {
      modal.confirm({ title: '覆盖当前规则？', onOk: () => updateRule(rule.field, example.expression) });
      return;
    }
    updateRule(rule.field, example.expression);
    message.success(`已套用到${rule.label}`);
  };

  const renderRule = (rt: (typeof RULE_TYPES)[number]) => (
    <RuleSlot
      key={rt.type}
      onFocus={() => setCurrent(rt.field)}
      onDiagnostic={(text, problem) => check(rt.field, text, problem)}
      selectionExample={!!studio && rt.field === 'formula_text'}
      disabled={submitting || draft.blocked || !!studio?.unsupported}
      def={studio ? { ...rt, required: true } : rt}
      value={rules[rt.field] ?? ''}
      profile={draftProfile}
      onChange={(val) => updateRule(rt.field, val)}
    />
  );

  const category = RULE_TYPES.find((rt) => rt.field === current) ?? RULE_TYPES[0];
  const formulas = savedFormulas
    .filter((f) => f.rule_type === category.type && !(f.source === 'example' && f.expression === category.example))
    .map((f) => ({ ...f, name: f.name + ' · ' + sourceName(f) }));
  const preview = (name: string, expression: string) =>
    modal.confirm({
      title: category.label + ' · ' + name,
      content: <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{expression}</pre>,
      okText: '替换当前规则',
      cancelText: '取消',
      onOk: () => {
        if (active()) {
          updateRule(category.field, expression);
          focus(category.field);
        }
      },
    });
  return (
    <section className={studio ? 'research-page wb st-page' : 'research-page wb'}>
      <div className="editor-heading">
        <Button
          aria-label="返回"
          type="text"
          icon={<ArrowLeftOutlined />}
          onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/workspace'))}
        />
        <Title level={4} style={{ margin: 0 }}>
          策略研究工作台
        </Title>
        <Text type="secondary">
          {strategy?.current_version_id ? '当前版本 #' + strategy.current_version_id : '新建策略'}
        </Text>
        <div className="wb-spacer" />
        {isEdit && <Button onClick={() => navigate('/strategies/' + sid)}>查看详情</Button>}
        <Button onClick={() => setDrawer(true)}>函数参考</Button>
        <Button disabled={submitting || draft.blocked} onClick={() => void saveStrategy('publish')}>
          发布策略
        </Button>
      </div>
      {problem && !options && (
        <Alert
          type="error"
          title={problem}
          action={<Button onClick={() => navigate('/strategies')}>查看策略</Button>}
        />
      )}
      {draft.status}
      {RULE_TYPES.map(({ field, label }) => {
        const d = diagnostics[field];
        return d?.text === effective[field] && d?.problem ? (
          <Button
            danger
            key={field}
            style={{ whiteSpace: 'normal', height: 'auto' }}
            onClick={() => focus(field)}
          >
            {label} · {d.problem}
          </Button>
        ) : null;
      })}
      <div className={studio ? 'wb-layout st-layout' : 'wb-layout'} inert={creating}>
        <aside className="wb-box wb-library" id="wb-library" tabIndex={-1}>
          <div className="wb-bar">
            <h4 className="wb-desktop">我的策略</h4>
            <button className="wb-toggle" aria-expanded={catalog} onClick={() => setCatalog(!catalog)}>
              我的策略与公式库 {catalog ? '⌃' : '⌄'}
            </button>
            <button
              className="wb-create"
              aria-label="新建策略"
              onClick={() => navigate('/strategies/new?blank=' + uniqueKey())}
            >
              ＋ 新建
            </button>
          </div>
          <div className={catalog ? 'wb-catalog expanded' : 'wb-catalog'}>
            <div className="wb-list">
              {mine.isError ? (
                <Button onClick={() => void mine.refetch()}>重试加载策略</Button>
              ) : (
                mine.data?.items
                  .filter((s) => s.author_id === uid)
                  .map((s) => (
                    <button
                      key={s.id}
                      aria-pressed={sid === s.id}
                      onClick={() => navigate('/strategies/' + s.id + '/edit')}
                    >
                      {s.title}
                    </button>
                  ))
              )}
            </div>
            <div className="wb-bar wb-divider">
              <h4>
                公式库 <span>{category.label.slice(0, 2)}</span>
              </h4>
              <button className="wb-create" aria-label="新增公式" onClick={() => setAdding(true)}>
                ＋ 新增
              </button>
            </div>
            {library.notices}
            {formulas.map((f) => (
              <button className="wb-preview" key={f.key} title={f.expression} onClick={() => preview(f.name, f.expression)}>
                ƒx {f.name}
              </button>
            ))}
            <button className="wb-preview" onClick={() => preview('内置示例', category.example)}>
              ƒx {category.label}示例
            </button>
          </div>
        </aside>
        <section className="wb-box wb-main">
          <Form onValuesChange={fieldChange} form={form} layout="vertical" requiredMark>
            <div className="wb-bar wb-title">
              <Form.Item
                style={{ flex: 1 }}
                name="title"
                rules={[{ required: true, whitespace: true, message: '请输入策略名称' }, { max: 60 }]}
              >
                <Input aria-label="策略名称" placeholder="策略名称，例如价量趋势选股" />
              </Form.Item>
              {studio && (
                <button className="st-open st-green" type="button" onClick={() => showOverview(true)}>
                  策略总览 ›
                </button>
              )}
              {isEdit && (
                <button type="button" aria-expanded={metadata} onClick={() => setMetadata(!metadata)}>
                  策略信息
                </button>
              )}
            </div>
            <div hidden={!isEdit || !metadata}>
              <Row gutter={16}>
                <Col xs={24} md={8}>
                  <Form.Item name="category" label="分类">
                    <Input placeholder="选股 / 趋势 / 套利" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={16}>
                  <Form.Item name="tags" label="标签">
                    <Select mode="tags" placeholder="回车添加标签" tokenSeparators={[',']} />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="description" label="策略描述">
                <Input.TextArea rows={2} placeholder="简述策略逻辑与适用场景" />
              </Form.Item>

              <Form.Item name="change_log" label="变更说明">
                <Input placeholder="本次修改的要点" />
              </Form.Item>
            </div>
          </Form>
          <nav className="wb-categories" aria-label="公式类别">
            {steps.map((rt, i) => {
              const name = rt.label.slice(0, 2),
                bad = studio && issue(studio, rules, i);
              const done =
                studio && !bad && (studio.done.includes(i) || (i === 0 && !!rules.formula_text?.trim()));
              return (
                <button
                  key={rt.field}
                  aria-label={name}
                  title={bad || name}
                  aria-pressed={i === step}
                  onClick={() => go(i)}
                >
                  {studio && (
                    <i className={done ? 'done' : bad && problem && i === step ? 'bad' : ''}>
                      {done ? '✓' : i + 1}
                    </i>
                  )}
                  {name}
                </button>
              );
            })}
          </nav>
          {studio ? (
            <StudioPanel
              key={current}
              s={{ ...studio, step }}
              r={rules}
              formulas={formulas}
              editor={renderRule(category)}
              go={go}
              update={updateStudio}
              busy={submitting || draft.blocked}
              publish={() => void saveStrategy('publish')}
            />
          ) : (
            <>
              <Button
                type="link"
                onClick={() =>
                  modal.confirm({
                    title: '升级为七步策略？',
                    content:
                      '保留七类公式，交易设置从一次建仓、等分 5 只开始。历史任务中的加减仓参数不会自动导入，保存后生成新版本。',
                    okText: '开始配置',
                    onOk: () => updateStudio(init(rules)),
                  })
                }
              >
                升级为七步策略
              </Button>
              {renderRule(category)}
              <small>{category.hint}</small>
            </>
          )}
        </section>
        {studio && (
          <aside className="wb-box st-side">
            <h4>策略总览</h4>
            <Overview s={{ ...studio, step }} r={rules} go={go} />
          </aside>
        )}
        {studio && overview && (
          <Modal open title="策略总览" footer={null} onCancel={() => showOverview(false)}>
            <Overview s={{ ...studio, step }} r={rules} go={go} />
          </Modal>
        )}
      </div>
      {adding && (
        <NewFormula
          uid={uid}
          initial={category}
          rules={rules}
          active={active}
          close={() => setAdding(false)}
          apply={(field, text) => {
            updateRule(field, text);
            focus(field);
          }}
        />
      )}
      {options && (
        <BacktestDialog
          uid={uid}
          title={form.getFieldValue('title')}
          studio={studio}
          importTemplate={(v) => {
            if (studio && active()) {
              updateStudio({ ...importPolicy(studio, v), step: 2 });
              setSettings({ ...settings, start: options.start, end: options.end });
              setOptions(undefined);
            }
          }}
          value={options}
          onChange={(v) => {
            setOptions(v);
            setProblem('');
          }}
          page={page}
          setPage={setPage}
          rules={rules}
          busy={submitting || draft.blocked}
          error={problem}
          onClose={() => {
            if (!lock.current) {
              setOptions(undefined);
              requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
              setProblem('');
            }
          }}
          onRun={() => void saveStrategy('run')}
        />
      )}
      <ResearchActions>
        <Button
          aria-label="保存版本"
          icon={<SaveOutlined />}
          disabled={submitting || draft.blocked}
          onClick={() => void saveStrategy('save')}
        >
          保存版本
        </Button>
        <Button
          type="primary"
          ref={launcher}
          aria-label="策略回测"
          icon={<PlayCircleOutlined />}
          disabled={submitting || draft.blocked}
          onClick={() => launch(settings)}
        >
          策略回测
        </Button>
      </ResearchActions>
      <Results
        key={run?.id ?? 0}
        uid={uid}
        sid={sid}
        jobId={jobId}
        setJob={setJob}
        version={strategy?.current_version_id}
        dirty={draft.dirty}
        settings={settings}
        onRestore={launch}
        submitted={run}
      />
      <Drawer open={drawer} onClose={() => setDrawer(false)} title="函数参考">
        <DslReferencePanel profile={draftProfile} onApplyExample={applyExample} />
      </Drawer>
    </section>
  );
}
