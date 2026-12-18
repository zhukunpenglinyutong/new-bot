import { useEffect, useState } from 'react'
import { strings } from '../../../../shared/strings'
import { api } from '../api'
import { Card, Chip, Chips, Empty, SearchField, timeOf, UserAvatar } from '../parts'

interface AuditRowView {
  seq: number
  actorName: string
  action: string
  target: string
  detail: unknown
  at: string
}

const CATEGORY: Record<string, 'admission' | 'delegation' | 'flow' | 'user' | 'settings'> = {
  admission: 'admission',
  delegation: 'delegation',
  flow: 'flow',
  user: 'user',
  card: 'user',
  org: 'settings',
}

const categoryOf = (action: string) => {
  const head = action.split('.')[0]
  return CATEGORY[head] ?? 'settings'
}

/** 审计日志：append-only。按域筛选 + 搜索，往下翻页看更早的。 */
export function AuditPage({ revision }: { revision: number }) {
  const words = strings().console.audit
  const [rows, setRows] = useState<AuditRowView[]>([])
  const [filter, setFilter] = useState<'all' | 'admission' | 'delegation' | 'flow' | 'user' | 'settings'>('all')
  const [needle, setNeedle] = useState('')

  useEffect(() => {
    if (revision === 0) return
    void api
      .audit()
      .then((fresh) => setRows(fresh))
      .catch(() => undefined)
    // 台账类事件落审计时顺带刷新；revision 0 是首挂，交给下面的首拉
  }, [revision])

  useEffect(() => {
    void api
      .audit()
      .then((fresh) => setRows(fresh))
      .catch(() => undefined)
    // mount 时拉第一页；api 是模块级
  }, [])

  const counts = (which: 'all' | 'admission' | 'delegation' | 'flow' | 'user' | 'settings') =>
    rows.filter((row) => which === 'all' || categoryOf(row.action) === which).length
  const low = needle.trim().toLowerCase()
  const matches = rows.filter(
    (row) =>
      (filter === 'all' || categoryOf(row.action) === filter) &&
      (!low ||
        `${row.actorName}/${row.action}/${row.target}/${JSON.stringify(row.detail)}`.toLowerCase().includes(low)),
  )
  const oldest = rows.at(-1)?.seq
  const loadMore = () =>
    void api
      .audit(oldest !== undefined ? oldest - 1 : undefined)
      .then((older) => setRows((current) => [...current, ...older]))
      .catch(() => undefined)

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex items-center gap-2.5 pb-3">
        <Chips>
          {(
            [
              ['all', words.all],
              ['admission', words.catAdmission],
              ['delegation', words.catDelegation],
              ['flow', words.catFlow],
              ['user', words.catUser],
              ['settings', words.catSettings],
            ] as const
          ).map(([which, label]) => (
            <Chip key={which} pressed={filter === which} onClick={() => setFilter(which)}>
              {label} <span className="opacity-60 tabular-nums">{counts(which)}</span>
            </Chip>
          ))}
        </Chips>
        <span className="flex-1" />
        <SearchField value={needle} onChange={setNeedle} placeholder={words.search} width="w-65" />
      </div>
      <Card className="overflow-x-auto">
        {matches.length === 0 ? (
          <Empty text={words.empty} />
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th className="px-3.5 py-2.5 font-medium">{words.at}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.actor}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.action}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.target}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.detail}</th>
              </tr>
            </thead>
            <tbody>
              {matches.slice(0, 100).map((row) => (
                <tr key={row.seq} className="border-b border-line last:border-none">
                  <td className="px-3.5 py-2 text-xs whitespace-nowrap text-muted">{timeOf(row.at)}</td>
                  <td className="px-3.5 py-2">
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      {row.actorName ? (
                        <>
                          <UserAvatar name={row.actorName} size={18} />
                          {row.actorName}
                        </>
                      ) : (
                        <span className="grid size-4.5 place-items-center rounded-full bg-ink text-[10px] text-white">
                          {strings().console.audit.system.slice(0, 1)}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="px-3.5 py-2">
                    <span className="rounded-xs bg-bubble px-1.5 py-0.5 font-mono text-xs">{row.action}</span>
                  </td>
                  <td className="max-w-50 truncate px-3.5 py-2 font-mono text-xs text-soft">{row.target || '—'}</td>
                  <td className="max-w-90 truncate px-3.5 py-2 text-xs text-muted" title={JSON.stringify(row.detail)}>
                    {row.detail ? JSON.stringify(row.detail) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {oldest !== undefined && matches.length >= 100 && (
        <button
          onClick={loadMore}
          className="mx-auto mt-4 flex items-center gap-1.5 rounded-full bg-surface px-4 py-1.5 text-sm shadow-ring"
        >
          {words.loadMore}
        </button>
      )}
    </div>
  )
}
