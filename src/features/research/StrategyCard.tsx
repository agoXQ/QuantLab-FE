import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Dropdown, Tag } from 'antd';
import { DownOutlined, EditOutlined, FileTextOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { historicalSummary, type Asset } from '@/api/researchHub';
import { strategyApi } from '@/api/strategy';
import { versionLabel } from './hub';
import { Metrics } from './Metrics';
import { jobLabel } from './shared/backtestLabels';
import type { Target } from './RunDialog';
import StrategyShare from './StrategyShare';

export default function StrategyCard({
  asset: a,
  uid,
  warning,
  open,
  children,
}: {
  asset: Asset;
  uid: number;
  warning: boolean;
  open: (t: Target) => void;
  children: ReactNode;
}) {
  const nav = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setExpanded(false);
      trigger.current?.focus();
    };
    document.addEventListener('keydown', dismiss, true);
    return () => document.removeEventListener('keydown', dismiss, true);
  }, [expanded]);
  const [selected, select] = useState<number>();
  const directory = useQuery({
    queryKey: ['strategy-versions', a.id, uid],
    queryFn: () => strategyApi.listVersions(a.id),
    enabled: expanded || !!selected,
    staleTime: 30000,
    retry: false,
  });
  const versions = directory.data?.filter(
    (v) => v.strategy_id === a.id && Number.isSafeInteger(v.id) && v.id > 0,
  );
  const malformed =
    versions &&
    (versions.length !== directory.data?.length ||
      new Set(versions.map((v) => v.id)).size !== versions.length);
  const vid = selected ?? a.version_id;
  const history = vid !== a.version_id;
  const chosen = versions?.find((x) => x.id === vid);
  const invalid = !!vid && !!versions && (!chosen || !!malformed);
  const label = versionLabel(chosen?.version_no ?? (!history ? a.version : undefined), vid);
  const run = useQuery({
    queryKey: ['strategy-backtests', a.id, uid, 'card', vid],
    enabled: history && !invalid,
    queryFn: ({ signal }) => historicalSummary(uid, a.id, vid, signal),
    retry: false,
  });
  const summary = history ? run.data : a.summary;
  const mismatched =
    !!summary &&
    (summary.version_id !== vid || (summary.strategy_id != null && summary.strategy_id !== a.id));
  const path = '/strategies/' + a.id;
  const single = versions?.length === 1 && versions[0].id === a.version_id && !invalid;
  const multiple = versions && versions.length > 1 && !malformed && !directory.isError;
  function menuItems() {
    if (directory.isFetching) return [{ key: 'pending', label: '加载版本中…', disabled: true }];
    if (directory.isError) return [{ key: 'retry', label: '加载失败，重试' }];
    if (!versions?.length || malformed || (versions.length === 1 && versions[0].id !== a.version_id))
      return [{ key: 'retry', label: '版本不可用，重试' }];
    if (single)
      return [
        { key: 'current', label: label + ' · 当前版本', disabled: true },
        { key: 'only', label: <span role="status">暂无历史版本</span>, disabled: true },
      ];
    return [
      ...versions.map((v) => ({
        key: String(v.id),
        label: versionLabel(v.version_no, v.id) + (v.id === a.version_id ? ' · 当前版本' : ' · 历史版本'),
      })),
      ...(versions.length >= 50 ? [{ key: 'limit', label: '仅显示最近 50 个版本', disabled: true }] : []),
    ];
  }
  return (
    <article className="entry single-strategy">
      <div>
        <h3>
          {a.name} <Tag color="blue">单策略</Tag>
        </h3>
        <div className="version-picker">
          {!a.version_id ? (
            <small>未保存版本</small>
          ) : (
            <Dropdown
              trigger={['click']}
              open={expanded}
              onOpenChange={(next, info) => {
                if (info.source === 'trigger') setExpanded(next);
              }}
              menu={{
                className: 'strategy-directory',
                items: menuItems(),
                style: { maxHeight: 'min(360px,60vh)', overflowY: 'auto' },
                selectedKeys: [String(vid)],
                onClick: ({ key }) => {
                  if (directory.isFetching) return;
                  if (key === 'retry') {
                    void directory.refetch();
                    return;
                  }
                  if (!versions?.some((v) => v.id === +key)) return;
                  select(+key === a.version_id ? undefined : +key);
                  setExpanded(false);
                  trigger.current?.focus();
                },
              }}
            >
              <Button
                ref={trigger}
                aria-haspopup="menu"
                aria-expanded={expanded}
                aria-label={multiple ? '切换版本' : '查看版本'}
                size="small"
              >
                <span className="picker-label" title={label}>
                  {label}
                </span>
                <span className="picker-icon" aria-hidden>
                  {multiple && <DownOutlined />}
                </span>
              </Button>
            </Dropdown>
          )}
          <small>
            {history
              ? '历史版本 · 当前为 ' + versionLabel(a.version, a.version_id)
              : a.published
                ? '已发布'
                : '草稿'}
          </small>
        </div>
      </div>
      <div>
        {invalid ? (
          <small>版本不可用，请重新选择</small>
        ) : history && run.isFetching ? (
          <small>正在加载该版回测…</small>
        ) : history && run.isError ? (
          <Button type="link" onClick={() => run.refetch()}>
            {run.error?.message === '回测版本不匹配'
              ? '摘要加载失败，数据不匹配，请重试'
              : '摘要加载失败，重试'}
          </Button>
        ) : mismatched ? (
          <small>回测数据不匹配</small>
        ) : summary?.has_report ? (
          <Metrics s={summary} />
        ) : (
          <small>
            {!history && warning ? (
              '摘要暂不可用'
            ) : !vid ? (
              '暂无回测'
            ) : !summary ? (
              history ? (
                '该版本未回测'
              ) : (
                '当前版本未回测'
              )
            ) : summary.status === 'COMPLETED' || summary.status === 'SUCCESS' ? (
              '暂无报告'
            ) : summary.status === 'FAILED' ? (
              '回测失败'
            ) : (
              <>回测状态 · {jobLabel(summary.status)}</>
            )}
          </small>
        )}
      </div>
      <div className="flow">
        <Button icon={<EditOutlined />} onClick={() => nav(path + '/edit')}>
          {history ? '编辑最新版' : '编辑'}
        </Button>
        <Button
          icon={<PlayCircleOutlined />}
          className="accent"
          disabled={!vid || invalid || chosen?.can_execute_strategy === false}
          onClick={() => open({ id: a.id, version: vid, title: a.name + ' · ' + label })}
        >
          回测
        </Button>
        <Button
          icon={<FileTextOutlined />}
          disabled={invalid}
          onClick={() => nav(path + (vid ? '?version_id=' + vid : ''))}
        >
          详情
        </Button>
        <StrategyShare
          sid={a.id}
          currentId={a.version_id}
          version={invalid ? undefined : vid}
          currentLabel={versionLabel(a.version, a.version_id)}
          onCurrent={() => select(undefined)}
        />
        {children}
      </div>
    </article>
  );
}
