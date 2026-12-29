/// <reference types="vite/client" />
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Alert, Button, DatePicker, InputNumber, Modal, Segmented, Slider, Spin, Switch, Tag } from 'antd';
import { AreaChartOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { apiClient } from '@/api/client';
import { limits, normalize, selection, barIndex, canPublish, coverageLabel, type FactorCoverage } from '@/utils/pattern';
import { stockQuotePath } from '@/utils/stocks';
import { useTokenStore } from '@/store/auth';
import './patternScreen.css';

type Bar = { date: string; open: number; high: number; low: number; close: number; volume: number };
type Series = { code: string; name: string; bars: Bar[] };
const labels = {
  shape: '价格轮廓',
  candle: 'K 线结构',
  volume: '成交量',
  ma: '均线结构',
  amplitude: '涨跌幅度',
};
type Dim = keyof typeof labels;
const dims = Object.keys(labels) as Dim[];
const initial = { shape: 40, candle: 20, volume: 20, ma: 10, amplitude: 10 };
type Preview = FactorCoverage & { source: string; as_of: string; revision: string; reference: Series };
type Item = Series & { total: number; scores: Record<Dim, number | null> };
type Results = Preview & {
  items: Item[];
  hits: number;
  valid: number;
  scanned: number;
  excluded: Record<string, number>;
  weights: Record<Dim, number>;
};
const reasons: Record<string, string> = {
  history: '历史不足',
  factor: '缺少因子',
  invalid: '价格异常',
  suspended: '截止日无成交',
};

function Chart({
  bars,
  range,
  onSelect,
}: {
  bars: Bar[];
  range?: [number, number];
  onSelect?: (v: [number, number]) => void;
}) {
  const anchor = useRef<number | null>(null);
  const width = 800,
    dx = width / bars.length;
  const min = Math.min(...bars.map((b) => b.low)),
    max = Math.max(...bars.map((b) => b.high));
  const volume = Math.max(1, ...bars.map((b) => b.volume));
  const y = (v: number) => (max === min ? 85 : 156 - (144 * (v - min)) / (max - min));
  function index(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return barIndex(e.clientX - box.left, box.width, bars.length);
  }
  return (
    <svg
      className={range ? 'ps-chart ps-select' : 'ps-chart'}
      viewBox="0 0 800 220"
      preserveAspectRatio="none"
      aria-label="前复权日 K 与成交量"
      onPointerDown={(e) => {
        if (!onSelect) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        anchor.current = index(e);
      }}
      onPointerMove={(e) => {
        if (anchor.current != null) onSelect?.(selection(anchor.current, index(e)));
      }}
      onPointerUp={(e) => {
        if (anchor.current != null) onSelect?.(selection(anchor.current, index(e)));
        anchor.current = null;
      }}
      onPointerCancel={() => {
        anchor.current = null;
      }}
    >
      {[12, 60, 108, 156, 170, 218].map((h) => (
        <line key={h} x2={width} y1={h} y2={h} stroke="currentColor" opacity=".09" />
      ))}
      {bars.map((b, i) => {
        const color = b.close >= b.open ? '#e05850' : '#13a38c',
          x = (i + 0.5) * dx,
          v = (42 * b.volume) / volume;
        return (
          <g key={b.date} fill={color}>
            <title>
              {b.date} 开 {b.open.toFixed(2)} 高 {b.high.toFixed(2)} 低 {b.low.toFixed(2)} 收{' '}
              {b.close.toFixed(2)} 量 {b.volume}
            </title>
            <line x1={x} x2={x} y1={y(b.high)} y2={y(b.low)} stroke={color} />
            <rect
              x={x - dx * 0.34}
              width={dx * 0.68}
              y={y(Math.max(b.open, b.close))}
              height={Math.max(1.4, Math.abs(y(b.open) - y(b.close)))}
            />
            <rect x={x - dx * 0.34} width={dx * 0.68} y={216 - v} height={v} opacity=".65" />
          </g>
        );
      })}
      {range && (
        <rect
          x={range[0] * dx}
          width={(range[1] - range[0] + 1) * dx}
          y={1}
          height={218}
          fill="#3578ed"
          fillOpacity=".11"
          stroke="#3578ed"
          strokeWidth="2"
        />
      )}
    </svg>
  );
}

function Comparison({ result, item }: { result: Results; item: Item }) {
  const [overlay, setOverlay] = useState(false);
  const series = [result.reference, item];
  return (
    <section className="ps-box">
      <div className="ps-row">
        <strong>形态对比 · {item.total.toFixed(1)} 分</strong>
        <Segmented
          value={overlay ? '收盘叠加' : '并排日 K'}
          options={['并排日 K', '收盘叠加']}
          onChange={(v) => setOverlay(v === '收盘叠加')}
        />
        <a href={stockQuotePath(item.code, result.as_of)} target="_blank" rel="noreferrer">
          新窗口查看个股 ↗
        </a>
      </div>
      <div className="ps-scroll">
        <div className="ps-pair">
          {series.map((s, i) => (
            <div key={s.code}>
              <b style={{ color: i ? '#d58220' : '#3578ed' }}>
                {i ? '匹配' : '参考'} · {s.name} {s.code}
              </b>
              <div className="ps-note">
                {s.bars[0].date} — {s.bars.at(-1)?.date}
              </div>
              {!overlay && <Chart bars={s.bars} />}
            </div>
          ))}
        </div>
      </div>
      {overlay && (
        <>
          <svg className="ps-chart" viewBox="0 0 800 220" preserveAspectRatio="none">
            {series.map((s, i) => (
              <polyline
                key={s.code}
                fill="none"
                stroke={i ? '#d58220' : '#3578ed'}
                strokeWidth="3"
                strokeDasharray={i ? '7 3' : undefined}
                points={normalize(s.bars.map((b) => b.close))
                  .map((v, j) => [4 + (j * 792) / (s.bars.length - 1), 210 - v * 200].join(','))
                  .join(' ')}
              />
            ))}
          </svg>
          <div className="ps-note">按交易日序号对齐 · 收盘价按各自区间归一化</div>
        </>
      )}
      <div className="ps-grid">
        {dims.map((k) => (
          <div key={k}>
            {labels[k]} · {(result.weights[k] * 100).toFixed(1)}%<br />
            <b>{item.scores[k]?.toFixed(1) ?? '未参与'}</b>
          </div>
        ))}
      </div>
    </section>
  );
}

type Props = { code: string; date?: string; codes: string[] };
function Panel({ code, date, codes }: Props) {
  const [sample, setSample] = useState(false);
  const [end, setEnd] = useState(date);
  const [pool, setPool] = useState('all');
  const [weights, setWeights] = useState(initial);
  const [threshold, setThreshold] = useState(85);
  const [range, setRange] = useState<[number, number]>();
  const [result, setResult] = useState<Results>();
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [chosen, choose] = useState(0);
  const current = useRef<AbortController | null>(null);
  const user = useTokenStore((s) => s.userId);
  const preview = { stock_code: code, end: end ?? '', sample };
  const query = useQuery({
    queryKey: ['pattern-preview', preview],
    retry: false,
    staleTime: 0,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) =>
      (await apiClient.get<Preview>('/markets/pattern-bars', { params: preview, signal })).data,
  });
  const data = query.data;
  const bars = data?.reference.bars ?? [];
  const [a, b] = (range && range[1] < bars.length ? range : undefined) ?? [
    Math.max(0, bars.length - 30),
    bars.length - 1,
  ];
  const length = b - a + 1;
  const sum = Object.values(weights).reduce((acc, w) => acc + w, 0);
  useEffect(() => () => current.current?.abort(), []);
  function clear(reset = false) {
    current.current?.abort();
    setRunning(false);
    setResult(undefined);
    setError('');
    choose(0);
    if (reset) setRange(undefined);
  }
  async function run() {
    if (!data) return;
    clear();
    const request = new AbortController();
    current.current = request;
    setRunning(true);
    try {
      const { data: response } = await apiClient.post<Results>(
        '/markets/pattern-screen',
        {
          preview,
          revision: data.revision,
          start: bars[a].date,
          end: bars[b].date,
          weights,
          min_score: threshold,
          universe: pool,
          guest_codes: pool === 'watchlist' && !user ? codes : [],
        },
        { signal: request.signal },
      );
      if (canPublish(request, current.current)) setResult(response);
    } catch (e) {
      if (canPublish(request, current.current)) setError(e instanceof Error ? e.message : '请求失败');
    } finally {
      if (canPublish(request, current.current)) setRunning(false);
    }
  }
  return (
    <div className="ps">
      <div className="ps-row">
        <strong>{code} · 前复权日线</strong>
        <DatePicker
          aria-label="预览截止日"
          placeholder="预览截止日"
          value={end ? dayjs(end) : null}
          onChange={(v) => {
            clear(true);
            setEnd(v?.format('YYYY-MM-DD'));
          }}
        />
        {import.meta.env.DEV && (
          <label className="ps-row">
            <Switch
              checked={sample}
              aria-label="历史样本"
              onChange={(v) => {
                clear(true);
                setSample(v);
              }}
            />{' '}
            历史样本
          </label>
        )}
        {data && (
          <span className="ps-note">
            {data.factor_source === 'daoshare' ? coverageLabel(data) : data.source} · 候选截止 {data.as_of}
          </span>
        )}
      </div>
      {sample && (
        <Alert
          type="warning"
          showIcon
          title="历史样本 · 使用本地历史库内嵌因子，不代表最新行情或正式批次。"
        />
      )}
      {data && data.factor_source !== 'daoshare' && coverageLabel(data) && <div className="ps-note">{coverageLabel(data)}</div>}
      {data && !sample && <span className="ps-note">按最近完整批次匹配，未完成的交易日不参与计算。</span>}
      {data && end && end !== bars.at(-1)?.date && (
        <Alert type="info" title={`预览截止日无可用行情，实际结束日为 ${bars.at(-1)?.date}，请核对选区。`} />
      )}
      {query.isLoading && <Spin />}
      {query.isError && (
        <Alert
          type="error"
          showIcon
          title={query.error.message}
          action={<Button onClick={() => query.refetch()}>重试</Button>}
        />
      )}
      {data && (
        <>
          <section className="ps-box">
            <div className="ps-row">
              <b>{data.reference.name}</b>
              <Tag color={limits(length) ? 'blue' : 'red'}>{length} 根</Tag>
              {[a, b].map((n, i) => (
                <select
                  key={i}
                  aria-label={i ? '结束交易日' : '起始交易日'}
                  value={n}
                  onChange={(e) => {
                    clear();
                    setRange(selection(+e.target.value, i ? a : b));
                  }}
                >
                  {bars.map((bar, j) => (
                    <option key={bar.date} value={j}>
                      {bar.date}
                    </option>
                  ))}
                </select>
              ))}
              <Button size="small" onClick={() => clear(true)}>
                最近 30 根
              </Button>
              <span className="ps-note">拖动框选 10–60 根 · 上方调整预览截止日</span>
            </div>
            <Chart
              bars={bars}
              range={[a, b]}
              onSelect={(v) => {
                clear();
                setRange(v);
              }}
            />
            <div className="ps-row ps-end ps-note">
              <span>{bars[0].date}</span>
              <span>{bars.at(-1)?.date}</span>
            </div>
          </section>
          <div className="ps-grid">
            {dims.map((k) => (
              <div key={k}>
                <div className="ps-row ps-end">
                  {labels[k]}
                  <b>{weights[k] || '关闭'}</b>
                </div>
                <Slider
                  ariaLabelForHandle={labels[k]}
                  value={weights[k]}
                  onChange={(v) => {
                    clear();
                    setWeights({ ...weights, [k]: v });
                  }}
                />
              </div>
            ))}
          </div>
          <div className="ps-row">
            <Segmented
              options={[
                { label: '全部 A 股', value: 'all' },
                { label: '自选股', value: 'watchlist' },
              ]}
              value={pool}
              onChange={(v) => {
                clear();
                setPool(v);
              }}
            />
            最低分{' '}
            <InputNumber
              aria-label="最低分"
              min={0}
              max={100}
              value={threshold}
              onChange={(v) => {
                clear();
                setThreshold(v ?? 0);
              }}
            />
            <Button
              onClick={() => {
                clear();
                setWeights(initial);
              }}
            >
              重置权重
            </Button>
            <Button type="primary" loading={running} disabled={!sum || !limits(length)} onClick={run}>
              {running ? '匹配中' : '开始匹配'}
            </Button>
            {running && <Button onClick={() => clear()}>取消</Button>}
            <span className="ps-note">
              {!sum
                ? '至少启用一项权重'
                : !limits(length)
                  ? '请选择 10–60 根日线'
                  : '权重按比例计算，0 表示关闭'}
            </span>
          </div>
          {error && (
            <Alert
              type="error"
              title={error}
              action={
                <Button
                  onClick={() => {
                    clear(true);
                    query.refetch();
                  }}
                >
                  刷新预览
                </Button>
              }
            />
          )}
          {result && (
            <>
              <div className="ps-row">
                <strong>命中 {result.hits} 只</strong>
                <span>
                  扫描 {result.scanned} · 有效 {result.valid} · 排除 {result.scanned - result.valid}
                </span>
                {Object.entries(result.excluded).map(([k, v]) => (
                  <Tag key={k}>
                    {reasons[k]} {v}
                  </Tag>
                ))}
                <span className="ps-note">截至 {result.as_of} · 最多展示 50 只 · 相似分不代表上涨概率</span>
              </div>
              {!result.items.length ? (
                <Alert type="info" title="没有命中，请降低最低分或调整权重。" />
              ) : (
                <div className="ps-results">
                  <div className="ps-list">
                    {result.items.map((s, i) => (
                      <button key={s.code} aria-pressed={i === chosen} onClick={() => choose(i)}>
                        <span>
                          {i + 1}. {s.name} <small>{s.code}</small>
                        </span>
                        <b>{s.total.toFixed(1)}</b>
                      </button>
                    ))}
                  </div>
                  <Comparison result={result} item={result.items[chosen]} />
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

export default function PatternScreen({ present = button => button, ...props }: Props & {
  present?: (button: React.ReactElement) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const user = useTokenStore((s) => s.userId);
  return (
    <>
      {present(<Button aria-label="形态选股" icon={<AreaChartOutlined />} onClick={() => setOpen(true)}>
        形态选股
      </Button>)}
      <Modal
        title="形态选股"
        open={open}
        width={1120}
        footer={null}
        onCancel={() => setOpen(false)}
        style={{ top: 24 }}
      >
        <Panel key={JSON.stringify([props.code, user, props.codes])} {...props} />
      </Modal>
    </>
  );
}
