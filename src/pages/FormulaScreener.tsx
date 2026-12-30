import { recall, remember } from '@/features/research/screening/navigation';
import { uniqueKey, versionLabel } from '@/features/research/hub';
import { snapshot } from '@/features/research/screening/session';
import { useScreen } from '@/features/research/screening/useScreen';
import { ResearchActions } from '@/features/research/shared/ResearchActions';
import Statistic from '@/components/ResponsiveStatistic';
import { useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Grid,
  Alert,
  App,
  Button,
  Card,
  Col,
  DatePicker,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  AppstoreOutlined,
  ExperimentOutlined,
  FilterOutlined,
  PlayCircleOutlined,
  SaveOutlined,
  StockOutlined,
} from '@ant-design/icons';
import { KLineChart, mergeMarketBars, KLINE_QUERY_LIMIT } from '@/features/research/screening/KLineChart';
import dayjs from 'dayjs';
import { useScreenDate } from '@/features/research/screening/useScreenDate';
import FormulaEditor from '@/components/FormulaEditor';
import FormulaDataNotices from '@/components/FormulaDataNotices';
import { formulaApi, type ScreenResult } from '@/api/formula';
import { TDX_DAILY_PROFILE, resolveFormulaProfile, type FormulaProfile } from '@/dsl/profile';
import { marketApi, type MarketBar } from '@/api/market';
import { strategyApi } from '@/api/strategy';
import { researchApi } from '@/api/research';
import { useTokenStore } from '@/store/auth';
import { requireAccount, stashOnFailure, useFormulaChoices } from '@/features/research/formulaLibrary';
import { preferences, putDraft, transfer, type Draft } from '@/features/research/editor/draftDb';
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { exchangeNames, parseStockCodes, stockQuotePath } from '@/utils/stocks';
import { guestWatchlistScope, useWatchlist, useWatchlistStore } from '@/store/watchlist';

const { Title, Text, Paragraph } = Typography;

type UniverseMode = 'filtered' | 'manual';

interface SaveFormulaForm {
  name: string;
  description: string;
}

interface ScreenerRow {
  key: string;
  rank: number;
  stock_code: string;
  stock_name: string;
  exchange: string;
  industry: string;
  score?: number;
}

function uniqueSorted(values: string[]) {
  return Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

export default function FormulaScreener() {
  const { search } = useLocation();
  const uid = useTokenStore((s) => s.userId);
  return <Screener key={uid + search} />;
}

function Screener() {
  const { pathname, search, state, key } = useLocation();
  const { message, modal } = App.useApp();
  const userId = useTokenStore((state) => state.userId);
  const source = pathname + search;
  const [restored] = useState(() => recall(userId, source, state?.screenerRunId, key));
  const draft = restored?.draft;
  const [page, setPage] = useState(restored?.page ?? 1);
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const sourceStrategyId = Number(searchParams.get('strategy_id') || 0);
  const sourceVersionId = Number(searchParams.get('version_id') || 0);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const watchlist = useWatchlist();
  const guestList = useWatchlistStore((state) => state.lists[guestWatchlistScope]);
  const pool = searchParams.get('pool');
  const importedStockCodes =
    pool === 'guest-watchlist'
      ? (guestList?.map((item) => item.stock_code) ?? [])
      : pool === 'watchlist'
        ? watchlist.items.map((item) => item.stock_code)
        : parseStockCodes(searchParams.get('stocks') ?? '');
  const importedDate = searchParams.get('date');
  const trading = useScreenDate(draft?.date ?? importedDate);
  const { value: asOf, change: setAsOf, calendar } = trading;
  const [expr, setExpr] = useState(draft?.formula ?? 'CLOSE > MA(CLOSE,20) AND VOL > MA(VOL,5)');
  const [loadedVersionId, setLoadedVersionId] = useState(draft?.version ?? 0);
  const [mode, setMode] = useState<UniverseMode>(() =>
    draft?.mode ?? (importedStockCodes.length || pool ? 'manual' : 'filtered'),
  );
  const [exchange, setExchange] = useState(draft?.exchange);
  const [industry, setIndustry] = useState(draft?.industry);
  const [manualCodes, setManualCodes] = useState(() => draft?.manual ?? importedStockCodes.join(' '));
  const [manualSearch, setManualSearch] = useState('');
  const [manualKeyword, setManualKeyword] = useState('');
  const [maxUniverse, setMaxUniverse] = useState(
    () => draft?.limit ?? Math.min(1000, Math.max(500, importedStockCodes.length)),
  );
  const [saveOpen, setSaveOpen] = useState(false);
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [savedBatch, setSavedBatch] = useState(restored?.savedBatch);
  const [selectedStock, setSelectedStock] = useState<ScreenerRow | null>(null);
  const [form] = Form.useForm<SaveFormulaForm>();
  const hasStrategySource = searchParams.has('strategy_id') || searchParams.has('version_id');
  const validSource = sourceStrategyId > 0 && sourceVersionId > 0;
  const manualEdited = useRef(false);
  const accountPoolLoaded = useRef(!!draft);
  useEffect(() => {
    if (pool === 'watchlist' && !watchlist.loading && !watchlist.error && !accountPoolLoaded.current) {
      accountPoolLoaded.current = true;
      if (!manualEdited.current)
        setManualCodes((previous) => previous || watchlist.items.map((item) => item.stock_code).join(' '));
    }
  }, [pool, watchlist.error, watchlist.items, watchlist.loading]);

  useEffect(() => {
    const timer = setTimeout(() => setManualKeyword(manualSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [manualSearch]);

  const matchingSecurities = useQuery({
    queryKey: ['market-securities-screener', manualKeyword],
    queryFn: () => marketApi.listSecurities({ limit: 20, keyword: manualKeyword }),
    enabled: mode === 'manual' && !!manualKeyword,
    staleTime: 300_000,
  });
  const searching = manualSearch.trim() !== manualKeyword || matchingSecurities.isFetching;
  const appendCodes = (codes: string[]) => {
    manualEdited.current = true;
    setManualCodes((current) => parseStockCodes([current, ...codes].join(' ')).join(' '));
  };

  const { data: exchangeOptions = [] } = useQuery({
    queryKey: ['market-exchanges'],
    queryFn: () => marketApi.listExchanges(),
    staleTime: 300_000,
  });

  const { data: industryOptions = [] } = useQuery({
    queryKey: ['market-industries'],
    queryFn: () => marketApi.listIndustries(),
    staleTime: 300_000,
  });

  const library = useFormulaChoices('stock_select', !hasStrategySource);

  const { data: sourceStrategy, refetch: reloadStrategy } = useQuery({
    queryKey: ['screener-source-strategy', userId, sourceStrategyId],
    queryFn: () => strategyApi.get(sourceStrategyId),
    enabled: validSource,
    staleTime: 60_000,
  });

  const { data: sourceVersion, refetch: reloadVersion } = useQuery({
    queryKey: ['screener-source-version', userId, sourceVersionId],
    queryFn: () => strategyApi.getVersion(sourceVersionId),
    enabled: validSource,
    staleTime: 60_000,
  });

  const profile = TDX_DAILY_PROFILE;
  const sameVersion =
    validSource &&
    sourceStrategy?.id === sourceStrategyId &&
    sourceVersion?.id === sourceVersionId &&
    sourceVersion.strategy_id === sourceStrategyId;
  const matches =
    sameVersion &&
    !!sourceVersion.formula_text?.trim() &&
    resolveFormulaProfile(sourceVersion.formula_profile) === profile;
  const sourceReady = !hasStrategySource || (matches && loadedVersionId === sourceVersionId);
  useEffect(() => {
    if (!matches || !sourceVersion || loadedVersionId === sourceVersionId) return;
    const formula = sourceVersion.formula_text?.trim();
    if (!formula) {
      message.warning('该策略版本未返回可用于选股的公式');
      return;
    }
    setExpr(formula);
    setLoadedVersionId(sourceVersionId);
  }, [matches, message, sourceVersion, loadedVersionId, sourceVersionId]);

  const savedStockSelectFormulas = library.rows;

  const exchanges = useMemo(() => uniqueSorted(exchangeOptions), [exchangeOptions]);
  const industries = useMemo(() => uniqueSorted(industryOptions), [industryOptions]);

  const input = useMemo(
    () =>
      snapshot({
        formula: expr,
        profile,
        // DatePicker retains its last parsed value while the user edits invalid text.
        date: trading.valid && asOf ? asOf.format('YYYY-MM-DD') : '',
        mode,
        limit: maxUniverse,
        manual: manualCodes,
        exchange,
        industry,
        strategy: sourceStrategyId,
        version: sourceVersionId,
      }),
    [
      expr, profile, asOf, trading.valid, mode, maxUniverse, manualCodes, exchange, industry,
      sourceStrategyId, sourceVersionId,
    ],
  );
  const universe = input.codes;
  const session = useScreen(input, expr, restored);
  const last = session.last;
  useLayoutEffect(() => {
    if (!last) return;
    remember({
      userId, source, key, last, page, savedBatch,
      error: session.error, phase: session.phase, modified: session.modified,
      draft: { ...input, formula: expr, manual: manualCodes, exchange, industry },
    });
  }, [
    userId, source, key, last, page, savedBatch, session.error, session.phase, session.modified,
    input, expr, manualCodes, exchange, industry,
  ]);
  const quoteState = { stockQuoteReturn: source, screenerRunId: last?.runId };
  const runScreen = () => {
    if (!sourceReady) {
      message.error('该策略版本的公式尚不可用');
      return;
    }
    const formula = expr.trim();
    if (!formula) {
      message.error('请输入选股公式');
      return;
    }
    if (!trading.valid) {
      message.error('请选择选股交易日');
      return;
    }
    if (mode === 'manual' && universe.length === 0) {
      message.error('请先添加股票或输入股票代码');
      return;
    }
    setSelectedCodes([]);
    setSavedBatch(undefined);
    setPage(1);
    void session.run(trading.reject);
  };
  const compact = !Grid.useBreakpoint().md;
  const resultsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (compact && session.last && session.active) resultsRef.current?.scrollIntoView({ block: 'start' });
  }, [session.last?.id]);
  const result = sourceReady ? session.last?.data : undefined;
  const rows = useMemo(() => buildRows(result), [result]);
  const executed = sourceReady ? session.last?.input : undefined;
  function restore() {
    if (!executed) return;
    setExpr(executed.formula);
    setMode(executed.mode);
    setExchange(executed.exchange);
    setIndustry(executed.industry);
    setMaxUniverse(executed.limit);
    setManualCodes(executed.manual);
    setAsOf(dayjs(executed.date));
  }
  const phase = {
    idle: '尚未执行',
    running: '正在选股',
    failed: '本次未完成',
    modified: session.modified ? session.modified + '已修改，尚未重新选股' : '请重新选股',
    success: rows.length ? '执行完成' : '本次返回 0 只，可放宽条件',
  }[session.phase];
  const selectedDate = executed?.date || input.date;
  const ownedStrategy =
    !!userId && sourceStrategy?.author_id === userId && sourceVersion?.strategy_id === sourceStrategyId;
  const originalFormula = sourceVersion?.formula_text?.trim();
  const active = session.active && sourceReady && trading.valid;
  const runId = session.last?.id;
  const validRun = useRef<number | undefined>(undefined);
  const confirmRef = useRef<{ destroy: () => void } | undefined>(undefined);
  useLayoutEffect(() => {
    validRun.current = active ? runId : undefined;
    if (!active) setSelectedCodes((old) => (old.length ? [] : old));
    return () => {
      validRun.current = undefined;
      confirmRef.current?.destroy();
    };
  }, [active, runId]);
  const canTrack =
    active &&
    ownedStrategy &&
    !!executed &&
    !!originalFormula &&
    executed.formula === originalFormula &&
    executed.profile === resolveFormulaProfile(sourceVersion?.formula_profile) &&
    ['FILTER', 'SORT', 'SIGNAL'].includes(result?.plan_type ?? '');
  const tracking = useMutation({
    mutationFn: (_requestId: number) => {
      if (validRun.current !== runId || savedBatch || !result || !executed?.date || !canTrack)
        throw new Error('请从策略原版本运行选股后再保存');
      return researchApi.saveSignals(sourceStrategyId, {
        version_id: sourceVersionId,
        trade_date: executed.date,
        formula_hash: result.formula_hash,
        data_version: result.data_version,
        universe_size: result.universe_size,
        universe_filter:
          executed.mode === 'manual'
            ? { stock_codes: executed.codes }
            : { exchange: executed.exchange, industry: executed.industry },
        items: rows,
      });
    },
    onSuccess: ({ batch_id, created }, requestId) => {
      if (validRun.current !== requestId) return;
      setSavedBatch(batch_id);
      void qc.invalidateQueries({ queryKey: ['strategy-signals', userId, sourceStrategyId] });
      message.success(created ? '已保存本次信号，将按后续收盘数据更新' : '该版本当天已有批次，保留了原记录');
    },
    onError: (error) => message.error(error instanceof Error ? error.message : '保存未完成，请重试'),
  });

  const navigate = useNavigate();
  const reusable = active && result?.plan_type === 'FILTER' && !!executed?.formula;
  async function convert() {
    if (!userId || !reusable || !executed || validRun.current !== runId) return;
    try {
      const pref = await preferences(userId);
      if (validRun.current !== runId) return;
      const d: Draft = {
        userId,
        draftId: uniqueKey(),
        strategyId: 0,
        baseline: '',
        epoch: pref.epoch,
        revision: 0,
        updatedAt: Date.now(),
        fields: { title: '', category: '选股', description: '', change_log: '', tags: [] },
        rules: { formula_text: executed.formula },
        profile: executed.profile,
      };
      if (pref.disabled) transfer.set(d.draftId, d);
      else await putDraft(d);
      if (validRun.current !== runId) return;
      message.info('已带入选股规则和口径，未带入股票池和日期');
      navigate('/strategies/new?draft=' + d.draftId);
    } catch {
      message.error('本机草稿创建失败，请复制公式后新建策略');
    }
  }
  const addResults = () => {
    const selection = selectedCodes.length ? rows.filter((row) => selectedCodes.includes(row.key)) : rows;
    const add = async () => {
      if (!active || !runId || validRun.current !== runId || !selection.length) return;
      try {
        const response = await watchlist.addMany(selection);
        if (validRun.current !== runId) return;
        message.success('新增 ' + response.added + ' 只，已在自选 ' + response.unchanged + ' 只');
        setSelectedCodes([]);
      } catch (error) {
        message.error(error instanceof Error ? error.message : '加入未完成，请重试');
      }
    };
    if (!selectedCodes.length && selection.length > 20) {
      confirmRef.current = modal.confirm({
        title: '把全部 ' + selection.length + ' 只结果加入自选？',
        content: '如果只想跟踪部分股票，可以先勾选结果。',
        okText: '加入全部',
        cancelText: '返回选择',
        onOk: add,
      });
    } else {
      void add();
    }
  };
  const [klineQuery, setKlineQuery] = useState<
    { direction: 'backward' | 'forward'; anchorDate: string } | undefined
  >();
  const [klineRightBoundary, setKlineRightBoundary] = useState<string | undefined>();
  const [klineBars, setKlineBars] = useState<MarketBar[]>([]);

  useEffect(() => {
    if (!selectedStock) return;
    setKlineQuery({ direction: 'backward', anchorDate: selectedDate });
    setKlineRightBoundary(selectedDate);
    setKlineBars([]);
  }, [selectedDate, selectedStock]);

  const {
    data: barsData,
    isLoading: barsLoading,
    isFetching: barsFetching,
  } = useQuery({
    queryKey: ['screener-bars', selectedStock?.stock_code, klineQuery?.direction, klineQuery?.anchorDate],
    queryFn: () =>
      marketApi.getBars({
        stock_code: selectedStock!.stock_code,
        start_date: klineQuery?.direction === 'forward' ? klineQuery.anchorDate : undefined,
        end_date: klineQuery?.direction === 'backward' ? klineQuery.anchorDate : undefined,
        period: 'day',
        adjustment: 'pre',
        limit: KLINE_QUERY_LIMIT,
      }),
    enabled: !!selectedStock && !!klineQuery,
    staleTime: 300_000,
  });

  useEffect(() => {
    if (!barsData?.items?.length) return;
    setKlineBars((prev) => mergeMarketBars(prev, barsData.items));
  }, [barsData]);

  const handleLoadEarlier = useCallback((anchorDate: string) => {
    setKlineQuery((prev) =>
      prev?.direction === 'backward' && prev.anchorDate === anchorDate
        ? prev
        : { direction: 'backward', anchorDate },
    );
  }, []);

  const handleUnlockNextBar = useCallback((anchorDate: string) => {
    setKlineQuery((prev) =>
      prev?.direction === 'forward' && prev.anchorDate === anchorDate
        ? prev
        : { direction: 'forward', anchorDate },
    );
  }, []);

  const handleSaveFormula = async () => {
    const values = await form.validateFields();
    if (!expr.trim()) {
      message.error('请输入选股公式');
      return;
    }
    if (saveLock.current || !userId) return;
    saveLock.current = true;
    setSaving(true);
    const data = {
      name: values.name, description: values.description, expression: expr,
      rule_type: 'stock_select', formula_profile: profile,
    } as const;
    try {
      const validation = await formulaApi.validate(expr, profile);
      if (!validation.valid || resolveFormulaProfile(validation.formula_profile) !== profile)
        throw new Error(validation.error || '选股公式校验失败');
      requireAccount(userId);
      try {
        await formulaApi.createSaved(data);
        requireAccount(userId);
        void qc.invalidateQueries({ queryKey: ['saved-formulas'] });
        message.success('选股公式已保存');
      } catch (error) {
        message.warning(await stashOnFailure(userId, data, error));
      }
      setSaveOpen(false);
      form.resetFields();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '保存失败，请重试');
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="research-page">
      <div
        className="responsive-toolbar screen-heading"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <Space>
          <FilterOutlined style={{ fontSize: 20, color: '#16c784' }} />
          <Title level={4} style={{ margin: 0 }}>
            公式选股
          </Title>
        </Space>
        <Space>
          <Button icon={<SaveOutlined />} onClick={() => setSaveOpen(true)}>
            保存公式
          </Button>
        </Space>
      </div>

      {session.error && <Alert type="error" title={'选股失败，输入已保留 · ' + session.error} />}
      <Row gutter={24}>
        <Col xs={24} md={15}>
          <Card
            title={
              <Space>
                <ExperimentOutlined /> 选股公式
              </Space>
            }
          >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              {searchParams.has('example') && !hasStrategySource && <Tag color="cyan">示例公式 · 确认后执行</Tag>}
              {hasStrategySource && (
                <Alert
                  showIcon
                  type="info"
                  title={sourceReady ? '使用策略版本选股' : '来源未就绪，请核对策略版本'}
                  action={
                    !sourceReady ? (
                      <Button
                        onClick={() => {
                          void reloadVersion();
                          void reloadStrategy();
                        }}
                      >
                        重新加载
                      </Button>
                    ) : null
                  }
                  description={`来源：${sourceStrategy?.title || `策略 #${sourceStrategyId}`} · ${sameVersion ? versionLabel(sourceVersion.version_no, sourceVersion.id) : '—'}`}
                />
              )}
              {!hasStrategySource && (
                <Select
                  placeholder="从公式库加载选股公式"
                  style={{ width: '100%', maxWidth: 320 }}
                  allowClear
                  suffixIcon={<AppstoreOutlined />}
                  options={library.options}
                  onChange={(id) => {
                    const formula = savedStockSelectFormulas.find((f) => f.key === id);
                    if (!formula) return;
                    setExpr(formula.expression);
                  }}
                />
              )}
              {library.notices}
              <FormulaEditor
                value={expr}
                executionError={session.error}
                profile={profile}
                onChange={setExpr}
                height="160px"
                placeholder="CLOSE > MA(CLOSE,20) AND VOL > MA(VOL,5)"
              />
              <Button size="small" onClick={() => setExpr('SUM(MAIN_NET_INFLOW,5) > 0 AND DAILY_TURNOVER > 2')}>
                套用主力资金示例
              </Button>
              <Paragraph type="secondary" style={{ fontSize: 12, margin: 0 }}>
                输入 MAIN_ 或 DAILY_ 可查看新增字段。示例筛选近 5 根日 K 线主力净流入合计为正、末日换手率超过 2%
                的股票。
              </Paragraph>
            </Space>
          </Card>
        </Col>
        <Col xs={24} md={9}>
          <Card
            title={
              <Space>
                <StockOutlined /> 股票池
              </Space>
            }
          >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <Select
                value={mode}
                onChange={setMode}
                style={{ width: '100%' }}
                options={[
                  { label: '筛选股票池', value: 'filtered' },
                  { label: '手动选择股票', value: 'manual' },
                ]}
              />
              {mode === 'filtered' ? (
                <>
                  <Select
                    allowClear
                    placeholder="交易所"
                    value={exchange}
                    onChange={setExchange}
                    style={{ width: '100%' }}
                    options={exchanges.map((x) => ({ label: exchangeNames[x] ?? x, value: x }))}
                  />
                  <Select
                    showSearch
                    allowClear
                    placeholder="行业（可不选）"
                    value={industry}
                    onChange={setIndustry}
                    style={{ width: '100%' }}
                    options={industries.map((x) => ({ label: x, value: x }))}
                  />
                </>
              ) : (
                <>
                  <Select
                    aria-label="查找并添加股票"
                    placeholder="按名称或代码查找股票"
                    style={{ width: '100%' }}
                    value={undefined}
                    showSearch={{ searchValue: manualSearch, onSearch: setManualSearch, filterOption: false }}
                    loading={searching}
                    options={
                      !manualKeyword || searching
                        ? []
                        : (matchingSecurities.data?.items ?? []).map((item) => ({
                            value: item.stock_code,
                            label: `${item.stock_name} ${item.stock_code}`,
                            disabled: input.manual.split(' ').includes(item.stock_code),
                          }))
                    }
                    notFoundContent={
                      searching
                        ? '正在查询…'
                        : !manualKeyword
                          ? '输入名称或代码开始查找'
                          : matchingSecurities.isError
                            ? '股票查询失败'
                            : '没有匹配的股票'
                    }
                    onChange={(code: string) => {
                      appendCodes([code]);
                      setManualSearch('');
                    }}
                  />
                  <Space wrap>
                    <Button
                      size="small"
                      disabled={!watchlist.items.length}
                      onClick={() => appendCodes(watchlist.items.map((item) => item.stock_code))}
                    >
                      导入我的自选
                    </Button>
                    <Link to="/markets">打开股票看板</Link>
                  </Space>
                  <Input.TextArea
                    aria-label="股票代码列表"
                    rows={3}
                    value={manualCodes}
                    onChange={(event) => {
                      manualEdited.current = true;
                      setManualCodes(event.target.value);
                    }}
                    placeholder="也可批量粘贴股票代码，例如 600519 000001"
                  />
                  <Text type="secondary">
                    本次筛选 {universe.length} 只{input.ignored > 0 ? '，已忽略 ' + input.ignored + ' 只' : ''}
                  </Text>
                </>
              )}
              <div onInputCapture={event => {
                if (event.target instanceof HTMLInputElement) trading.edit(event.target.value);
              }}>
                <DatePicker aria-label="选股交易日" value={asOf} onChange={setAsOf}
                  disabledDate={trading.disabledDate} disabled={calendar.isPending || calendar.isError}
                  preserveInvalidOnBlur style={{ width: '100%' }} />
                {calendar.isPending ? <Text>正在加载交易日历</Text> : calendar.isError ? (
                  <div role="alert">无法确认交易日
                    <Button type="link" onClick={() => void calendar.refetch()}>重试日历</Button>
                  </div>
                ) : !trading.valid && <Text type="danger">请选择有效交易日</Text>}
              </div>
              <InputNumber
                min={1}
                max={1000}
                value={maxUniverse}
                onChange={(v) => setMaxUniverse(v ?? 500)}
                style={{ width: '100%' }}
                addonBefore="最多返回"
                addonAfter="只"
              />
              <Row gutter={12}>
                <Col xs={24} md={12}>
                  <Statistic title="返回上限" value={maxUniverse} suffix="只" />
                </Col>
                <Col xs={24} md={12}>
                  <Statistic title="本次返回" value={active ? rows.length : '—'} suffix="只" />
                </Col>
              </Row>
            </Space>
          </Card>
        </Col>
      </Row>

      <Card
        ref={resultsRef}
        style={{ scrollMarginTop: 65 }}
        title={
          <Space>
            <Text strong>选股结果</Text>
            {result && <Tag bordered={false}>{result.plan_type}</Tag>}
          </Space>
        }
      >
        {executed && result && (
          <div style={{ padding: '12px 16px' }}>
            <Text>
              {active ? '本次' : <Text strong type="warning">上次结果 · 只读</Text>} · {executed.date} ·{' '}
              {executed.mode === 'manual'
                ? '手动池 ' + executed.codes.length + ' 只'
                : [executed.exchange || '全部交易所', executed.industry].filter(Boolean).join(' / ')}{' '}
              · 返回 {rows.length} 只 {rows.length >= executed.limit ? '已达返回上限' : ''}
            </Text>
            <details>
              <summary>
                执行详情{session.diff.length > 0 && '（条件已修改 · ' + session.diff.join('、') + '）'}
              </summary>
              <pre style={{ whiteSpace: 'pre-wrap' }}>{executed.formula}</pre>
              {executed.profile} · {versionLabel(undefined, executed.version)} · 数据 {result.data_version} ·{' '}
              {result.formula_hash}
            </details>
          </div>
        )}
        {reusable && (
          <Button style={{ margin: 12 }} onClick={convert}>
            用此公式新建策略
          </Button>
        )}
        {result && (
          <div style={{ padding: '0 16px' }}>
            <FormulaDataNotices result={result} />
          </div>
        )}
        {!!rows.length && (
          <Space wrap size={[8, 8]} style={{ padding: '12px 16px' }}>
            <Text type="secondary">选股日 {selectedDate}</Text>
            <Button disabled={!active} loading={watchlist.pending} onClick={addResults}>
              {selectedCodes.length
                ? '加入所选 ' + selectedCodes.length + ' 只'
                : '全部加入自选（' + rows.length + '）'}
            </Button>
            <Link to="/markets/watchlist">查看自选</Link>
            {ownedStrategy && (
              <Button
                type="primary"
                disabled={!canTrack || !!savedBatch}
                loading={tracking.isPending}
                onClick={() => tracking.mutate(runId!)}
              >
                保存本次选股并跟踪
              </Button>
            )}
            {ownedStrategy && !canTrack && (
              <Text type="secondary">请用该版本原公式运行筛选或排序，再保存信号。</Text>
            )}
            {savedBatch && (
              <Link to={'/strategies/' + sourceStrategyId + '?signal_batch=' + savedBatch + '#signal-tracking'}>
                查看信号跟踪
              </Link>
            )}
          </Space>
        )}
        <Table
          className="screening-results"
          scroll={compact ? undefined : { x: 'max-content' }}
          rowKey="key"
          rowSelection={
            !active
              ? undefined
              : {
                  columnWidth: 64,
                  selectedRowKeys: selectedCodes,
                  preserveSelectedRowKeys: true,
                  onChange: (next) => setSelectedCodes(next.map(String)),
                  renderCell: (_checked, _row, _index, node) => (
                    <span onClick={(event) => event.stopPropagation()}>{node}</span>
                  ),
                }
          }
          dataSource={rows}
          onRow={(row) => ({ onClick: () => setSelectedStock(row), style: { cursor: 'pointer' } })}
          columns={
            compact
              ? [
                  {
                    title: '股票 · 分数',
                    render: (_, row) => (
                      <div>
                        <Button
                          type="link"
                          aria-label={'查看K线 ' + row.stock_name}
                          onClick={() => setSelectedStock(row)}
                        >
                          {row.stock_name}
                        </Button>
                        <span>
                          {row.stock_code} {row.score?.toFixed(4)}
                        </span>
                        <details onClick={(event) => event.stopPropagation()}>
                          <summary>更多信息</summary>
                          {exchangeNames[row.exchange] ?? row.exchange} · {row.industry}
                          <Link
                            to={stockQuotePath(row.stock_code, selectedDate)}
                            state={quoteState}
                          >
                            查看行情
                          </Link>
                        </details>
                      </div>
                    ),
                  },
                ]
              : [
                  {
                    title: '#',
                    dataIndex: 'rank',
                    width: 64,
                    render: (v: number) => (
                      <Text style={{ fontFamily: 'monospace', color: v <= 3 ? '#f0b90b' : '#8b949e' }}>{v}</Text>
                    ),
                  },
                  {
                    title: '股票代码',
                    dataIndex: 'stock_code',
                    width: 120,
                    fixed: 'left',
                    render: (v: string) => <Text style={{ fontFamily: 'monospace' }}>{v}</Text>,
                  },
                  {
                    title: '名称',
                    dataIndex: 'stock_name',
                    width: 160,
                    render: (_, row) => (
                      <Button
                        type="link"
                        aria-label={'查看K线 ' + row.stock_name}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedStock(row);
                        }}
                      >
                        {row.stock_name}
                      </Button>
                    ),
                  },
                  {
                    title: '股票看板',
                    width: 105,
                    render: (_, row) => (
                      <Link
                        to={stockQuotePath(row.stock_code, selectedDate)}
                        state={quoteState}
                        onClick={(event) => event.stopPropagation()}
                      >
                        查看行情
                      </Link>
                    ),
                  },
                  {
                    title: '交易所',
                    dataIndex: 'exchange',
                    width: 100,
                    render: (v: string) => <Tag bordered={false}>{exchangeNames[v] ?? v}</Tag>,
                  },
                  { title: '行业', dataIndex: 'industry', ellipsis: true },
                  {
                    title: '分数',
                    dataIndex: 'score',
                    width: 120,
                    align: 'right' as const,
                    render: (v?: number) =>
                      v == null ? (
                        <Text type="secondary">-</Text>
                      ) : (
                        <Text style={{ fontFamily: 'monospace', color: '#16c784' }}>{v.toFixed(4)}</Text>
                      ),
                  },
                ]
          }
          pagination={{ current: page, onChange: setPage, pageSize: 20, showSizeChanger: false }}
          locale={{ emptyText: <Empty description={phase} style={{ padding: 32 }} /> }}
        />
      </Card>

      <Modal
        title={selectedStock ? `${selectedStock.stock_code} ${selectedStock.stock_name}` : 'K线'}
        open={!!selectedStock}
        onCancel={() => setSelectedStock(null)}
        footer={null}
        width={860}
        destroyOnHidden
      >
        <KLineChart
          key={`${selectedStock?.stock_code ?? 'stock'}-${selectedDate}`}
          bars={klineBars}
          selectedDate={selectedDate}
          rightBoundaryDate={klineRightBoundary}
          loading={barsLoading || barsFetching}
          onLoadEarlier={handleLoadEarlier}
          onUnlockNext={handleUnlockNextBar}
          onRightBoundaryChange={setKlineRightBoundary}
        />
      </Modal>

      <Modal
        title="保存选股公式"
        open={saveOpen}
        onCancel={() => { if (!saveLock.current) setSaveOpen(false) }}
        onOk={handleSaveFormula}
        confirmLoading={saving}
        okText="保存"
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="name"
            label="公式名称"
            rules={[{ required: true, message: '请输入公式名称' }, { max: 40 }]}
          >
            <Input placeholder="例如：价量趋势" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input placeholder="一句话说明选股逻辑" />
          </Form.Item>
        </Form>
      </Modal>
      <ResearchActions>
        {compact && executed && (
          <Button
            onClick={() => {
              window.scrollTo(0, 0);
              document.querySelector<HTMLElement>('.cm-content')?.focus();
            }}
          >
            返回条件
          </Button>
        )}
        <span role="status">{phase}</span>
        {!!session.diff.length && <Button onClick={restore}>恢复上次条件</Button>}{' '}
        <Button
          disabled={!sourceReady || !trading.valid}
          aria-label="开始选股"
          type="primary"
          icon={<PlayCircleOutlined />}
          loading={session.pending}
          onClick={runScreen}
        >
          {session.pending ? '正在选股' : session.error ? '重试选股' : executed ? '重新选股' : '开始选股'}
        </Button>
      </ResearchActions>
    </div>
  );
}

function buildRows(result: ScreenResult | undefined): ScreenerRow[] {
  if (!result) return [];
  return (result.items ?? []).map((item, i) => ({
    key: item.stock_code,
    rank: i + 1,
    stock_code: item.stock_code,
    stock_name: item.stock_name || '-',
    exchange: item.exchange || '-',
    industry: item.industry || '-',
    score: item.score,
  }));
}
