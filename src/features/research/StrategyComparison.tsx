import StrategyFormulaDiff from './StrategyFormulaDiff';
import { comparisonScope } from './strategyDiff';
import { useLayoutEffect, useImperativeHandle, useRef, type RefObject, useState, useId } from 'react';
import { Dropdown, Pagination, Tag } from 'antd';
import { EllipsisOutlined } from '@ant-design/icons';
import { Link, useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { formulaProfileLabel } from '@/dsl/profile';
import type { StrategyVersion } from '@/types';
import { versionLabel } from './hub';
import { completed, type IndexedRuns } from './strategyReview';
import { jobLabel, jobColor } from './shared/backtestLabels';

export function destinations(sid: number, id: number) {
  const query = '?strategy_id=' + sid + '&version_id=' + id;
  return {
    screen: '/formulas/screener' + query,
    train: '/trainings' + query,
    backtest: '/strategies/' + sid + '/backtest?version_id=' + id,
  };
}
function pct(n?: number) {
  return n == null || !Number.isFinite(n) ? '—' : (100 * n).toFixed(2) + '%';
}
function label(v: StrategyVersion) {
  return versionLabel(v.version_no, v.id);
}
type Props = {
  sid: number;
  previewId?: number;
  directorySize: number;
  checking: boolean;
  retryPinned?: () => void;
  versions: StrategyVersion[];
  current?: number;
  selected?: number | null;
  choose: (id?: number) => void;
  data?: IndexedRuns;
  retry?: () => void;
};
export function Comparison({
  sid,
  previewId,
  directorySize,
  checking,
  retryPinned,
  versions,
  current,
  selected,
  choose,
  data,
  retry,
}: Props) {
  const nav = useNavigate();
  const size = 3;
  const diffId = useId();
  const [expanded, expand] = useState(false);
  const scope = comparisonScope(versions, sid, checking ? undefined : previewId);
  const pair = scope.pair;
  if (expanded && !pair) expand(false);
  const startPage = Math.max(
    1,
    Math.floor(versions.findIndex((v) => v.id === (selected ?? current)) / size) + 1,
  );
  // The requested row may arrive after the first render, including on a deep link.
  const [cursor, setCursor] = useState({ selected, startPage, page: startPage });
  const reset = cursor.selected !== selected || cursor.startPage !== startPage;
  if (reset) setCursor({ selected, startPage, page: startPage });
  const page = reset ? startPage : Math.min(cursor.page, Math.max(1, Math.ceil(versions.length / size)));
  return (
    <section className="comparison">
      <div className="title compare-heading">
        <h3>版本表现对比</h3>
        {retry ? (
          <button className="plain link" onClick={retry}>
            统计加载失败，重试
          </button>
        ) : (
          <span className={data?.next_cursor ? 'faint history-limit' : 'faint recent-caption'}>
            {data?.next_cursor ? '仅统计最近 ' + data.items.length + ' 条' : '各版最近完成的回测'}
          </span>
        )}
        {pair ? (
          <button
            type="button"
            className="scope push diff-toggle"
            aria-expanded={expanded}
            aria-controls={diffId}
            onClick={(e) => {
              expand(!expanded);
              e.currentTarget.focus();
            }}
          >
            公式对比
          </button>
        ) : scope.notice ? (
          <span className="diff-notice push">{scope.notice}</span>
        ) : null}
        <button
          className={pair || scope.notice ? 'scope' : 'scope push'}
          aria-pressed={selected === undefined}
          onClick={() => choose()}
        >
          全部版本
        </button>
      </div>
      <div className="versionline header">
        <span>版本</span>
        <span className="created">创建日期</span>
        <span className="profile">公式口径</span>
        <span className="jobcount">完成 / 总数</span>
        <span>累计收益</span>
        <span>最大回撤</span>
        <span>夏普</span>
        <span />
      </div>
      {versions.slice((page - 1) * size, page * size).map((v) => {
        const group = data?.versions.get(v.id);
        const report = group?.report;
        const paths = destinations(v.strategy_id, v.id);
        const date = v.created_at ? dayjs.unix(v.created_at).format('YYYY-MM-DD') : '—';
        const profile = formulaProfileLabel(v.formula_profile);
        const active = v.id === selected;
        const name = label(v);
        const disabled = v.can_execute_strategy === false;
        return (
          <div key={v.id} className={'versionline' + (active ? ' active' : '')}>
            <span className="vername">
              {name}
              {current === v.id && <small>最新</small>}
            </span>
            <span className="created">{date}</span>
            <span className="profile">{profile}</span>
            <span className="jobcount">
              {data ? (group?.finished ?? 0) + ' / ' + (group?.count ?? 0) : '—'}
            </span>
            <span className={report?.total_return == null ? '' : report.total_return >= 0 ? 'mint' : 'neg'}>
              {pct(report?.total_return)}
            </span>
            <span className={report?.max_drawdown == null ? '' : 'neg'}>
              {pct(report?.max_drawdown == null ? undefined : -Math.abs(report.max_drawdown))}
            </span>
            <span>{report?.sharpe_ratio?.toFixed(2) ?? '—'}</span>
            <button
              className="choose"
              aria-pressed={active}
              aria-label={'切换到 ' + name}
              onClick={() => choose(v.id)}
            />
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'info', label: date + ' · ' + profile, disabled: true },
                  { key: paths.screen, label: '选股', disabled },
                  { key: paths.train, label: '训练', disabled },
                  { key: paths.backtest, label: '回测', disabled },
                ],
                onClick: ({ key }) => nav(key),
              }}
            >
              <button className="more plain" aria-label={name + ' 操作'}>
                <EllipsisOutlined />
              </button>
            </Dropdown>
          </div>
        );
      })}
      {retryPinned && (
        <button className="plain hint" onClick={retryPinned}>
          链接版本加载失败，重试
        </button>
      )}
      {directorySize >= 50 && (
        <div className="hint">目录仅列最近 50 个版本，另含链接指定的历史版本（如有）。</div>
      )}
      <Pagination
        size="small"
        hideOnSinglePage
        pageSize={size}
        current={page}
        total={versions.length}
        showSizeChanger={false}
        onChange={(page) => setCursor({ selected, startPage, page })}
      />
      {pair && (
        <div id={diffId} hidden={!expanded}>
          <StrategyFormulaDiff key={previewId} initial={pair} versions={scope.versions} expanded={expanded} />
        </div>
      )}
    </section>
  );
}
export function Records({
  data,
  versions,
  scope,
  trendJobId,
  pick,
  locator,
  retry,
}: {
  data?: IndexedRuns;
  versions: StrategyVersion[];
  scope: string;
  trendJobId?: number;
  pick?: (id: number) => void;
  locator: RefObject<((id: number) => boolean) | null>;
  retry?: () => void;
}) {
  const [requestedPage, setPage] = useState(1);
  const [focus, setFocus] = useState<{ id: number }>();
  const ref = useRef<HTMLElement>(null);
  const rows = data?.items ?? [];
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(rows.length / 5)));
  useImperativeHandle(locator, () => (id) => {
    const i = rows.findIndex((row) => row.id === id);
    if (i < 0 || !data?.reports.has(id)) return false;
    setPage(Math.floor(i / 5) + 1);
    setFocus({ id });
    return true;
  });
  useLayoutEffect(() => {
    if (!focus) return;
    const target = ref.current?.querySelector<HTMLButtonElement>('button[data-job="' + focus.id + '"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
    target
      ?.closest('tr')
      ?.animate([{ backgroundColor: '#28715c' }, { backgroundColor: '#163535' }], { duration: 900 });
  }, [focus]);
  return (
    <section className="records" ref={ref}>
      <div className="title">
        <h3>关联回测</h3>
        <span className="context">{scope}</span>
        {data && (
          <span className="push faint">
            {data.next_cursor ? '最近' : '共'} <b>{rows.length}</b> 次 已完成{' '}
            <b>{rows.filter((j) => completed(j.status)).length}</b> 次
          </span>
        )}
      </div>
      {retry ? (
        <button className="plain hint" onClick={retry}>
          加载失败，重试
        </button>
      ) : !rows.length ? (
        <div className="hint">{data ? '暂无关联回测' : '正在加载回测…'}</div>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>任务</th>
                <th>版本</th>
                <th className="range">回测区间</th>
                <th className="return">累计收益</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice((page - 1) * 5, page * 5).map((j) => {
                const summary = data?.reports.get(j.id);
                const selectable =
                  !!pick &&
                  !!summary &&
                  Number.isSafeInteger(j.id) &&
                  j.id > 0 &&
                  Number.isSafeInteger(j.version_id) &&
                  j.version_id > 0;
                const current = j.id === trendJobId;
                const value = summary?.total_return;
                const color =
                  value == null || !Number.isFinite(value) || value === 0 ? '' : value > 0 ? 'mint' : 'neg';
                return (
                  <tr
                    key={j.id}
                    className={current ? 'trend-source' : undefined}
                    data-selectable={selectable || undefined}
                    onClick={selectable ? () => pick(j.id) : undefined}
                  >
                    <td>
                      <span>#{j.id}</span>
                    </td>
                    <td>
                      {versionLabel(versions.find((v) => v.id === j.version_id)?.version_no, j.version_id)}
                    </td>
                    <td className="range">
                      {j.start_date} 至 {j.end_date}
                    </td>
                    <td className={'return ' + color}>{pct(value)}</td>
                    <td>
                      <Tag color={jobColor(j.status)}>{jobLabel(j.status)}</Tag>
                    </td>
                    <td>
                      {selectable ? (
                        <button
                          className="plain pick"
                          data-job={j.id}
                          aria-pressed={current}
                          aria-label={'看走势 #' + j.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            pick(j.id);
                          }}
                        >
                          {current ? '已选中' : '看走势'}
                        </button>
                      ) : (
                        <span className="unavailable">无走势</span>
                      )}
                      <Link
                        className="link"
                        onClick={(event) => event.stopPropagation()}
                        to={'/backtests/' + j.id}
                      >
                        详情
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="records-note">回测区间可能不同，收益未年化。</div>
          <Pagination
            size="small"
            hideOnSinglePage
            pageSize={5}
            current={page}
            total={rows.length}
            showSizeChanger={false}
            onChange={setPage}
          />
        </>
      )}
    </section>
  );
}
