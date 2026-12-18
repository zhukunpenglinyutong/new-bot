import { z } from 'zod'
import { useEffect, useState } from 'react'
import { SharedFlow, SharedFlowDetail } from '../../../../shared/platform/sharedFlow'
import { strings } from '../../../../shared/strings'
import { api } from '../api'
import { Drawer } from '../Drawer'
import { Card, dateOf, Empty, Pill, SearchField, timeOf, UserAvatar } from '../parts'

type Tab = 'all' | 'pending'

/** 流程库：全部 / 待审核两个页签；行点开右侧抽屉看步骤与版本，待审的原地通过或拒绝。 */
export function FlowsPage({ revision }: { revision: number }) {
  const words = strings().console.flows
  const [tab, setTab] = useState<Tab>('all')
  const [flows, setFlows] = useState<z.infer<typeof SharedFlow>[]>([])
  const [needle, setNeedle] = useState('')
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    void revision // the SSE bump is the dependency itself: every bump (and the mount) refetches
    void api
      .get('/v1/flows')
      .then((view) => setFlows(z.object({ flows: z.array(SharedFlow) }).parse(view).flows))
      .catch(() => undefined)
  }, [revision])

  const decide = async (flowId: string, approve: boolean) => {
    await api.post(`/console/api/flows/${flowId}/decision`, { approve })
    setFlows(z.object({ flows: z.array(SharedFlow) }).parse(await api.get('/v1/flows')).flows)
  }

  const low = needle.trim().toLowerCase()
  const pending = flows.filter((flow) => flow.status === 'pending')
  const visible = tab === 'pending' ? pending : flows
  const matches = visible.filter((flow) => !low || `${flow.authorName}/${flow.name}`.toLowerCase().includes(low))

  return (
    <div className="flex min-h-full flex-col">
      <div role="tablist" aria-label={strings().console.nav.flows} className="flex gap-1 pb-3">
        {(
          [
            { id: 'all', label: words.tabAll, count: flows.length },
            { id: 'pending', label: words.tabPending, count: pending.length },
          ] as const
        ).map((each) => (
          <button
            key={each.id}
            role="tab"
            aria-selected={tab === each.id}
            onClick={() => setTab(each.id)}
            className="flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm text-soft aria-selected:bg-ink aria-selected:text-white"
          >
            {each.label}
            {each.count > 0 && <span className="opacity-60 tabular-nums">{each.count}</span>}
          </button>
        ))}
        <span className="flex-1" />
        <SearchField value={needle} onChange={setNeedle} placeholder={words.search} width="w-65" />
      </div>
      <p className="flex items-center gap-1.5 pb-3 text-xs text-muted">
        <svg
          viewBox="0 0 24 24"
          width="13"
          height="13"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z" />
        </svg>
        {strings().console.settings.flowReviewHint}
      </p>
      <Card>
        {matches.length === 0 ? (
          <Empty text={tab === 'pending' ? words.pendingEmpty : words.empty} />
        ) : (
          matches.map((flow) => (
            <button
              key={flow.id}
              onClick={() => setPicked(flow.id)}
              className="flex w-full items-center gap-3 border-t border-line p-3.5 text-left first:border-t-0 hover:bg-canvas"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-accent/10 text-accent">
                <svg
                  viewBox="0 0 24 24"
                  width="17"
                  height="17"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="3" width="8" height="8" rx="2" />
                  <path d="M7 11v4a2 2 0 0 0 2 2h4" />
                  <rect x="13" y="13" width="8" height="8" rx="2" />
                </svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <b className="truncate text-md font-semibold">{flow.name}</b>
                  <StatusTag status={flow.status} latest={flow.latestVersion} />
                </span>
                <span className="mt-0.5 block truncate text-xs text-soft">
                  {words.botLine(
                    flow.authorName,
                    flow.latestVersion,
                    `${strings().console.flows.installs(flow.installCount)} · ${words.updated(dateOf(flow.latestPublishedAt))}`,
                  )}
                </span>
              </span>
              <span className="w-14 shrink-0 text-right" title={words.installs(flow.installCount)}>
                <b className="text-md font-semibold tabular-nums">{flow.installCount}</b>
              </span>
            </button>
          ))
        )}
      </Card>
      <FlowDrawer flows={flows} picked={picked} onClose={() => setPicked(null)} onDecide={decide} />
    </div>
  )
}

const StatusTag = ({ status, latest }: { status: string; latest: number }) => {
  const words = strings().console.flows
  if (status === 'pending') return <Pill tone="warn">{words.pendingTag(latest)}</Pill>
  if (status === 'approved') return <Pill tone="ok">{words.onShelf}</Pill>
  if (status === 'retired') return <Pill tone="quiet">{words.retired}</Pill>
  return <Pill tone="bad">{words.rejected}</Pill>
}

function FlowDrawer({
  flows,
  picked,
  onClose,
  onDecide,
}: {
  flows: z.infer<typeof SharedFlow>[]
  picked: string | null
  onClose: () => void
  onDecide: (flowId: string, approve: boolean) => Promise<void>
}) {
  const words = strings().console.drawer
  const flowWords = strings().console.flows
  const [detail, setDetail] = useState<z.infer<typeof SharedFlowDetail> | null>(null)
  const open = picked !== null
  useEffect(() => {
    if (!picked) {
      setDetail(null)
      return
    }
    void api
      .get(`/v1/flows/${picked}`)
      .then((view) => setDetail(SharedFlowDetail.parse(view)))
      .catch(() => undefined)
  }, [picked])
  const summary = flows.find((flow) => flow.id === picked)
  const busy = detail === null
  return (
    <Drawer open={open} onClose={onClose} labelledBy="flow-drawer-title">
      {summary && (
        <>
          <div className="flex items-start gap-3 border-b border-line p-4.5 pb-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-accent/10 text-accent">
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="8" height="8" rx="2" />
                <path d="M7 11v4a2 2 0 0 0 2 2h4" />
                <rect x="13" y="13" width="8" height="8" rx="2" />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 id="flow-drawer-title" className="truncate text-lg font-semibold">
                  {summary.name}
                </h2>
                <StatusTag status={summary.status} latest={summary.latestVersion} />
              </div>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                <UserAvatar name={summary.authorName} size={16} />
                {flowWords.botLine(summary.authorName, summary.latestVersion, flowWords.installs(summary.installCount))}
              </p>
            </div>
            <button onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-full text-muted">
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4.5">
            <div>
              <p className="mb-1.5 text-xs font-medium text-soft">{words.flowWhen}</p>
              <p className="text-md leading-relaxed">{summary.when}</p>
            </div>
            {detail && (
              <>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-soft">{words.flowSteps}</p>
                  <ol className="flex flex-col gap-1.5">
                    {(detail.versions[0]?.steps ?? []).map((step, index) => (
                      <li key={step} className="grid grid-cols-[20px_1fr] items-start gap-2 text-sm leading-relaxed">
                        <span className="mt-0.5 grid size-5 place-items-center rounded-full bg-bubble text-[11px] font-semibold text-soft tabular-nums">
                          {index + 1}
                        </span>
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>
                {(detail.versions[0]?.notes ?? []).length > 0 && (
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-soft">{words.flowNotes}</p>
                    <p className="text-sm leading-relaxed text-soft">{detail.versions[0]?.notes.join('；')}</p>
                  </div>
                )}
              </>
            )}
            {summary.dependencyNote && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-soft">{words.flowDependency}</p>
                <p className="text-sm text-soft">{summary.dependencyNote}</p>
              </div>
            )}
            {detail && (
              <div className="mt-auto">
                <p className="mb-1.5 text-xs font-medium text-soft">{words.flowVersions}</p>
                <ul className="flex flex-col">
                  {detail.versions.map((version) => (
                    <li
                      key={version.version}
                      className="flex items-center gap-2.5 border-t border-line py-1.5 text-xs first:border-t-0"
                    >
                      <span className="w-7 font-semibold">v{version.version}</span>
                      <span className="text-soft">{timeOf(version.publishedAt)}</span>
                      {version.reviewerName ? (
                        <span className="ml-auto text-soft">{version.reviewerName}</span>
                      ) : (
                        <Pill tone="warn">{flowWords.tabPending}</Pill>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {busy && <p className="py-6 text-center text-sm text-muted">…</p>}
          </div>
          {summary.status === 'pending' && (
            <div className="flex items-center gap-2 border-t border-line px-4.5 py-2.5">
              <button
                disabled={busy}
                onClick={() => void onDecide(summary.id, true)}
                className="rounded-full bg-ink px-4 py-1 text-sm font-medium text-white"
              >
                {words.flowApprove}
              </button>
              <button
                disabled={busy}
                onClick={() => void onDecide(summary.id, false)}
                className="rounded-full bg-surface px-4 py-1 text-sm text-danger shadow-ring"
              >
                {words.flowReject}
              </button>
              <span className="flex-1" />
              <button onClick={onClose} className="rounded-full px-3 py-1 text-sm text-soft">
                {words.close}
              </button>
            </div>
          )}
        </>
      )}
    </Drawer>
  )
}
