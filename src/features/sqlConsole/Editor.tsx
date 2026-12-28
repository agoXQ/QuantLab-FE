import { useMemo } from 'react'
import { isolateHistory } from '@codemirror/commands'
import CodeMirror, { EditorView, type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { PostgreSQL, sql } from '@codemirror/lang-sql'
import { Icon } from './Icon'
import { Dropdown } from 'antd'
import { examples, formatSql } from './schema'
import type { Table } from './api'

export type Tab = { id: number; table?: Table; write: boolean; read: string; drafts: Record<string, string> }
export function blank(id: number, table?: Table, read = ''): Tab {
  return { id, table, read, write: false, drafts: {} }
}
export function draft(tab: Tab) {
  return tab.write ? (tab.drafts[JSON.stringify([tab.table?.schema, tab.table?.table])] ?? '') : tab.read
}
export function withSql(tab: Tab, sql: string) {
  if (!tab.write) return { ...tab, read: sql }
  return { ...tab, drafts: { ...tab.drafts, [JSON.stringify([tab.table?.schema, tab.table?.table])]: sql } }
}

export function Zoom({ label, max, onClick }: { label: string; max: boolean; onClick: () => void }) {
  return (
    <button
      className="icon"
      aria-label={(max ? '还原' : '放大') + label}
      title={(max ? '还原' : '放大') + label}
      onClick={onClick}
    >
      {max ? <Icon name="min" /> : <Icon name="max" />}
    </button>
  )
}

export function Editor({
  tabs,
  tab,
  locked,
  busy,
  ready,
  canWrite,
  max,
  selectTab,
  create,
  remove,
  change,
  run,
  zoom,
  notify,
  editorRef,
}: {
  tabs: Tab[]
  tab: Tab
  locked: boolean
  busy: boolean
  ready: boolean
  canWrite: boolean
  max: boolean
  selectTab: (id: number) => void
  create: () => void
  remove: (id: number) => void
  change: (next: Tab) => void
  run: () => void
  zoom: () => void
  notify: (s: string) => void
  editorRef: React.RefObject<ReactCodeMirrorRef | null>
}) {
  const extensions = useMemo(
    () => [
      sql({ dialect: PostgreSQL }),
      syntaxHighlighting(
        HighlightStyle.define([
          { tag: [tags.name, tags.variableName], color: '#8bc6ff' },
          { tag: tags.keyword, color: '#c19aff' },
          { tag: tags.string, color: '#87dfb9' },
          { tag: tags.number, color: '#ffb878' },
          { tag: tags.comment, color: '#8097a1' },
        ]),
      ),
      EditorView.contentAttributes.of({
        'aria-label': 'SQL 语句',
        spellcheck: 'false',
        autocomplete: 'off',
        autocorrect: 'off',
        autocapitalize: 'off',
      }),
    ],
    [],
  )
  const current = draft(tab)
  const ex = tab.table ? examples(tab.table) : []
  function format() {
    const view = editorRef.current?.view
    if (!view) return
    const formatted = formatSql(current)
    if (formatted === null) {
      notify('含注释或特殊引号的语句请手动排版')
      return
    }
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: formatted },
      annotations: isolateHistory.of('full'),
    })
    view.focus()
  }
  const runLabel = tab.write ? '预览变更' : '运行查询'
  return (
    <section className={'panel' + (max ? ' max' : '')} id="editor" aria-label="SQL 编辑器">
      <div className="panelbar between">
        <div className="files">
          <div id="files">
            {tabs.map((t) => (
              <div className={'file' + (t.id === tab.id ? ' on' : '')} key={t.id}>
                <button disabled={locked} onClick={() => selectTab(t.id)}>
                  <Icon name="code" />
                  查询 {t.id}
                </button>
                <button
                  disabled={locked}
                  aria-label={'关闭查询 ' + t.id}
                  className="close"
                  onClick={() => remove(t.id)}
                >
                  <Icon name="x" />
                </button>
              </div>
            ))}
          </div>
          <button
            id="add"
            className="icon"
            disabled={locked}
            aria-label="新建查询"
            title="新建查询"
            onClick={create}
          >
            <Icon name="plus" />
          </button>
        </div>
        <div className="line editor-tools">
          <Dropdown
            trigger={['click']}
            menu={{
              items: ex.map(([action, label, text], i) => ({
                key: action,
                label: action + ' · ' + label,
                disabled: !text || (i >= 2 && (!canWrite || !tab.table?.actions.includes(action))),
                onClick: () => change(withSql({ ...tab, write: i >= 2 }, text)),
              })),
            }}
          >
            <button id="examples" disabled={busy || !ex.length}>
              <Icon name="book" />
              SQL 示例
            </button>
          </Dropdown>
          <div className="sep" />
          <button
            className="icon"
            disabled={busy}
            aria-label="格式化 SQL"
            title="格式化 SQL"
            onClick={format}
          >
            <Icon name="align" />
          </button>
          <Zoom label="编辑器" max={max} onClick={zoom} />
        </div>
      </div>
      <div id="pad">
        <CodeMirror
          ref={editorRef}
          key={JSON.stringify([
            tab.id,
            tab.write,
            tab.write && tab.table?.schema,
            tab.write && tab.table?.table,
          ])}
          height="100%"
          theme="none"
          value={current}
          extensions={extensions}
          basicSetup={{ foldGutter: false, autocompletion: false }}
          readOnly={busy}
          onChange={(value) => change(withSql(tab, value))}
          placeholder="输入 SQL，或从上方选择示例"
        />
      </div>
      <div className="between editor-foot">
        <div className="line">
          <div className="seg" aria-label="执行模式">
            <button
              aria-label="查询"
              aria-pressed={!tab.write}
              className={tab.write ? '' : 'on'}
              disabled={busy}
              onClick={() => change({ ...tab, write: false })}
            >
              <Icon name="search" />
              查询
            </button>
            <button
              aria-label="写入"
              aria-pressed={tab.write}
              className={tab.write ? 'on write' : 'write'}
              disabled={busy || !canWrite}
              onClick={() => change({ ...tab, write: true })}
            >
              <Icon name="pencil" />
              写入
            </button>
          </div>
          <span id="hint">{tab.write ? '先预览，再确认 · 最多 100 行' : '最多返回 500 行'}</span>
        </div>
        <div className="line">
          <button
            id="clean"
            className="icon"
            disabled={busy}
            aria-label="清空 SQL"
            title="清空 SQL"
            onClick={() => change(withSql(tab, ''))}
          >
            <Icon name="trash" />
          </button>
          <button
            id="run"
            className={'primary' + (tab.write ? ' write' : '')}
            disabled={!ready || busy || !current.trim() || (tab.write && !canWrite)}
            aria-label={runLabel}
            onClick={run}
          >
            {tab.write ? <Icon name="eye" /> : <Icon name="play" />}
            {busy ? '正在执行…' : runLabel}
            <kbd>{/Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'} ↵</kbd>
          </button>
        </div>
      </div>
    </section>
  )
}
