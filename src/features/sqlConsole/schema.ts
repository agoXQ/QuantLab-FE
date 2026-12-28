import type { Table, Change } from './api'

export function quote(name: string) {
  return '"' + name.replaceAll('"', '""') + '"'
}
export function qualified(t: Pick<Table, 'schema' | 'table'>) {
  return quote(t.schema) + '.' + quote(t.table)
}

export function select(t: Table, predicate = '') {
  const order = t.primaryKey.length ? '\nORDER BY ' + t.primaryKey.map(quote).join(', ') : ''
  return (
    'SELECT ' +
    t.columns.map((c) => quote(c.name)).join(', ') +
    '\nFROM ' +
    qualified(t) +
    (predicate ? '\nWHERE ' + predicate : order + '\nLIMIT 50') +
    ';'
  )
}

export function examples(t: Table) {
  const name = qualified(t),
    keys = t.primaryKey.map((k) => quote(k) + ' = <主键值>').join(' AND ')
  const fields = t.columns.filter((c) => c.insertable).map((c) => quote(c.name))
  const field = t.columns.find((c) => c.updatable)
  return [
    ['SELECT', '查询记录', select(t)],
    ['COUNT', '统计行数', 'SELECT COUNT(*) AS total\nFROM ' + name + ';'],
    [
      'INSERT',
      '新增记录',
      fields.length
        ? 'INSERT INTO ' +
          name +
          ' (' +
          fields.join(', ') +
          ')\nVALUES (' +
          fields.map(() => '<值>').join(', ') +
          ');'
        : '',
    ],
    [
      'UPDATE',
      '修改记录',
      field && keys ? 'UPDATE ' + name + '\nSET ' + quote(field.name) + ' = <新值>\nWHERE ' + keys + ';' : '',
    ],
    ['DELETE', '删除记录', keys ? 'DELETE FROM ' + name + '\nWHERE ' + keys + ';' : ''],
  ]
}

// Only reflow ordinary SQL. Keep quoted strings and identifiers byte for byte.
export function formatSql(sql: string) {
  if (/--|\/\*|[$\\]/.test(sql)) return null
  const pieces = sql.match(/'(?:[^']|'')*'|"(?:[^"]|"")*"|[^'"]+/g) ?? []
  if (pieces.join('') !== sql) return null
  return pieces
    .map((part) =>
      /^['"]/.test(part)
        ? part
        : part
            .replace(/[ \t]+/g, ' ')
            .replace(
              /\b(select|where|from|and|or|as|order by|group by|join|limit|insert into|values|update|set|delete|is|null|in|count|min|max|sum|avg|asc|desc)\b/gi,
              (word) =>
                (/^(where|from|order by|group by|limit|values|set)$/i.test(word) ? '\n' : '') +
                word.toUpperCase(),
            )
            .replace(/\s*\n\s*/g, '\n'),
    )
    .join('')
    .trim()
}

// Generated keys aren't available from the receipt. Never guess them.
export function verification(t: Table, changes: Change[]) {
  const keys = t.primaryKey
  if (!keys.length || changes.some((c) => keys.some((k) => c.key?.[k] == null))) return ''
  const value = (v: string) => "'" + v.replaceAll("'", "''") + "'"
  const predicate =
    keys.length === 1
      ? quote(keys[0]) + ' IN (' + changes.map((c) => value(c.key[keys[0]]!)).join(', ') + ')'
      : changes
          .map((c) => '(' + keys.map((k) => quote(k) + ' = ' + value(c.key[k]!)).join(' AND ') + ')')
          .join(' OR ')
  return select(t, predicate)
}
