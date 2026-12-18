import { renderSVG } from 'uqr'
import { useEffect, useState } from 'react'
import { strings } from '../../../shared/strings'
import { api, forgetLicense, savedLicense, saveLicense } from './api'
import { DelegationsPage } from './pages/DelegationsPage'
import { FlowsPage } from './pages/FlowsPage'
import { MembersPage } from './pages/MembersPage'
import { OverviewPage } from './pages/OverviewPage'
import { SettingsPage } from './pages/SettingsPage'
import { UsagePage } from './pages/UsagePage'
import { AuditPage } from './pages/AuditPage'
import { Dot, UserAvatar } from './parts'

/** 控制台外壳：许可登录 → 6 个目的地 + 设置下沉；侧栏带分组、待办角标与健康行，SSE 推着页面刷新。 */

interface Session {
  userId: string
  name: string
  role: 'admin' | 'user'
  org: { id: string; name: string }
}

type Page = 'overview' | 'members' | 'delegations' | 'flows' | 'usage' | 'audit' | 'settings'

const ICONS: Record<Page, string> = {
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  members:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  delegations: 'M8 3 4 7l4 4M4 7h16m4 10-4 4-4-4M20 17H4',
  flows: 'M3 3h8v8H3zM13 13h8v8h-8zM7 11v4a2 2 0 0 0 2 2h4',
  usage: 'M3 3v18h18M8 17V9m5 8V5m5 12v-6',
  audit: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7zM14 2v4a2 2 0 0 0 2 2h4M10 9H8m8 4H8m8 4H8',
  settings:
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(savedLicense() ? undefined : null) // undefined: checking
  const [failed, setFailed] = useState(false)

  const check = (license: string) => {
    saveLicense(license)
    api.session().then(
      (view) => {
        if (view.role !== 'admin') throw new Error(strings().console.login.invalid)
        setSession(view)
      },
      () => {
        forgetLicense()
        setFailed(true)
        setSession(null)
      },
    )
  }
  useEffect(() => {
    // 没存过许可就直接进登录页：请求 session 只会 401
    if (!savedLicense()) {
      setSession(null)
      return
    }
    api.session().then(
      (view) => {
        if (view.role === 'admin') {
          setSession(view)
          return
        }
        forgetLicense()
        setFailed(true)
        setSession(null)
      },
      () => setSession(null),
    )
    // mount 时只跑一次；这里只碰模块级的 api 与 sessionStorage
  }, [])

  if (session === undefined) return null
  if (session === null) return <Login failed={failed} onLicense={check} />
  return (
    <Shell
      session={session}
      onLogout={() => {
        forgetLicense()
        setSession(null)
      }}
    />
  )
}

function Login({ failed, onLicense }: { failed: boolean; onLicense: (license: string) => void }) {
  const words = strings().console.login
  const [license, setLicense] = useState('')
  const [showQr, setShowQr] = useState(false)
  const submit = () => {
    if (!license.trim()) return
    onLicense(license.trim())
  }
  return (
    <div className="grid min-h-screen grid-cols-[1.2fr_1fr] items-center justify-center p-6 max-lg:grid-cols-1">
      <div className="flex flex-col items-start gap-8 pr-8 pl-12 max-lg:hidden">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-ink text-white">
            <Mark />
          </span>
        </div>
        <h1 className="text-2xl leading-snug font-semibold tracking-tight">
          {words.tagline[0]}
          <br />
          {words.tagline[1]}
        </h1>
        <div className="flex flex-col gap-4">
          {[words.featDirectory, words.featDelegation, words.featFlows].map((feat) => (
            <p key={feat} className="flex items-center gap-3 text-sm text-soft">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-bubble text-ink">
                <Dot status="completed" />
              </span>
              {feat}
            </p>
          ))}
        </div>
        <p className="mt-4 text-xs text-muted">{words.selfHosted}</p>
      </div>
      <div className="mx-auto w-full max-w-sm rounded-xl bg-surface p-6 shadow-card">
        <h2 className="text-lg font-semibold">{words.title}</h2>
        <p className="mt-1 text-sm text-muted">{words.hint}</p>
        <label className="mt-4 block text-sm font-medium">{words.field}</label>
        <input
          value={license}
          onChange={(event) => setLicense(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) submit()
          }}
          data-invalid={failed || undefined}
          className="mt-1 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm outline-none aria-invalid:border-danger"
        />
        <button onClick={submit} className="mt-3 w-full rounded-full bg-ink px-3 py-2 text-sm font-medium text-white">
          {words.submit}
        </button>
        <button
          onClick={() => setShowQr((on) => !on)}
          className="mt-2 w-full rounded-full px-3 py-1.5 text-xs text-muted"
        >
          {words.scan}
        </button>
        {showQr && license.trim() && (
          <img
            src={qrDataUrl(license.trim())}
            alt={words.field}
            className="mx-auto mt-2 size-44 rounded-md border border-line bg-white p-2"
          />
        )}
      </div>
    </div>
  )
}

const qrDataUrl = (text: string) => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(text, { border: 1 }))}`

function Mark() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 8V4H8" />
      <rect x="4" y="8" width="16" height="12" rx="2" />
      <path d="M2 14h2m16 0h2M15 13v2M9 13v2" />
    </svg>
  )
}

function Shell({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const words = strings().console.nav
  const [page, setPage] = useState<Page>('overview')
  const [revision, setRevision] = useState(0)
  const [badges, setBadges] = useState({ applications: 0, flows: 0 })

  useEffect(() => {
    // SSE 一到事件就抬 revision：各页在自己的 effect 里按它重拉；角标数单独记
    const close = api.events((event) => {
      setRevision((current) => current + 1)
      if (event.kind === 'application.created')
        setBadges((current) => ({ ...current, applications: current.applications + 1 }))
      if (event.kind === 'flow.pending') setBadges((current) => ({ ...current, flows: current.flows + 1 }))
      if (event.kind === 'application.decided')
        setBadges((current) => ({ ...current, applications: Math.max(0, current.applications - 1) }))
      if (event.kind === 'flow.decided') setBadges((current) => ({ ...current, flows: Math.max(0, current.flows - 1) }))
    })
    return close
    // mount 时订阅一次；api 是模块级
  }, [])

  const title = words[page]

  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="flex w-55 shrink-0 flex-col bg-side p-3">
        <div className="flex items-center gap-2.5 px-2 py-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-ink text-white">
            <Mark />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{session.org.name}</p>
            <p className="truncate text-xs text-muted">{words.subtitle}</p>
          </div>
        </div>
        <nav className="mt-2 flex min-h-0 flex-col gap-0.5 overflow-y-auto">
          <NavItem id="overview" page={page} setPage={setPage} label={words.overview} />
          <GroupLabel>{words.groupCollab}</GroupLabel>
          <NavItem id="members" page={page} setPage={setPage} label={words.members} badge={badges.applications} />
          <NavItem id="delegations" page={page} setPage={setPage} label={words.delegations} />
          <NavItem id="flows" page={page} setPage={setPage} label={words.flows} badge={badges.flows} />
          <GroupLabel>{words.groupInsight}</GroupLabel>
          <NavItem id="usage" page={page} setPage={setPage} label={words.usage} />
          <NavItem id="audit" page={page} setPage={setPage} label={words.audit} />
        </nav>
        <div className="mt-auto flex flex-col gap-1">
          <NavItem id="settings" page={page} setPage={setPage} label={words.settings} />
          <HealthLine />
          <div className="mt-1 flex items-center gap-2.5 border-t border-line px-2 pt-2.5">
            <UserAvatar name={session.name} size={26} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{session.name}</p>
              <p className="text-xs text-muted">
                {session.role === 'admin' ? strings().console.members.admin : strings().console.members.member}
              </p>
            </div>
            <button
              onClick={onLogout}
              title={words.logout}
              className="grid size-7 place-items-center rounded-md text-soft"
            >
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9" />
              </svg>
            </button>
          </div>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b border-line bg-surface px-6">
          <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
          <span className="text-sm text-soft">{strings().console.desc[page]}</span>
          <span className="flex-1" />
          {page !== 'settings' && (
            <span className="flex items-center gap-1.5 text-xs text-soft">
              <Dot status="running" />
              {strings().console.live}
            </span>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {page === 'overview' && <OverviewPage revision={revision} onOpen={(page) => setPage(page)} />}
          {page === 'members' && <MembersPage revision={revision} />}
          {page === 'delegations' && <DelegationsPage revision={revision} />}
          {page === 'flows' && <FlowsPage revision={revision} />}
          {page === 'usage' && <UsagePage revision={revision} />}
          {page === 'audit' && <AuditPage revision={revision} />}
          {page === 'settings' && <SettingsPage />}
        </div>
      </main>
    </div>
  )
}

function NavItem({
  id,
  page,
  setPage,
  label,
  badge = 0,
}: {
  id: Page
  page: Page
  setPage: (page: Page) => void
  label: string
  badge?: number
}) {
  return (
    <button
      aria-current={page === id}
      onClick={() => setPage(id)}
      className="flex h-8.5 items-center gap-2.5 rounded-md px-2.5 text-left text-md aria-current:bg-surface aria-current:font-semibold aria-current:shadow-card"
    >
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0 text-soft aria-current:text-ink"
      >
        <path d={ICONS[id]} />
      </svg>
      {label}
      {badge > 0 && (
        <span className="ml-auto grid h-4.5 min-w-4.5 place-items-center rounded-full bg-danger px-1 text-[10.5px] font-semibold text-white tabular-nums">
          {badge}
        </span>
      )}
    </button>
  )
}

const GroupLabel = ({ children }: { children: string }) => (
  <p className="px-2.5 pt-3 pb-1 text-xs font-medium text-muted">{children}</p>
)

function HealthLine() {
  const words = strings().console.settings
  const [connections, setConnections] = useState<number | null>(null)
  useEffect(() => {
    const read = () =>
      void api
        .health()
        .then((health) => setConnections(health.connections))
        .catch(() => undefined)
    read()
    const timer = setInterval(read, 30_000)
    return () => clearInterval(timer)
    // mount 时采样一次，之后每 30 秒；api 是模块级
  }, [])
  return (
    <div className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5">
      <Dot status={connections === null ? undefined : 'completed'} />
      <p className="text-xs text-soft">{connections === null ? '—' : `${words.deployConnections} · ${connections}`}</p>
    </div>
  )
}
