import type { ReactNode } from 'react'
import { PALETTE } from '../../../shared/bot'
import type { DelegationStatus } from '../../../shared/platform/delegation'
import { strings } from '../../../shared/strings'

/** 控制台通用的零件：胶囊、chips、搜索框、表格、头像、状态点、图表。页面只管拼。 */

export function Pill({ tone, children }: { tone?: 'ok' | 'warn' | 'bad' | 'quiet'; children: ReactNode }) {
  return (
    <span
      data-tone={tone}
      className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-1.5 text-[11.5px] font-medium whitespace-nowrap data-[tone=ok]:bg-accent/10 data-[tone=ok]:text-accent data-[tone=warn]:bg-working/12 data-[tone=warn]:text-working-ink data-[tone=bad]:bg-danger/10 data-[tone=bad]:text-danger-ink data-[tone=quiet]:bg-bubble data-[tone=quiet]:text-soft"
    >
      {children}
    </span>
  )
}

/** 状态胶囊：带状态点。控制台与桌面端同一套状态色约定。 */
export function StatusPill({ status, overdue }: { status: DelegationStatus; overdue?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Pill tone={toneOf(status)}>
        <Dot status={status} />
        {statusLabel(status)}
      </Pill>
      {overdue && <Pill tone="bad">{strings().console.delegations.overdue}</Pill>}
    </span>
  )
}

export const statusLabel = (status: DelegationStatus) => {
  const words = strings().console.delegations
  const labels: Record<DelegationStatus, string> = {
    pending: words.statusPending,
    accepted: words.statusAccepted,
    running: words.statusRunning,
    completed: words.statusCompleted,
    approved: words.statusApproved,
    closed: words.statusClosed,
    failed: words.statusFailed,
    rejected: words.statusRejected,
    canceled: words.statusCanceled,
    expired: words.statusExpired,
  }
  return labels[status]
}

const toneOf = (status: DelegationStatus): 'ok' | 'warn' | 'bad' | 'quiet' =>
  status === 'completed'
    ? 'ok'
    : status === 'accepted' || status === 'running'
      ? 'warn'
      : status === 'pending'
        ? 'quiet'
        : 'bad'

export function Dot({ status, className = '' }: { status?: DelegationStatus; className?: string }) {
  const tone =
    status === undefined
      ? 'bg-muted'
      : status === 'accepted' || status === 'running'
        ? 'bg-working motion-safe:animate-pulse'
        : status === 'completed'
          ? 'bg-accent'
          : status === 'failed' || status === 'rejected'
            ? 'bg-danger'
            : status === 'pending'
              ? 'bg-transparent shadow-ring'
              : 'bg-muted'
  return <span className={`size-1.5 shrink-0 rounded-full ${tone} ${className}`} />
}

export function Chip({ pressed, onClick, children }: { pressed?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      aria-pressed={pressed}
      onClick={onClick}
      className="inline-flex h-6.5 items-center gap-1.5 rounded-full px-2.5 text-sm text-soft aria-pressed:bg-ink aria-pressed:text-white"
    >
      {children}
    </button>
  )
}

export function Chips({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-0.5">{children}</div>
}

export function SearchField({
  value,
  onChange,
  placeholder,
  width = 'w-60',
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  width?: string
}) {
  return (
    <label className={`flex h-8.5 ${width} items-center gap-2 rounded-md bg-surface px-2.5 shadow-ring`}>
      <svg
        viewBox="0 0 24 24"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        className="shrink-0 text-soft"
      >
        <circle cx="11" cy="11" r="6.5" />
        <path d="m15.5 15.5 4 4" />
      </svg>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
      />
    </label>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-lg bg-surface shadow-card ${className}`}>{children}</div>
}

export function Empty({ text }: { text: string }) {
  return <p className="py-16 text-center text-sm text-muted">{text}</p>
}

/** 人：名字首字落在按名字挑的配色上（配色来自 PALETTE，与桌面端同一出处）。 */
export function UserAvatar({ name, size = 28 }: { name: string; size?: number }) {
  const sum = [...name].reduce((total, char) => total + char.charCodeAt(0), 0)
  const color = PALETTE[sum % PALETTE.length]
  return (
    <span
      title={name}
      style={{ background: color.value, width: size, height: size, fontSize: size * 0.42 }}
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-white"
    >
      {name.slice(0, 1)}
    </span>
  )
}

/** Bot 名片的小头像：名片自带的配色画一个圆脸，和桌面端一个画法。 */
export function BotAvatarMini({ color, size = 24 }: { color: string; size?: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className="shrink-0" aria-hidden="true">
      <circle cx="20" cy="21" r="15" fill={color} />
      {[14.5, 25.5].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="20" r="3.6" fill="#fff" />
          <circle cx={cx + 0.6} cy="20.4" r="1.7" fill="#1a1a1a" />
        </g>
      ))}
      <path d="M17 27q3 2.4 6 0" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  )
}

/** 开关：role=switch 的按钮，组织设置里用。 */
export function Switch({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-label={label}
      onClick={() => onChange(!isOn)}
      className="relative h-5 w-8 shrink-0 rounded-full bg-hover transition-colors duration-200 aria-checked:bg-working"
    >
      <span
        className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-card transition-transform duration-200 ${isOn ? 'translate-x-3' : ''}`}
      />
    </button>
  )
}

/** 一张 KPI 卡：label + 大数字 + 一行说明。 */
export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-soft">{label}</p>
      <p className="mt-1 text-2xl leading-tight font-semibold tracking-tight">{value}</p>
      {sub && <p className="mt-1 text-xs text-soft">{sub}</p>}
    </Card>
  )
}

/** 堆叠柱状图：days 是「标签 + 每天一组数」，按 colors 的顺序从下往上摞。 */
export function BarChart({
  days,
  colors,
  max,
  unit = '',
}: {
  days: { label: string; values: number[] }[]
  colors: string[]
  max: number
  unit?: string
}) {
  const width = 760
  const height = 180
  const left = 30
  const bottom = 20
  const plotH = height - bottom - 6
  const slot = (width - left) / Math.max(days.length, 1)
  const barW = Math.min(16, slot * 0.56)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img">
      {[0, 0.5, 1].map((tick) => (
        <g key={tick}>
          <line
            x1={left}
            x2={width}
            y1={6 + plotH * (1 - tick)}
            y2={6 + plotH * (1 - tick)}
            stroke="var(--color-line)"
          />
          <text x={left - 6} y={6 + plotH * (1 - tick) + 3.5} fontSize="10" fill="var(--color-muted)" textAnchor="end">
            {Math.round(max * tick)}
          </text>
        </g>
      ))}
      {days.map((day, index) => {
        const x = left + slot * index + (slot - barW) / 2
        let y = 6 + plotH
        const bars = day.values.map((value, which) => {
          const h = (value / max) * plotH
          y -= h
          return (
            <rect
              key={which}
              x={x}
              y={y.toFixed(1)}
              width={barW}
              height={Math.max(h, 0).toFixed(1)}
              rx="2"
              fill={colors[which]}
            />
          )
        })
        const total = day.values.reduce((sum, each) => sum + each, 0)
        const showLabel = index % 7 === 0 || index === days.length - 1
        return (
          <g key={day.label}>
            <rect x={x - 4} y={4} width={barW + 8} height={plotH + 4} fill="transparent">
              <title>{`${day.label} · ${total}${unit}`}</title>
            </rect>
            {bars}
            {showLabel && (
              <text x={x + barW / 2} y={height - 6} fontSize="10" fill="var(--color-muted)" textAnchor="middle">
                {day.label}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export const dayLabels = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const day = new Date(Date.now() - (count - 1 - index) * 86_400_000)
    return `${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
  })

export const dayKey = (at: string) => {
  const day = new Date(at)
  return `${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
}

/** 过程步进条：四步横排，每步一根进度条、一个名字、一行注。 */
export function Stepper({
  steps,
}: {
  steps: { bar: 'done' | 'now' | 'bad' | 'todo'; label: string; note?: string }[]
}) {
  return (
    <ol className="flex">
      {steps.map((step) => (
        <li key={step.label} className="flex-1 pr-2">
          <span
            className={`mb-1.5 block h-0.75 rounded-xs ${
              step.bar === 'done'
                ? 'bg-accent'
                : step.bar === 'now'
                  ? 'bg-gradient-to-r from-accent to-line'
                  : step.bar === 'bad'
                    ? 'bg-danger'
                    : 'bg-line'
            }`}
          />
          <span className={`flex items-center gap-1 text-sm font-medium ${step.bar === 'todo' ? 'text-soft' : ''}`}>
            {step.bar === 'done' && (
              <svg
                viewBox="0 0 24 24"
                width="13"
                height="13"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-accent"
              >
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            )}
            {step.label}
          </span>
          {step.note && <span className="mt-0.5 block text-[11.5px] text-muted">{step.note}</span>}
        </li>
      ))}
    </ol>
  )
}

export const timeOf = (at: string) => new Date(at).toLocaleString()
export const dateOf = (at: string) => new Date(at).toLocaleDateString()
