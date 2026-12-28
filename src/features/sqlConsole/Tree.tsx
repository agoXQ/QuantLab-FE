import { useState } from 'react'
import { Dropdown } from 'antd'
import { Icon } from './Icon'
import type { Table, Target } from './api'
import { qualified } from './schema'

export function environment(t: Target) {
  return /^(prod|production)$/i.test(t.env) ? '生产' : t.env
}
export function Badge({ target }: { target: Target }) {
  return (
    <span className="badge env">
      <span className="dot" />
      {environment(target)}
    </span>
  )
}
export function Tree({
  targets,
  target,
  selectTarget,
  close,
  selected,
  selectTable,
  load,
  insert,
  tables,
  error,
  retry,
  disabled,
  write,
}: {
  targets: Target[]
  target: Target
  selectTarget: (t: Target) => void
  close: () => void
  selected?: Table
  selectTable: (t: Table) => void
  load: (t: Table) => void
  insert: (name: string) => void
  tables?: Table[]
  error: string
  retry: () => void
  disabled: boolean
  write: boolean
}) {
  const [filter, setFilter] = useState('')
  const [fold, setFold] = useState<string[]>([])
  const [closed, setClosed] = useState(false)
  const visible = tables?.filter((t) =>
    [t.schema, t.table, ...t.columns.map((c) => c.name)].some((s) =>
      s.toLowerCase().includes(filter.trim().toLowerCase()),
    ),
  )
  const groups = [...new Set(visible?.map((t) => t.schema))]
  return (
    <aside>
      <div className="objects">
        <div className="between">
          <h2>数据库对象</h2>
          <span className="grow" />
          <Badge target={target} />
          <button className="mobile icon" aria-label="收起目录" onClick={close}>
            <Icon name="x" />
          </button>
        </div>
        <Dropdown
          trigger={['click']}
          menu={{
            items: targets.map((t) => ({
              key: t.targetId,
              label: (
                <div className="line">
                  <span>{t.database}</span> · {environment(t)}
                </div>
              ),
              onClick: () => selectTarget(t),
            })),
          }}
        >
          <button id="database" aria-label="选择数据库">
            <Icon name="db" className="green" />
            <span className="grow cut" title={target.database}>
              {target.database}
            </span>
            <Icon name="down" />
          </button>
        </Dropdown>
        <label className="line search">
          <Icon name="search" />
          <input
            id="filter"
            type="search"
            placeholder="搜索表或字段"
            aria-label="搜索表或字段"
            autoComplete="off"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setFold([])
              setClosed(false)
            }}
          />
          <kbd>/</kbd>
        </label>
      </div>
      <div id="tree">
        {error ? (
          <div className="empty">
            <p>{error}</p>
            <button onClick={retry}>重试</button>
          </div>
        ) : !tables ? (
          <p>正在加载目录…</p>
        ) : !tables.length ? (
          <p>暂无可用表</p>
        ) : !visible?.length ? (
          <p>未找到匹配的表或字段</p>
        ) : (
          groups.map((schema) => {
            const rows = visible.filter((t) => t.schema === schema),
              collapsed = fold.includes(schema)
            return (
              <div key={schema}>
                <button
                  className="schema"
                  aria-expanded={!collapsed}
                  onClick={() => setFold(collapsed ? fold.filter((f) => f !== schema) : [...fold, schema])}
                >
                  {collapsed ? <Icon name="right" /> : <Icon name="down" />}
                  <Icon name="folder" />
                  {schema}
                  <span className="num">{rows.length}</span>
                </button>
                {!collapsed &&
                  rows.map((t) => {
                    const chosen = t === selected,
                      expanded = chosen && !closed
                    return (
                      <div key={qualified(t)}>
                        <div className="tree-row">
                          <button
                            className={'table-row' + (chosen ? ' chosen' : '')}
                            disabled={disabled}
                            aria-expanded={expanded}
                            onClick={() => {
                              setClosed(expanded)
                              selectTable(t)
                            }}
                          >
                            {expanded ? <Icon name="down" /> : <Icon name="right" />}
                            <Icon name="grid" />
                            <span className="cut">{t.table}</span>
                          </button>
                          <button
                            disabled={disabled}
                            className="load"
                            title={'载入 ' + t.table + ' 查询'}
                            aria-label={'载入 ' + t.table + ' 查询'}
                            onClick={() => {
                              setClosed(false)
                              load(t)
                            }}
                          >
                            <Icon name="code" />
                          </button>
                        </div>
                        {expanded && (
                          <div className="fields">
                            <small>{write ? t.actions.join(' · ') : '只读'}</small>
                            {t.columns.map((c) => {
                              const pk = t.primaryKey?.includes(c.name)
                              const rights = [
                                pk && '主键',
                                write && c.insertable && '可新增',
                                write && c.updatable && '可修改',
                              ]
                                .filter(Boolean)
                                .join(' · ')
                              return (
                                <button
                                  key={c.name}
                                  className="field"
                                  disabled={disabled}
                                  onClick={() => insert(c.name)}
                                  title={[c.name, c.type, rights].filter(Boolean).join(' · ')}
                                >
                                  {pk ? (
                                    <Icon name="key" className="key" />
                                  ) : (
                                    <Icon
                                      name={
                                        /int|numeric/.test(c.type)
                                          ? 'hash'
                                          : /date|time/.test(c.type)
                                            ? 'time'
                                            : 'text'
                                      }
                                    />
                                  )}
                                  <span className="cut grow">{c.name}</span>
                                  <span className="type">{c.type}</span>
                                  {rights && <small>{pk ? '主键' : rights.replace('可', '')}</small>}
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })}
              </div>
            )
          })
        )}
      </div>
      <footer className="between">
        <span className="line">
          <Icon name="db" />
          PostgreSQL 16
        </span>
        <span>{write ? '已授权读写' : '只读'}</span>
      </footer>
    </aside>
  )
}
