import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { App, Drawer, Modal, Table, type TableColumnsType } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined, ControlOutlined, LineChartOutlined } from '@ant-design/icons';
import TrainingIndicatorChart from '@/components/TrainingIndicatorChart';
import { trainingApi } from '@/api/training';
import type { TrainingOrder, TrainingResult, TrainingSession, TrainingTrade } from '@/types';
import { maxAffordableHands } from './trainingLimits';
import { mergeBars, mergeOrders, mergeSessionBars, mergeTrades, terminal } from './trainingSession';
import './trainingWorkspace.css';

type Ticket = Parameters<typeof trainingApi.placeOrder>[1];
type Kind = NonNullable<Ticket['order_type']>;
type Props = {
  initial: TrainingSession;
  start?: number;
  onBack: () => void;
  onFinish: (id: string, result?: TrainingResult) => Promise<void>;
  orderColumns: TableColumnsType<TrainingOrder>;
  tradeColumns: TableColumnsType<TrainingTrade>;
};
const number = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number) => (n > 0 ? '+' : '') + number(n);
const tone = (n: number) => (n > 0 ? 'gain' : n < 0 ? 'loss' : '');
const pending = (o: TrainingOrder) => o.status === 'PENDING' || o.status === 1;

function OrderTicket({
  session,
  price,
  sell,
  busy,
  send,
}: {
  session: TrainingSession;
  price: number;
  sell: number;
  busy: boolean;
  send: (ticket: Ticket) => void;
}) {
  const [kind, setKind] = useState<Kind>('MARKET');
  const [value, setValue] = useState(String(price));
  const [qty, setQty] = useState('1');
  const [error, setError] = useState('');
  const conditional = kind === 'TAKE_PROFIT' || kind === 'STOP_LOSS';
  const market = kind === 'MARKET';
  const limit = market ? price : Number(value);
  const valid = limit > 0 && Number.isFinite(limit) && (market || /^\d+(\.\d{1,2})?$/.test(value));
  const buy = valid ? maxAffordableHands(session.current_cash ?? 0, limit, session.fee_config) : 0;
  const config = session.order_config;
  function submit(side: Ticket['side']) {
    const n = Number(qty);
    const cap = side === 'BUY' ? buy : sell;
    if (!valid) return setError('请输入有效价格，最多两位小数');
    if (!Number.isSafeInteger(n) || n < 1) return setError('手数必须是正整数');
    if (n > cap) return setError('最多可' + (side === 'BUY' ? '买入' : '卖出') + ' ' + cap + ' 手');
    send({
      side,
      order_type: kind,
      hand_count: n,
      price: market ? undefined : limit,
      time_in_force: market ? 'STAGE' : conditional ? 'GTC' : 'DAY',
    });
  }
  return (
    <fieldset className="tw-form" disabled={busy} onChange={() => setError('')}>
      <label>
        委托类型
        <select
          aria-label="委托类型"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as Kind);
            setValue(String(price));
            setQty('1');
          }}
        >
          <option value="MARKET">市价</option>
          {config?.enable_limit_order !== false && <option value="LIMIT">限价</option>}
          {config?.enable_take_profit_stop_loss !== false && (
            <>
              <option value="TAKE_PROFIT">止盈</option>
              <option value="STOP_LOSS">止损</option>
            </>
          )}
        </select>
      </label>
      {!market && (
        <label>
          {conditional ? '触发价' : '委托价'}
          <input
            type="number"
            step=".01"
            min=".01"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
      )}
      <label>
        手数
        <input type="number" min="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
      </label>
      <div className="tw-pair">
        {!conditional && (
          <button
            disabled={!buy}
            onClick={() => {
              setQty(String(buy));
              setError('');
            }}
          >
            填入全部可买 · {buy} 手
          </button>
        )}
        <button
          disabled={!sell}
          onClick={() => {
            setQty(String(sell));
            setError('');
          }}
        >
          填入全部可卖 · {sell} 手
        </button>
      </div>
      <p>
        {conditional
          ? '长期有效 · 仅卖出'
          : market
            ? '按当前阶段价委托，已计入买入费用'
            : '当日有效 · 按委托价及费用计算可买手数'}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="tw-pair">
        {!conditional && (
          <button className="tw-buy" disabled={!buy} onClick={() => submit('BUY')}>
            买入
          </button>
        )}
        <button className="tw-sell" disabled={!sell} onClick={() => submit('SELL')}>
          {conditional ? '设置条件单' : '卖出'}
        </button>
      </div>
    </fieldset>
  );
}

export default function TrainingWorkspace({
  initial,
  start,
  onBack,
  onFinish,
  orderColumns,
  tradeColumns,
}: Props) {
  const { message } = App.useApp();
  const [session, setSession] = useState(initial);
  const [panel, setPanel] = useState<'orders' | 'ticket' | 'end'>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [recovery, setRecovery] = useState<'refresh' | 'advance'>();
  const awaitingAdvance = useRef(false);
  const lock = useRef(false);
  const historyLock = useRef(false);
  const mounted = useRef(true);
  const id = session.session_id;
  const [chartMenu, setChartMenu] = useState<HTMLDivElement | null>(null);
  const [narrow, setNarrow] = useState(window.innerWidth <= 840);
  useEffect(() => {
    mounted.current = true;
    const media = matchMedia('(max-width:840px)');
    const change = () => setNarrow(media.matches);
    media.addEventListener('change', change);
    const root = document.getElementById('root');
    if (root) root.inert = true;
    document.body.classList.add('training-active');
    return () => {
      mounted.current = false;
      media.removeEventListener('change', change);
      if (root) root.inert = false;
      document.body.classList.remove('training-active');
    };
  }, []);

  async function loadHistory(before: number) {
    if (historyLock.current) return;
    historyLock.current = true;
    setLoading(true);
    try {
      const data = await trainingApi.listSessionBars(id, { before_bar_index: before, limit: 80 });
      setSession((s) => ({
        ...s,
        revealed_bars: mergeBars(
          data.bars.filter((b) => b.bar_index < before),
          s.revealed_bars,
        ),
        has_more_history: data.has_more,
      }));
    } catch {
      message.error('加载历史 K 线失败，请重试');
    } finally {
      historyLock.current = false;
      setLoading(false);
    }
  }

  function apply(next: TrainingSession) {
    if (next.session_id !== id) throw new Error('训练会话已改变，请刷新');
    setSession((s) => mergeSessionBars(next, s.revealed_bars, s.has_more_history));
  }
  async function sync() {
    const latest = await trainingApi.getSession(id);
    apply(latest);
    const unchanged =
      latest.current_stage === session.current_stage && latest.current_bar_index === session.current_bar_index;
    if (!unchanged) awaitingAdvance.current = false;
    setRecovery(awaitingAdvance.current ? 'advance' : undefined);
    if (terminal(latest)) await onFinish(id);
  }
  // Acknowledged orders are never resubmitted, even if the separate advance request fails.
  async function act(action: 'advance' | 'end' | 'refresh' | Ticket | { cancel: string }) {
    if (
      lock.current ||
      (recovery === 'refresh' && action !== 'refresh') ||
      (recovery === 'advance' && action !== 'advance')
    )
      return;
    lock.current = true;
    setBusy(true);
    let placed: TrainingSession | undefined;
    try {
      if (action === 'refresh' || terminal(session)) {
        await sync();
        setPanel(undefined);
        return;
      }
      if (action === 'end') {
        const result = await trainingApi.complete(id);
        setPanel(undefined);
        await onFinish(id, result);
        return;
      }
      if (typeof action === 'object' && 'cancel' in action) {
        const data = await trainingApi.cancelOrder(id, action.cancel);
        apply(data.session);
        return;
      }
      if (action !== 'advance') {
        const data = await trainingApi.placeOrder(id, action);
        apply(data.session);
        if (data.order?.status === 'REJECTED' || data.order?.status === 5) {
          message.error(data.order.reject_reason || '委托被拒绝');
          return;
        }
        setPanel(undefined);
        placed = data.session;
        awaitingAdvance.current = true;
        if (terminal(placed)) {
          await onFinish(id);
          return;
        }
        if (!mounted.current) return;
      }
      const { session: next, result } = await trainingApi.advance(id);
      apply(
        placed
          ? {
              ...next,
              orders: mergeOrders(placed.orders, next.orders),
              trades: mergeTrades(placed.trades, next.trades),
            }
          : next,
      );
      awaitingAdvance.current = false;
      setRecovery(undefined);
      if (result || terminal(next)) await onFinish(id, result);
    } catch (err) {
      if (!mounted.current) return;
      message.warning(
        placed ? '委托已提交，正在核对进度' : err instanceof Error ? err.message : '操作失败，正在刷新状态',
      );
      try {
        if (action === 'refresh') throw err;
        await sync();
      } catch {
        setRecovery('refresh');
        setPanel(undefined);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const bars = session.revealed_bars;
  const bar = bars.at(-1);
  const price = bar?.partial ? bar.open : (bar?.close ?? bar?.open ?? 0);
  const chartBars = useMemo(
    () => (session.blind_mode ? bars.map((b) => ({ ...b, trade_date: undefined })) : bars),
    [bars, session.blind_mode],
  );
  const previous = bars.at(-2)?.close;
  const pos = session.position;
  const shares = pos?.total_quantity ?? 0;
  const sell = Math.floor((pos?.available_quantity ?? 0) / 100);
  const profit = (session.current_asset ?? 0) - (session.initial_asset ?? 0);
  const rate = session.initial_asset ? signed((profit * 100) / session.initial_asset) + '%' : '—';
  const day = start == null ? undefined : session.current_bar_index - start + 1;
  const closing = session.current_stage === 2 || session.current_stage === 'CLOSE_STAGE';
  const last = closing && !!day && day === session.bar_count;
  const target = last ? '本局结算' : closing ? '次日开盘' : '今日收盘';
  const stage = closing ? '收盘阶段' : '开盘阶段';
  const blocked = busy || !!recovery || terminal(session);
  const recent = session.trades.at(-1);
  const count = session.orders.filter(pending).length;
  const buy = (ratio: number) => maxAffordableHands(session.current_cash * ratio, price, session.fee_config);
  const quick = [buy(0.5), buy(1), Math.floor(sell / 2), sell];
  const stats = [
    ['可用资金', number(session.current_cash ?? 0)],
    [
      '仓位',
      session.current_asset ? Math.round((100 * (pos?.market_value ?? 0)) / session.current_asset) + '%' : '—',
    ],
    ['持仓', shares / 100 + ' 手'],
    ['持仓成本', shares ? number(pos?.avg_cost_price ?? 0) : '—'],
    ['账户总值', number(session.current_asset ?? 0)],
    ['浮动盈亏', signed(pos?.unrealized_pnl ?? 0)],
  ];
  const panelClose = () => {
    if (!busy) setPanel(undefined);
  };
  return createPortal(
    <div className="tw">
      <div className="tw-header">
        <button aria-label="返回训练看板" disabled={busy} onClick={onBack}>
          <ArrowLeftOutlined /> <span className="tw-wide">训练看板</span>
        </button>
        <strong className="tw-wide">
          <LineChartOutlined /> K 线训练
        </strong>
        <b>
          第 {day ?? '—'} / {session.bar_count || '—'} 天
        </b>
        <progress className="tw-wide" value={day ?? 0} max={session.bar_count || 1} />
        <span className="tw-tag">● {stage}</span>
        <button onClick={() => setPanel('end')} disabled={blocked}>
          结束训练
        </button>
      </div>
      <div className="tw-body">
        <section className="tw-chart">
          <div className="tw-quote">
            <strong>{session.display_name || '盲练'} · 日 K</strong>
            <b>{number(price)}</b>
            {!!previous && <span className={tone(price - previous)}>{signed(100 * (price / previous - 1))}%</span>}
            {narrow && <div className="tw-menu-slot" ref={setChartMenu} />}
          </div>
          <TrainingIndicatorChart sessionId={session.session_id}
            workspace narrow={narrow} chartMenu={chartMenu}
            blind={session.blind_mode}
            bars={chartBars}
            trades={session.trades}
            trainingStartBarIndex={start}
            costPrice={shares ? pos?.avg_cost_price : undefined}
            initialVisibleBars={narrow ? 38 : 78}
            hasMoreHistory={!!session.has_more_history}
            loadingHistory={loading}
            onLoadEarlier={loadHistory}
          />
          <div className="tw-foot">
            <span aria-live="polite">
              {recent
                ? '最近' +
                  (recent.side === 'SELL' || recent.side === 2 ? '卖出' : '买入') +
                  ' ' +
                  recent.quantity +
                  ' 股 @ ' +
                  number(recent.price)
                : '暂无成交'}
            </span>
            <button onClick={() => setPanel('orders')}>
              委托与成交{count ? ' · ' + count + ' 待成交' : ''} ›
            </button>
          </div>
        </section>
        <section className="tw-side">
          <div className="tw-account">
            <div className="tw-pnl">
              <small>本局收益 (¥)</small>
              <strong className={tone(profit)}>{signed(profit)}</strong>
              <b className={tone(profit)}>{rate}</b>
            </div>
            {stats.map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <b>{value}</b>
              </div>
            ))}
          </div>
          <div className="tw-actions">
            <div className="tw-row">
              <b>快捷交易</b>
              <small>
                可卖 {sell} 手{!!pos?.today_buy_quantity && ' · ' + pos.today_buy_quantity + ' 股次日可卖'}
                {!!pos?.frozen_quantity && ' · 冻结 ' + pos.frozen_quantity + ' 股'}
              </small>
            </div>
            <div className="tw-quick">
              {['半仓买入', '全仓买入', '半仓卖出', '全部卖出'].map((label, i) => (
                <button
                  key={label}
                  disabled={blocked || quick[i] < 1}
                  className={i < 2 ? 'tw-buy' : 'tw-sell'}
                  onClick={() =>
                    act({
                      side: i < 2 ? 'BUY' : 'SELL',
                      order_type: 'MARKET',
                      hand_count: quick[i],
                      time_in_force: 'STAGE',
                    })
                  }
                >
                  {label}
                  <small>{quick[i]} 手</small>
                </button>
              ))}
            </div>
            <div className="tw-pair">
              <button className="tw-custom" disabled={blocked} onClick={() => setPanel('ticket')}>
                <ControlOutlined /> 自定义委托
              </button>
              <button
                className="tw-next"
                disabled={busy}
                onClick={() => act(recovery === 'refresh' ? 'refresh' : 'advance')}
              >
                {terminal(session)
                  ? '查看结算'
                  : recovery === 'refresh'
                    ? '刷新状态'
                    : recovery === 'advance'
                      ? '继续推进'
                      : last
                        ? '结束并结算'
                        : '观望至' + target}{' '}
                <ArrowRightOutlined />
              </button>
            </div>
            <small role="status">
              {recovery === 'refresh'
                ? '状态未确认，请刷新后核对委托'
                : recovery === 'advance'
                  ? '委托已提交，仅需推进阶段'
                  : busy
                    ? '正在同步训练状态…'
                    : '委托成功后自动进入' + target + ' · 买入已计费用'}
            </small>
          </div>
        </section>
      </div>
      <Drawer
        placement={narrow ? 'bottom' : 'right'}
        size={panel === 'orders' ? (narrow ? '78%' : 740) : narrow ? 'auto' : 410}
        title={panel === 'orders' ? '委托与成交' : '自定义委托'}
        open={panel === 'ticket' || panel === 'orders'}
        destroyOnHidden
        onClose={panelClose}
      >
        {panel === 'ticket' && (
          <>
            <div className="tw-tag">
              {stage} 现价 ¥{number(price)} 提交后进入{target}
            </div>
            <OrderTicket session={session} price={price} sell={sell} busy={busy} send={act} />
          </>
        )}
        {panel === 'orders' && (
          <>
            <h3>本局委托</h3>
            <Table
              rowKey="order_id"
              scroll={{ x: 'max-content' }}
              size="small"
              pagination={false}
              dataSource={session.orders}
              columns={[
                {
                  title: '操作',
                  fixed: 'left',
                  render: (_, o: TrainingOrder) =>
                    pending(o) ? (
                      <button className="tw-cancel" disabled={blocked} onClick={() => act({ cancel: o.order_id })}>
                        撤单
                      </button>
                    ) : null,
                },
                ...orderColumns,
              ]}
            />
            <h3>成交明细</h3>
            <Table
              rowKey="trade_id"
              scroll={{ x: 'max-content' }}
              size="small"
              pagination={false}
              dataSource={session.trades}
              columns={tradeColumns}
            />
          </>
        )}
      </Drawer>
      <Modal
        open={panel === 'end'}
        title="提前结束本局？"
        okText="结束并复盘"
        cancelText="继续训练"
        confirmLoading={busy}
        onCancel={panelClose}
        onOk={() => act('end')}
      >
        当前持仓 {shares} 股，本局收益 {signed(profit)} 元。结束后剩余持仓将按训练规则结算，无法继续本局。
      </Modal>
    </div>,
    document.body,
  );
}
